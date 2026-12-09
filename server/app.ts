import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import type { BankApi } from './bankApi.ts'
import type { Connector } from './sathiConnector.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
}

export const HEADERS = {
  // Ask again every time, so a rebuilt app is never shown from an old copy.
  'Cache-Control': 'no-cache',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'Permissions-Policy': 'microphone=(self), camera=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}

/** Maps a request URL to a file inside root, or null if it is malformed or escapes root. */
export function resolveStatic(root: string, url: string): string | null {
  let path: string
  try {
    path = decodeURIComponent(url.split('?')[0])
  } catch {
    return null
  }
  if (path.includes('\0')) return null
  const base = resolve(root)
  const file = resolve(base, '.' + (path.endsWith('/') ? path + 'index.html' : path))
  return file.startsWith(base + sep) ? file : null
}

/** The policy that lets the signed-in page load Sathi's script later: only Sathi's own address is added, and its spoken answers (blob: audio) may play. The sign-in page never gets the script itself. */
export function sathiHeaders(url: string): typeof HEADERS {
  const csp = HEADERS['Content-Security-Policy'].replace("default-src 'self';", `default-src 'self'; script-src 'self' ${url} 'wasm-unsafe-eval'; connect-src 'self' ${url}; media-src 'self' blob:;`)
  return { ...HEADERS, 'Content-Security-Policy': csp }
}

/**
 * The request handler, for Node's own server or for a serverless function.
 * index names the file that is the home page: on Vercel it is app.html, kept out of the public files so that this handler, not the CDN, sends it and can add Sathi's address to its policy.
 */
export function createHandler(root: string, api?: BankApi, sathi?: Connector, index = 'index.html') {
  const home = resolve(root, index)
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, type: string, body: string | Buffer, headers = HEADERS) => {
      res.writeHead(status, { ...headers, 'Content-Type': type })
      res.end(req.method === 'HEAD' ? undefined : body)
    }
    const fail = (status: number, message: string) => send(status, 'text/plain; charset=utf-8', message)

    if (api?.(req, res, HEADERS)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed')
    let file = resolveStatic(root, req.url ?? '/')
    if (!file) return fail(400, 'Bad request')
    if (file === resolve(root, 'index.html')) file = home

    try {
      const content = await readFile(file)
      if (file === home) return send(200, TYPES['.html'], content, sathi ? sathiHeaders(sathi.url) : HEADERS)
      send(200, TYPES[extname(file)] ?? 'application/octet-stream', content)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'EISDIR') return fail(404, 'Not found')
      console.error('static file error', code)
      fail(500, 'Something went wrong')
    }
  }
}

export const createApp = (root: string, api?: BankApi, sathi?: Connector) => createServer(createHandler(root, api, sathi))
