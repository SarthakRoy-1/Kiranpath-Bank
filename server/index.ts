import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.ts'
import { openAuth } from './auth.ts'
import { bankApi } from './bankApi.ts'
import { openBank } from './bankDb.ts'
import { sathiApi } from './sathiApi.ts'
import { openTenants } from './tenants.ts'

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

const sathi = sathiApi(openTenants(bank.db))
const demoBank = bankApi(bank, openAuth(bank.db))
// Sathi's own routes come first: the demo bank answers anything else under /api/.
createApp(root, (req, res, headers) => sathi(req, res, headers) || demoBank(req, res, headers)).listen(port, host, () => console.log(`Kiranpath is running at http://localhost:${port}`))
