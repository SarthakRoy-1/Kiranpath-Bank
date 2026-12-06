// Connects this bank to Sathi, the voice-helper service it is a customer of: pair once with a code, then ask for a
// page token (signed with the key) whenever a page is sent. The key stays on this server. Any failure means the
// page is sent without Sathi; the bank never depends on it.
import { createHmac } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const TIMEOUT_MS = 8000
/** A token is asked for again this long before it runs out. */
const MARGIN_MS = 60_000
/** After a failed pairing, the next page request may try again once this has passed. */
const RETRY_MS = 30_000

export interface SathiConfig {
  /** Sathi's public address, no trailing slash. */
  url: string
  siteId: number
  code: string
  /** This site's own exact origin, as registered with Sathi. */
  origin: string
  keyFile: string
}

export interface Connector {
  url: string
  /** A page token, or '' when Sathi is not connected or cannot be reached. */
  pageToken(): Promise<string>
}

/** Reads the settings from the environment; null (and no Sathi) when the address is missing or not a web address. */
export function sathiConfig(env: Record<string, string | undefined>, keyFile: string): SathiConfig | null {
  const raw = env.SATHI_URL?.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    console.warn('SATHI_URL is not a web address; starting without Sathi.')
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return { url: url.origin, siteId: Number(env.SATHI_SITE_ID), code: env.SATHI_PAIRING_CODE?.trim() ?? '', origin: env.PUBLIC_ORIGIN?.trim() || 'http://localhost:3001', keyFile }
}

interface Saved { siteId: number; key: string }

export function sathiConnector(config: SathiConfig, fetchFn: typeof fetch = fetch, now: () => number = Date.now): Connector {
  let saved: Saved | null = load()
  let cached: { token: string; expires: number } | null = null
  let lastTry = 0
  let complained = false
  let pairing: Promise<void> | null = null

  function load(): Saved | null {
    try {
      const data = JSON.parse(readFileSync(config.keyFile, 'utf8'))
      return typeof data.key === 'string' && data.key && Number.isInteger(data.siteId) ? data : null
    } catch {
      return null
    }
  }

  /** Said once, with no key, code or token in it. */
  function complain(why: string) {
    if (complained) return
    complained = true
    console.warn(`Sathi is not connected (${why}); the bank runs without it.`)
  }

  async function post(path: string, body: object): Promise<Response> {
    return fetchFn(`${config.url}/api/sathi/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  }

  async function pair() {
    lastTry = now()
    try {
      const response = await post('pair', { code: config.code, origin: config.origin })
      if (!response.ok) return complain(`pairing was refused (${response.status}); ask the Sathi admin for a new code`)
      const data = (await response.json()) as { siteId?: unknown; key?: unknown }
      if (!Number.isInteger(data.siteId) || typeof data.key !== 'string' || !data.key) return complain('pairing gave an unusable answer')
      saved = { siteId: data.siteId as number, key: data.key }
      mkdirSync(dirname(config.keyFile), { recursive: true })
      writeFileSync(config.keyFile, JSON.stringify(saved), { mode: 0o600 })
      complained = false
    } catch {
      complain('Sathi could not be reached')
    }
  }

  async function pageToken(): Promise<string> {
    if (!saved) {
      if (!config.code || now() - lastTry < RETRY_MS) return ''
      await (pairing ??= pair().finally(() => (pairing = null)))
      if (!saved) return ''
    }
    if (cached && cached.expires - MARGIN_MS > now()) return cached.token
    try {
      const stamp = String(now())
      const body = '{}'
      const signature = createHmac('sha256', saved.key).update(`${stamp}.${body}`).digest('hex')
      const response = await post('token', { siteId: saved.siteId, stamp, body, signature })
      if (!response.ok) {
        cached = null
        complain(`Sathi refused the request (${response.status}); the key may be out of date`)
        return ''
      }
      const data = (await response.json()) as { token?: unknown; expires?: unknown }
      if (typeof data.token !== 'string' || typeof data.expires !== 'number') return ''
      cached = { token: data.token, expires: data.expires }
      complained = false
      return cached.token
    } catch {
      cached = null
      complain('Sathi could not be reached')
      return ''
    }
  }

  return { url: config.url, pageToken }
}
