import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.ts'
import { openAuth } from './auth.ts'
import { bankApi } from './bankApi.ts'
import { openBank } from './bankDb.ts'
import { sathiConfig, sathiConnector } from './sathiConnector.ts'

const root = fileURLToPath(new URL('../dist', import.meta.url))
const port = Number(process.env.PORT ?? 3001)
// Local runs stay private; Docker sets HOST=0.0.0.0 so the mapped port works.
const host = process.env.HOST ?? '127.0.0.1'

if (!existsSync(root)) {
  console.error('dist/ is missing. Run "npm run build" first.')
  process.exit(1)
}

const pack = JSON.parse(readFileSync(new URL('../dist/journey.json', import.meta.url), 'utf8'))
const bank = openBank(process.env.DB_PATH ?? fileURLToPath(new URL('../data/bank.db', import.meta.url)), pack)

// Sathi is a separate service this bank connects to. Without SATHI_URL, or if Sathi cannot be reached, the bank simply runs without it.
const config = sathiConfig(process.env, process.env.SATHI_KEY_FILE ?? fileURLToPath(new URL('../data/sathi-key.json', import.meta.url)))
const sathi = config ? sathiConnector(config) : undefined
// Pairs now, rather than at the first page.
void sathi?.pageToken()

createApp(root, bankApi(bank, openAuth(bank.db), sathi), sathi).listen(port, host, () => console.log(`Kiranpath is running at http://localhost:${port}`))
