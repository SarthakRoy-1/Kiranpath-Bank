import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import { HEADERS } from './server/app.ts'
import { openAuth } from './server/auth.ts'
import { bankApi } from './server/bankApi.ts'
import { openBank } from './server/bankDb.ts'
import { openDb } from './server/db.ts'

export default defineConfig({
  root: 'web',
  // "npm run dev" answers the bank API the same way the built server does.
  plugins: [{
    name: 'bank-api',
    async configureServer(server) {
      const db = await openDb(process.env, process.env.DB_PATH ?? 'data/bank.db')
      const bank = openBank(db, JSON.parse(readFileSync('web/public/journey.json', 'utf8')))
      const api = bankApi(bank, openAuth(db))
      // The dev server injects its own styles, which the page's content policy would block.
      const { 'Content-Security-Policy': _, ...headers } = HEADERS
      server.middlewares.use((req, res, next) => void (api(req, res, headers) || next()))
    },
  }],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 3000, strictPort: true },
  test: { root: '.' },
})
