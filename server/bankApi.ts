// The API: sign up, sign in and out, and the signed-in customer's demo account.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Auth, AuthError, SignedIn } from './auth.ts'
import type { BankDb } from './bankDb.ts'
import type { Connector } from './sathiConnector.ts'

const MAX_BODY = 2048
const COOKIE = 'kp_session'
const STATUS: Partial<Record<AuthError, number>> = { accountExists: 409, loginWrong: 401, noAccount: 404, tooManyTries: 429 }

/** Counts requests per address. */
function limiter(perMinute: number) {
  const seen = new Map<string, { count: number; until: number }>()
  return (who: string) => {
    const now = Date.now()
    let entry = seen.get(who)
    if (!entry || entry.until < now) {
      // shortcut: the whole table is dropped when it grows large; use a proper limiter behind a public proxy.
      if (seen.size > 1000) seen.clear()
      seen.set(who, (entry = { count: 0, until: now + 60_000 }))
    }
    return ++entry.count > perMinute
  }
}

const tokenOf = (req: IncomingMessage) =>
  req.headers.cookie?.split(';').map((c) => c.trim().split('=')).find(([name]) => name === COOKIE)?.[1] ?? ''

/** Who is asking. The first address in X-Forwarded-For is believed only behind a proxy we trust (TRUST_PROXY=1); otherwise it could be forged. */
const addressOf = (req: IncomingMessage, trustProxy: boolean) =>
  (trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) || req.socket.remoteAddress || ''

// shortcut: the two limiters count in the memory of one server instance (on Vercel, each instance counts alone); move them to the database to limit across instances.
export function bankApi(bank: BankDb, auth: Auth, sathi?: Connector, trustProxy = false) {
  const bankTooFast = limiter(60)
  const authTooFast = limiter(20)

  /** Answers the request and returns true when the address is under /api/. */
  return (req: IncomingMessage, res: ServerResponse, headers: Record<string, string>): boolean => {
    const path = (req.url ?? '').split('?')[0]
    if (!path.startsWith('/api/')) return false
    const send = (status: number, body: unknown, cookie?: string) => {
      res.writeHead(status, { ...headers, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', ...(cookie ? { 'Set-Cookie': cookie } : {}) })
      res.end(JSON.stringify(body))
    }
    const fail = (error: unknown) => {
      // The name only: a message could carry something the user typed.
      console.error('api error', (error as Error).name)
      send(500, { error: 'Something went wrong' })
    }
    // Secure is added over HTTPS, here or at a proxy in front.
    const secure = 'encrypted' in req.socket || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''
    const cookie = (value: string, extra = '') => `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/${secure}${extra}`

    /** Reads a JSON body and hands it on, after the checks every change must pass. */
    const withBody = (tooFast: (who: string) => boolean, run: (body: unknown) => void | Promise<void>) => {
      // Another site cannot send JSON here without being asked first, so only our own pages get through.
      if (req.headers['sec-fetch-site'] === 'cross-site') return send(403, { error: 'Forbidden' })
      if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'JSON only' })
      if (tooFast(addressOf(req, trustProxy))) return send(429, { error: 'tooManyTries' })
      let body = ''
      let size = 0
      req.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size <= MAX_BODY) body += chunk
      })
      req.on('end', async () => {
        if (size > MAX_BODY) return send(413, { error: 'Too large' })
        let parsed: unknown
        try {
          parsed = JSON.parse(body)
        } catch {
          return send(400, { error: 'Bad request' })
        }
        try {
          await run(parsed)
        } catch (error) {
          fail(error)
        }
      })
    }

    const answer = (result: SignedIn | { error: AuthError }) =>
      'error' in result ? send(STATUS[result.error] ?? 400, result) : send(200, { user: result.user }, cookie(result.token))

    const routes: Record<string, Partial<Record<string, () => void | Promise<void>>>> = {
      '/api/auth/me': {
        GET: async () => {
          const user = await auth.user(tokenOf(req))
          send(200, { user: user && { name: user.name, email: user.email, phone: user.phone } })
        },
      },
      // Sathi's script is only for signed-in pages, so its page token is given only to a signed-in user.
      '/api/sathi-token': {
        GET: async () => {
          if (!(await auth.user(tokenOf(req)))) return send(401, { error: 'Sign in first' })
          if (!sathi) return send(200, {})
          const token = await sathi.pageToken()
          send(200, token ? { url: sathi.url, token } : {})
        },
      },
      '/api/auth/signup': { POST: () => withBody(authTooFast, async (body) => answer(await auth.signup(body))) },
      '/api/auth/login': {
        POST: () => withBody(authTooFast, async (body) => {
          const { identifier, password } = (body ?? {}) as Record<string, unknown>
          answer(await auth.login(identifier, password))
        }),
      },
      '/api/auth/logout': {
        POST: () => withBody(authTooFast, async () => {
          await auth.logout(tokenOf(req))
          send(200, {}, cookie('', '; Max-Age=0'))
        }),
      },
      '/api/bank': {
        GET: async () => {
          const user = await auth.user(tokenOf(req))
          if (!user) return send(401, { error: 'Sign in first' })
          send(200, await bank.read(user.id))
        },
        POST: async () => {
          const user = await auth.user(tokenOf(req))
          if (!user) return send(401, { error: 'Sign in first' })
          withBody(bankTooFast, async (action) => {
            const result = await bank.act(user.id, action)
            send(result.refusal === 'badRequest' ? 400 : 200, result)
          })
        },
      },
    }

    const route = Object.hasOwn(routes, path) ? routes[path] : undefined
    const handler = route?.[req.method ?? '']
    if (!route) send(404, { error: 'Not found' })
    else if (!handler) send(405, { error: 'Method not allowed' })
    else Promise.resolve().then(handler).catch(fail)
    return true
  }
}
export type BankApi = ReturnType<typeof bankApi>
