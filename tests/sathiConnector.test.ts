import { createHmac } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, HEADERS, SATHI_SLOT, withSathi } from '../server/app.ts'
import { sathiConfig, sathiConnector } from '../server/sathiConnector.ts'
import type { SathiConfig } from '../server/sathiConnector.ts'

let dir: string
let config: SathiConfig
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kiranpath-'))
  config = { url: 'http://sathi.test', siteId: 0, code: 'ONE-TIME', origin: 'http://localhost:3001', keyFile: join(dir, 'sub', 'key.json') }
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** A pretend Sathi: pairs with the right code, and accepts a token request only when the signature is right. */
function fakeSathi(clock: { now: number }) {
  const calls: string[] = []
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).replace('http://sathi.test/api/sathi/', '')
    const body = JSON.parse(String(init?.body))
    calls.push(path)
    if (path === 'pair') return body.code === 'ONE-TIME' && body.origin === 'http://localhost:3001' ? json({ siteId: 7, key: 'secret-key' }) : json({ error: 'badCode' }, 400)
    const expected = createHmac('sha256', 'secret-key').update(`${body.stamp}.${body.body}`).digest('hex')
    if (body.siteId !== 7 || body.signature !== expected) return json({ error: 'badSignature' }, 401)
    return json({ token: `token-${calls.length}`, expires: clock.now + 15 * 60_000 })
  })
  return { calls, fetchFn: fetchFn as unknown as typeof fetch }
}

describe('connector', () => {
  it('pairs once, saves the key, signs the token request and reuses the token until just before it ends', async () => {
    const clock = { now: 1_000_000 }
    const { calls, fetchFn } = fakeSathi(clock)
    const sathi = sathiConnector(config, fetchFn, () => clock.now)
    const first = await sathi.pageToken()
    expect(first).toBe('token-2')
    expect(await sathi.pageToken()).toBe(first)
    expect(calls).toEqual(['pair', 'token'])
    expect(JSON.parse(readFileSync(config.keyFile, 'utf8'))).toEqual({ siteId: 7, key: 'secret-key' })

    clock.now += 15 * 60_000 - 61_000
    expect(await sathi.pageToken()).toBe(first)
    clock.now += 2_000
    expect(await sathi.pageToken()).toBe('token-3')
  })

  it('uses the saved key after a restart, without a code', async () => {
    writeFileSync(config.keyFile.replace('sub', ''), JSON.stringify({ siteId: 7, key: 'secret-key' }))
    const clock = { now: 5 }
    const { calls, fetchFn } = fakeSathi(clock)
    const sathi = sathiConnector({ ...config, code: '', keyFile: config.keyFile.replace('sub', '') }, fetchFn, () => clock.now)
    expect(await sathi.pageToken()).toBe('token-1')
    expect(calls).toEqual(['token'])
  })

  it('gives no token and no key file when the code is wrong, and says so once', async () => {
    const { fetchFn } = fakeSathi({ now: 0 })
    const clock = { now: 0 }
    const sathi = sathiConnector({ ...config, code: 'WRONG' }, fetchFn, () => clock.now)
    expect(await sathi.pageToken()).toBe('')
    clock.now += 60_000
    expect(await sathi.pageToken()).toBe('')
    expect(existsSync(config.keyFile)).toBe(false)
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(vi.mocked(console.warn).mock.calls.join()).not.toContain('WRONG')
  })

  it('gives no token when Sathi cannot be reached', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const sathi = sathiConnector(config, down)
    expect(await sathi.pageToken()).toBe('')
  })

  it('stays off with no address, and rejects an address that is not a web address', () => {
    expect(sathiConfig({}, 'k')).toBeNull()
    expect(sathiConfig({ SATHI_URL: 'javascript:alert(1)' }, 'k')).toBeNull()
    expect(sathiConfig({ SATHI_URL: 'http://localhost:3007/', SATHI_SITE_ID: '2', SATHI_PAIRING_CODE: ' abc ' }, 'k'))
      .toEqual({ url: 'http://localhost:3007', siteId: 2, code: 'abc', origin: 'http://localhost:3001', keyFile: 'k' })
  })
})

describe('page with Sathi', () => {
  it('adds the script tag and only Sathi\'s address to script-src and connect-src', () => {
    const page = withSathi(`<body>${SATHI_SLOT}</body>`, 'http://sathi.test', 'a.b"><script>x')
    expect(page.html).toBe('<body><script src="http://sathi.test/sathi.js" data-token="a.b&#34;&#62;&#60;script&#62;x" defer></script></body>')
    const csp = page.headers['Content-Security-Policy']
    expect(csp).toContain("script-src 'self' http://sathi.test;")
    expect(csp).toContain("connect-src 'self' http://sathi.test;")
    expect(page.headers['Permissions-Policy']).toBe(HEADERS['Permissions-Policy'])
  })

  it('leaves the normal policy without Sathi', () => {
    expect(HEADERS['Content-Security-Policy']).not.toContain('script-src')
  })
})

describe('server with Sathi', () => {
  async function get(token: string) {
    writeFileSync(join(dir, 'index.html'), `<p>bank</p>${SATHI_SLOT}`)
    const server = createApp(dir, undefined, { url: 'http://sathi.test', pageToken: async () => token })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    const result = { html: await response.text(), csp: response.headers.get('content-security-policy') }
    server.close()
    return result
  }

  it('sends the tag when connected, and the plain page when Sathi gives no token', async () => {
    const on = await get('tok')
    expect(on.html).toContain('data-token="tok"')
    expect(on.csp).toContain('script-src')
    const off = await get('')
    expect(off.html).toContain(SATHI_SLOT)
    expect(off.html).not.toContain('<script')
    expect(off.csp).toBe(HEADERS['Content-Security-Policy'])
  })
})
