// Wires the pieces together for both hosts: the Node server (index.ts) and the Vercel function (api/index.ts).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandler } from './app.ts'
import { openAuth } from './auth.ts'
import { bankApi } from './bankApi.ts'
import { openBank } from './bankDb.ts'
import { openDb } from './db.ts'
import { sathiConfig, sathiConnector } from './sathiConnector.ts'
import { dbKeyStore } from './sathiKey.ts'

type Env = Record<string, string | undefined>

/** root is the built site (dist). index is the home page's file name there. */
export async function boot(root: string, env: Env = process.env, index = 'index.html') {
  // Vercel has no files to keep: without Turso every sign-up would vanish, so say so plainly.
  if (env.VERCEL && !env.TURSO_DATABASE_URL?.trim()) throw Object.assign(new Error('TURSO_DATABASE_URL is not set'), { name: 'TURSO_DATABASE_URL_not_set' })
  const pack = JSON.parse(readFileSync(join(root, 'journey.json'), 'utf8'))
  // Turso when TURSO_DATABASE_URL is set; otherwise a local file.
  const db = await openDb(env, env.TURSO_DATABASE_URL?.trim() ? '' : env.DB_PATH ?? fileURLToPath(new URL('../data/bank.db', import.meta.url)))
  const bank = openBank(db, pack)
  // Sathi is a separate service this bank connects to. Without SATHI_URL, or if Sathi cannot be reached, the bank simply runs without it.
  const config = sathiConfig(env)
  const sathi = config ? sathiConnector(config, dbKeyStore(db)) : undefined
  const handler = createHandler(root, bankApi(bank, openAuth(db), sathi, env.TRUST_PROXY === '1'), sathi, index)
  return { handler, sathi }
}
