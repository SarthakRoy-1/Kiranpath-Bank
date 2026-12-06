// What a bank's server and pages can ask of Sathi: pair with a code, get a page token, fetch the bank's pack.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Tenants, TenantError } from './tenants.ts'

const MAX_BODY = 2048
const STATUS: Record<TenantError, number> = { badName: 400, badOrigin: 400, badCode: 400, tooManyTries: 429, badSignature: 401 }

export function sathiApi(tenants: Tenants) {
  // shortcut: counted in memory per address; use a proper limiter behind a public proxy.
  const seen = new Map<string, { count: number; until: number }>()
  const tooFast = (who: string) => {
    const now = Date.now()
    let entry = seen.get(who)
    if (!entry || entry.until < now) {
      if (seen.size > 1000) seen.clear()
      seen.set(who, (entry = { count: 0, until: now + 60_000 }))
    }
    return ++entry.count > 30
  }

  /** Answers the request and returns true when the address is under /api/sathi/. */
  return (req: IncomingMessage, res: ServerResponse, headers: Record<string, string>): boolean => {
    const path = (req.url ?? '').split('?')[0]
    if (!path.startsWith('/api/sathi/')) return false
    const send = (status: number, body: unknown, extra: Record<string, string> = {}) => {
      res.writeHead(status, { ...headers, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', ...extra })
      res.end(status === 204 ? undefined : JSON.stringify(body))
    }
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const origin = req.headers.origin
    /** The page token for this request, valid only from the web address it was made for. */
    const pageSite = () => tenants.check(bearer, origin)
    // Another web address is allowed in only when the token is for it.
    const cors = (): Record<string, string> => (pageSite() ? { 'Access-Control-Allow-Origin': origin!, Vary: 'Origin' } : {})

    const withBody = (run: (body: unknown) => void) => {
      if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'JSON only' })
      if (tooFast(req.socket.remoteAddress ?? '')) return send(429, { error: 'tooManyTries' })
      let body = ''
      let size = 0
      req.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size <= MAX_BODY) body += chunk
      })
      req.on('end', () => {
        if (size > MAX_BODY) return send(413, { error: 'Too large' })
        try {
          run(JSON.parse(body))
        } catch (error) {
          if (error instanceof SyntaxError) return send(400, { error: 'Bad request' })
          console.error('sathi api error', (error as Error).name)
          send(500, { error: 'Something went wrong' })
        }
      })
    }

    const answer = (result: object) => ('error' in result ? send(STATUS[(result as { error: TenantError }).error], result) : send(200, result))
    const method = req.method ?? ''

    if (path === '/api/sathi/pair') {
      if (method !== 'POST') return send(405, { error: 'Method not allowed' }), true
      withBody((body) => {
        const { code, origin: claimed } = (body ?? {}) as Record<string, unknown>
        answer(tenants.pair(code, claimed))
      })
    } else if (path === '/api/sathi/token') {
      if (method !== 'POST') return send(405, { error: 'Method not allowed' }), true
      withBody((body) => {
        const { siteId, stamp, body: signed, signature } = (body ?? {}) as Record<string, unknown>
        answer(tenants.token(siteId, stamp, signed, signature))
      })
    } else if (path === '/api/sathi/pack') {
      if (method === 'OPTIONS') {
        // The browser asks before sending the token, with no token yet: it is answered only for a connected bank's address.
        send(204, undefined, tenants.knows(origin) ? previewHeaders(origin) : {})
      } else if (method !== 'GET') send(405, { error: 'Method not allowed' })
      else {
        const site = pageSite()
        const pack = site && tenants.pack(site.siteId)
        if (!pack) send(401, { error: 'Not allowed' })
        else send(200, pack, cors())
      }
    } else send(404, { error: 'Not found' })
    return true
  }
}

/** For the request before the real one, which carries no token: the web address must be one a bank registered. */
function previewHeaders(origin: string | undefined): Record<string, string> {
  return origin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization', 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '600', Vary: 'Origin' } : {}
}
