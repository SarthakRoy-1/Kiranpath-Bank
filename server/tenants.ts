// The banks Sathi serves. A bank is paired once with a one-time code; after that its own server holds a key,
// uses it to ask for short-lived tokens, and its pages use the token. Only a hash of the code is kept, and keys
// are worked out from a master secret and a counter, so no key is stored.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { validatePack } from '../web/src/journey.ts'
import type { Pack } from '../web/src/journey.ts'

const CODE_MS = 10 * 60_000
const TOKEN_MS = 15 * 60_000
const STAMP_MS = 5 * 60_000
const TRIES = 10
const TRY_WINDOW_MS = 60_000
const MAX_PACK = 500_000

export type TenantError = 'badName' | 'badOrigin' | 'badCode' | 'tooManyTries' | 'badSignature'
export type Status = 'waiting' | 'connected' | 'disabled'
interface Row { id: number; name: string; origin: string; status: Status; version: number; code_hash: string | null; code_expires: number; paired: number | null }

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const mac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest('hex')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
/** What a bank's server sends with its request, so Sathi can check it. */
export const sign = (key: string, text: string) => mac(key, text)

/** Only a bare web address: https, or plain http on this machine for demos. */
function cleanOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local))) return null
  return url.origin === value ? value : null
}

export function openTenants(db: DatabaseSync, now: () => number = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS banks (id INTEGER PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL UNIQUE, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
      code_hash TEXT, code_expires INTEGER NOT NULL DEFAULT 0, paired INTEGER, pack TEXT);
  `)
  // The master secret is made on first run and stays in the database.
  const stored = db.prepare("SELECT value FROM meta WHERE name = 'master'").get() as { value: string } | undefined
  const master = stored?.value ?? randomBytes(32).toString('base64url')
  if (!stored) db.prepare("INSERT INTO meta (name, value) VALUES ('master', ?)").run(master)

  const row = (id: number) => db.prepare('SELECT * FROM banks WHERE id = ?').get(id) as Row | undefined
  const keyFor = (bank: Row) => mac(master, `key:${bank.id}:${bank.version}`)
  const tokenPart = (bank: Row, expires: number) => `${bank.id}.${bank.version}.${expires}`
  // shortcut: guesses are counted in memory for the whole service, so a restart forgets them.
  let tries: number[] = []

  return {
    add(name: unknown, origin: unknown): { id: number } | { error: TenantError } {
      if (typeof name !== 'string' || !name.trim() || name.length > 80) return { error: 'badName' }
      const clean = cleanOrigin(origin)
      if (!clean) return { error: 'badOrigin' }
      if (db.prepare('SELECT 1 FROM banks WHERE origin = ?').get(clean)) return { error: 'badOrigin' }
      const { lastInsertRowid } = db.prepare("INSERT INTO banks (name, origin, status) VALUES (?, ?, 'waiting')").run(name.trim(), clean)
      return { id: Number(lastInsertRowid) }
    },

    list: () => (db.prepare('SELECT id, name, origin, status, paired FROM banks ORDER BY id').all() as Pick<Row, 'id' | 'name' | 'origin' | 'status' | 'paired'>[]),

    /** A new one-time code, shown once to the admin. An earlier code stops working. */
    newCode(id: number): string | null {
      if (!row(id)) return null
      const code = randomBytes(24).toString('base64url')
      db.prepare('UPDATE banks SET code_hash = ?, code_expires = ? WHERE id = ?').run(sha(code), now() + CODE_MS, id)
      return code
    },

    /** Spends the code, from the bank's own web address, and hands over the bank's key. */
    pair(code: unknown, origin: unknown): { siteId: number; key: string } | { error: TenantError } {
      tries = tries.filter((at) => at > now() - TRY_WINDOW_MS)
      if (tries.length >= TRIES) return { error: 'tooManyTries' }
      const bank = typeof code === 'string' && code.length < 200
        ? db.prepare('SELECT * FROM banks WHERE code_hash = ? AND code_expires > ?').get(sha(code), now()) as Row | undefined
        : undefined
      if (!bank || bank.origin !== origin || bank.status === 'disabled') {
        tries.push(now())
        return { error: 'badCode' }
      }
      // A new key each time, so an earlier one stops working.
      db.prepare("UPDATE banks SET code_hash = NULL, code_expires = 0, status = 'connected', version = version + 1, paired = ? WHERE id = ?").run(now(), bank.id)
      return { siteId: bank.id, key: keyFor(row(bank.id)!) }
    },

    /** The bank's server asks for a page token. `signature` covers the stamp and the body. */
    token(siteId: unknown, stamp: unknown, body: unknown, signature: unknown): { token: string; expires: number } | { error: TenantError } {
      const bank = typeof siteId === 'number' ? row(siteId) : undefined
      const at = Number(stamp)
      const fine = bank?.status === 'connected' && typeof body === 'string' && typeof signature === 'string'
        && Number.isFinite(at) && Math.abs(now() - at) <= STAMP_MS && same(mac(keyFor(bank), `${stamp}.${body}`), signature)
      if (!bank || !fine) return { error: 'badSignature' }
      const expires = now() + TOKEN_MS
      return { token: `${tokenPart(bank, expires)}.${mac(master, `token:${tokenPart(bank, expires)}`)}`, expires }
    },

    /** A page token, sent from the registered web address, or null. */
    check(token: unknown, origin: unknown): { siteId: number } | null {
      const [id, version, expires, signature] = typeof token === 'string' ? token.split('.') : []
      const bank = row(Number(id))
      if (!bank || !signature || bank.status !== 'connected' || bank.origin !== origin || bank.version !== Number(version) || Number(expires) < now()) return null
      return same(mac(master, `token:${tokenPart(bank, Number(expires))}`), signature) ? { siteId: bank.id } : null
    },

    /** True for the web address of a bank that is connected, so a browser's first question can be answered. */
    knows: (origin: unknown) => typeof origin === 'string' && Boolean(db.prepare("SELECT 1 FROM banks WHERE origin = ? AND status = 'connected'").get(origin)),

    /** Keeps the bank's journey pack if it is sound; otherwise says why not and keeps the old one. */
    setPack(id: number, text: string): string[] {
      if (!row(id)) return ['no such bank']
      if (text.length > MAX_PACK) return ['pack is too large']
      let pack: Pack
      try {
        pack = JSON.parse(text) as Pack
      } catch {
        return ['pack is not valid JSON']
      }
      let errors: string[]
      try {
        errors = validatePack(pack)
      } catch {
        return ['pack has the wrong shape']
      }
      if (!errors.length) db.prepare('UPDATE banks SET pack = ? WHERE id = ?').run(JSON.stringify(pack), id)
      return errors
    },

    pack(id: number): Pack | null {
      const stored = db.prepare('SELECT pack FROM banks WHERE id = ?').get(id) as { pack: string | null } | undefined
      return stored?.pack ? (JSON.parse(stored.pack) as Pack) : null
    },

    /** Ends the connection: tokens and the key stop working until the bank is paired again. */
    disconnect(id: number) {
      db.prepare("UPDATE banks SET status = 'waiting', version = version + 1, code_hash = NULL WHERE id = ? AND status = 'connected'").run(id)
    },

    disable(id: number) {
      db.prepare("UPDATE banks SET status = 'disabled', version = version + 1, code_hash = NULL WHERE id = ?").run(id)
    },
  }
}
export type Tenants = ReturnType<typeof openTenants>
