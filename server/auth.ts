// Demo accounts and sessions. Passwords are kept only as salted scrypt hashes, and session tokens only as hashes.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { MAX_PASSWORD, normalizeEmail, normalizePhone, signupError } from '../web/src/authRules.ts'
import type { SignupError } from '../web/src/authRules.ts'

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

export type AuthError = SignupError | 'accountExists' | 'loginWrong' | 'tooManyTries'
/** What the page is told about the person signed in. Contact details are masked. */
export interface User { name: string; email: string; phone: string }
export interface SignedIn { token: string; user: User }
interface Row { id: number; name: string; email: string; phone: string; salt: Uint8Array; hash: Uint8Array }

const sha = (token: string) => createHash('sha256').update(token).digest('hex')
const masked = ({ name, email, phone }: Row): User =>
  ({ name, email: `${email[0]}••••${email.slice(email.indexOf('@'))}`, phone: `XXXXXX${phone.slice(-4)}` })

export function openAuth(db: DatabaseSync, now: () => number = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL UNIQUE, salt BLOB NOT NULL, hash BLOB NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id), created INTEGER NOT NULL, seen INTEGER NOT NULL);
  `)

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
  // shortcut: failures are counted in memory, so a restart forgets them; keep them in the database for a real service.
  const failures = new Map<string, { count: number; until: number }>()

  const find = (email: string | null, phone: string | null) =>
    db.prepare('SELECT * FROM users WHERE email = ? OR phone = ?').get(email, phone) as Row | undefined

  /** One session per account: signing in ends the earlier one. */
  function start(row: Row): SignedIn {
    const token = randomBytes(32).toString('base64url')
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id)
    db.prepare('INSERT INTO sessions (token_hash, user_id, created, seen) VALUES (?, ?, ?, ?)').run(sha(token), row.id, now(), now())
    return { token, user: masked(row) }
  }

  return {
    async signup(input: unknown): Promise<SignedIn | { error: AuthError }> {
      const wrong = signupError(input)
      if (wrong) return { error: wrong }
      const form = input as Record<string, string>
      const email = normalizeEmail(form.email)!
      const phone = normalizePhone(form.phone)!
      if ((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n >= MOST_USERS) return { error: 'tooManyTries' }
      const salt = randomBytes(16)
      const hash = await hashed(form.password, salt)
      if (!hash) return { error: 'tooManyTries' }
      // Checked after hashing, with no wait before the insert, so two sign-ups cannot both get through.
      if (find(email, phone)) return { error: 'accountExists' }
      db.prepare('INSERT INTO users (name, email, phone, salt, hash, created) VALUES (?, ?, ?, ?, ?, ?)').run(form.name.trim(), email, phone, salt, hash, now())
      return start(find(email, phone)!)
    },

    async login(identifier: unknown, password: unknown): Promise<SignedIn | { error: AuthError }> {
      if (typeof identifier !== 'string' || typeof password !== 'string' || password.length > MAX_PASSWORD) return { error: 'loginWrong' }
      const row = find(normalizeEmail(identifier), normalizePhone(identifier))
      const key = row ? `user ${row.id}` : `name ${identifier.trim().toLowerCase().slice(0, 254)}`
      let failed = failures.get(key)
      if (failed && failed.until < now()) failed = undefined
      if (failed && failed.count >= TRIES) return { error: 'tooManyTries' }
      const hash = await hashed(password, row?.salt ?? noSalt)
      if (!hash) return { error: 'tooManyTries' }
      if (!row || !timingSafeEqual(hash, row.hash)) {
        if (failures.size > 1000) failures.clear()
        failures.set(key, { count: (failed?.count ?? 0) + 1, until: now() + LOCK_MS })
        return { error: 'loginWrong' }
      }
      failures.delete(key)
      return start(row)
    },

    /** The account behind a session token, or null when there is none or it has run out. */
    user(token: string): (User & { id: number }) | null {
      const hash = sha(token)
      const row = db.prepare('SELECT u.*, s.created AS started, s.seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
        .get(hash) as (Row & { started: number; seen: number }) | undefined
      if (!row) return null
      if (now() - row.seen > IDLE_MS || now() - row.started > LONGEST_MS) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash)
        return null
      }
      db.prepare('UPDATE sessions SET seen = ? WHERE token_hash = ?').run(now(), hash)
      return { id: row.id, ...masked(row) }
    },

    logout(token: string) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token))
    },
  }
}
export type Auth = ReturnType<typeof openAuth>
