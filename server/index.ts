import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { boot } from './boot.ts'

const root = fileURLToPath(new URL('../dist', import.meta.url))
const port = Number(process.env.PORT ?? 3001)
// Local runs stay private; Docker sets HOST=0.0.0.0 so the mapped port works.
const host = process.env.HOST ?? '127.0.0.1'

if (!existsSync(root)) {
  console.error('dist/ is missing. Run "npm run build" first.')
  process.exit(1)
}

const { handler, sathi } = await boot(root)
// Pairs now, rather than at the first page.
void sathi?.pageToken()

createServer(handler).listen(port, host, () => console.log(`Kiranpath is running at http://localhost:${port}`))
