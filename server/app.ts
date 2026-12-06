import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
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

/** Where index.html says the Sathi script goes. A copy served without Sathi leaves it as a harmless comment. */
export const SATHI_SLOT = '<!--sathi-->'

const escapeAttr = (value: string) => value.replace(/[&"'<>]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The Sathi script tag for this page, and the policy that lets the page load it: only Sathi's own address is added. */
export function withSathi(html: string, url: string, token: string): { html: string; headers: typeof HEADERS } {
  const tag = `<script src="${escapeAttr(url)}/sathi.js" data-token="${escapeAttr(token)}" defer></script>`
  const csp = HEADERS['Content-Security-Policy'].replace("default-src 'self';", `default-src 'self'; script-src 'self' ${url}; connect-src 'self' ${url};`)
  return { html: html.replace(SATHI_SLOT, () => tag), headers: { ...HEADERS, 'Content-Security-Policy': csp } }
}

export function createApp(root: string, api?: BankApi, sathi?: Connector) {
  return createServer(async (req, res) => {
    const send = (status: number, type: string, body: string | Buffer, headers = HEADERS) => {
      res.writeHead(status, { ...headers, 'Content-Type': type })
      res.end(req.method === 'HEAD' ? undefined : body)
    }
    const fail = (status: number, message: string) => send(status, 'text/plain; charset=utf-8', message)

    if (api?.(req, res, HEADERS)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed')
    const file = resolveStatic(root, req.url ?? '/')
    if (!file) return fail(400, 'Bad request')

    try {
      const content = await readFile(file)
      if (sathi && file === resolve(root, 'index.html')) {
        // The page is sent with Sathi only when the bank is connected and Sathi answers; otherwise as it is.
        const token = await sathi.pageToken()
        if (token) {
          const page = withSathi(content.toString('utf8'), sathi.url, token)
          return send(200, TYPES['.html'], page.html, page.headers)
        }
      }
      send(200, TYPES[extname(file)] ?? 'application/octet-stream', content)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'EISDIR') return fail(404, 'Not found')
      console.error('static file error', code)
      fail(500, 'Something went wrong')
    }
  })
}
