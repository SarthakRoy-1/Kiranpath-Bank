// The Vercel function: every /api/* request and the home page come here (see vercel.json). Everything else is a static file.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { boot } from '../server/boot.ts'

const root = fileURLToPath(new URL('../dist', import.meta.url))
let ready: ReturnType<typeof boot> | undefined

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    // Started once per instance; a failed start (say, a wrong database address) is tried again on the next request.
    ready ??= boot(root, process.env, 'app.html').catch((error) => {
      ready = undefined
      throw error
    })
    await (await ready).handler(req, res)
  } catch (error) {
    // The name only: a message could carry a setting.
    console.error('start error', (error as Error).name)
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Something went wrong')
  }
}
