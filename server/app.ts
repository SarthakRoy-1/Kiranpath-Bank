import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import type { BankApi } from './bankApi.ts'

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

export function createApp(root: string, api?: BankApi) {
  return createServer(async (req, res) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': type })
      res.end(req.method === 'HEAD' ? undefined : body)
    }
    const fail = (status: number, message: string) => send(status, 'text/plain; charset=utf-8', message)

    if (api?.(req, res, HEADERS)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed')
    const file = resolveStatic(root, req.url ?? '/')
    if (!file) return fail(400, 'Bad request')

    try {
      send(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'EISDIR') return fail(404, 'Not found')
      console.error('static file error', code)
      fail(500, 'Something went wrong')
    }
  })
}
