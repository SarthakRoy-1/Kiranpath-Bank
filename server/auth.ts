// Demo accounts and sessions. Passwords are kept only as salted scrypt hashes, and session tokens only as hashes.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { MAX_PASSWORD, normalizeEmail, normalizePhone, signupError } from '../web/src/authRules.ts'
import type { SignupError } from '../web/src/authRules.ts'
import { once } from './db.ts'
import type { Db } from './db.ts'

const IDLE_MS = 30 * 60_000
const LONGEST_MS = 8 * 60 * 60_000
const LOCK_MS = 15 * 60_000
const TRIES = 5
// shortcut: a demo holds a few accounts; a real service would not cap them.
const MOST_USERS = 500
// Each hash takes about 128 MB, so only a few run at once.
const MOST_HASHING = 4
// The OWASP scrypt setting.
const COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }

export type AuthError = SignupError | 'accountExists' | 'loginWrong' | 'noAccount' | 'tooManyTries'
/** What the page is told about the person signed in. Contact details are masked. */
export interface User { name: string; email: string; phone: string }
export interface SignedIn { token: string; user: User }
interface Row { id: number; name: string; email: string; phone: string; salt: Uint8Array; hash: Uint8Array }

const sha = (token: string) => createHash('sha256').update(token).digest('hex')
const masked = ({ name, email, phone }: Row): User =>
  ({ name, email: `${email[0]}••••${email.slice(email.indexOf('@'))}`, phone: `XXXXXX${phone.slice(-4)}` })

export function openAuth(db: Db, now: () => number = Date.now) {
  // Accounts and sessions live in the database, so every instance of the server sees the same ones.
  const ready = once(() => db.batch([
    { sql: 'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL UNIQUE, salt BLOB NOT NULL, hash BLOB NOT NULL, created INTEGER NOT NULL)' },
    { sql: 'CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id), created INTEGER NOT NULL, seen INTEGER NOT NULL)' },
  ]))

  let hashing = 0
  const derive = (password: string, salt: Uint8Array) =>
    new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 32, COST, (error, key) => (error ? reject(error) : resolve(key))))
  async function hashed(password: string, salt: Uint8Array): Promise<Buffer | null> {
    if (hashing >= MOST_HASHING) return null
    hashing++
    try {
      return await derive(password, salt)
    } finally {
      hashing--
    }
  }

  // Used when no account matches, so a wrong name takes as long to refuse as a wrong password.
  const noSalt = randomBytes(16)
  // shortcut: failures are counted in the memory of one server instance, so a restart or another instance forgets them; keep them in the database for a real service.
  const failures = new Map<string, { count: number; until: number }>()

  async function find(email: string | null, phone: string | null) {
    await ready()
    return (await db.execute('SELECT * FROM users WHERE email = ? OR phone = ?', [email, phone])).rows[0] as unknown as Row | undefined
  }

  /** One session per account: signing in ends the earlier one. */
  async function start(row: Row): Promise<SignedIn> {
    const token = randomBytes(32).toString('base64url')
    await db.batch([
      { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [row.id] },
      { sql: 'INSERT INTO sessions (token_hash, user_id, created, seen) VALUES (?, ?, ?, ?)', args: [sha(token), row.id, now(), now()] },
    ])
    return { token, user: masked(row) }
  }

  return {
    async signup(input: unknown): Promise<SignedIn | { error: AuthError }> {
      const wrong = signupError(input)
      if (wrong) return { error: wrong }
      const form = input as Record<string, string>
      const email = normalizeEmail(form.email)!
      const phone = normalizePhone(form.phone)!
      await ready()
      if (Number((await db.execute('SELECT COUNT(*) AS n FROM users')).rows[0].n) >= MOST_USERS) return { error: 'tooManyTries' }
      const salt = randomBytes(16)
      const hash = await hashed(form.password, salt)
      if (!hash) return { error: 'tooManyTries' }
      if (await find(email, phone)) return { error: 'accountExists' }
      try {
        await db.execute('INSERT INTO users (name, email, phone, salt, hash, created) VALUES (?, ?, ?, ?, ?, ?)', [form.name.trim(), email, phone, salt, hash, now()])
      } catch (error) {
        // Two sign-ups can pass the check above together; the database's UNIQUE rule lets only one in.
        if (/UNIQUE/i.test((error as Error).message)) return { error: 'accountExists' }
        throw error
      }
      return start((await find(email, phone))!)
    },

    async login(identifier: unknown, password: unknown): Promise<SignedIn | { error: AuthError }> {
      if (typeof identifier !== 'string' || typeof password !== 'string' || password.length > MAX_PASSWORD) return { error: 'loginWrong' }
      const row = await find(normalizeEmail(identifier), normalizePhone(identifier))
      const key = row ? `user ${row.id}` : `name ${identifier.trim().toLowerCase().slice(0, 254)}`
      let failed = failures.get(key)
      if (failed && failed.until < now()) failed = undefined
      if (failed && failed.count >= TRIES) return { error: 'tooManyTries' }
      const hash = await hashed(password, row?.salt ?? noSalt)
      if (!hash) return { error: 'tooManyTries' }
      if (!row || !timingSafeEqual(hash, row.hash)) {
        if (failures.size > 1000) failures.clear()
        failures.set(key, { count: (failed?.count ?? 0) + 1, until: now() + LOCK_MS })
        // Owner's choice: an unknown email or number is told so (the page offers sign-up), which shows who has an account. Fine for made-up demo data.
        return { error: row ? 'loginWrong' : 'noAccount' }
      }
      failures.delete(key)
      return start(row)
    },

    /** The account behind a session token, or null when there is none or it has run out. */
    async user(token: string): Promise<(User & { id: number }) | null> {
      await ready()
      const hash = sha(token)
      const row = (await db.execute('SELECT u.*, s.created AS started, s.seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', [hash]))
        .rows[0] as unknown as (Row & { started: number; seen: number }) | undefined
      if (!row) return null
      if (now() - row.seen > IDLE_MS || now() - row.started > LONGEST_MS) {
        await db.execute('DELETE FROM sessions WHERE token_hash = ?', [hash])
        return null
      }
      await db.execute('UPDATE sessions SET seen = ? WHERE token_hash = ?', [now(), hash])
      return { id: row.id, ...masked(row) }
    },

    async logout(token: string) {
      await ready()
      await db.execute('DELETE FROM sessions WHERE token_hash = ?', [sha(token)])
    },
  }
}
export type Auth = ReturnType<typeof openAuth>
