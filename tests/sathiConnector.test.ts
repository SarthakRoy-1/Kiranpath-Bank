import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HEADERS, sathiHeaders } from '../server/app.ts'
import { openDb } from '../server/db.ts'
import { sathiConfig, sathiConnector } from '../server/sathiConnector.ts'
import type { KeyStore, SathiConfig } from '../server/sathiConnector.ts'
import { dbKeyStore } from '../server/sathiKey.ts'

let config: SathiConfig
let store: KeyStore
beforeEach(async () => {
  config = { url: 'http://sathi.test', siteId: 0, code: 'ONE-TIME', origin: 'http://localhost:3001' }
  store = dbKeyStore(await openDb({}, ':memory:'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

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
    const sathi = sathiConnector(config, store, fetchFn, () => clock.now)
    const first = await sathi.pageToken()
    expect(first).toBe('token-2')
    expect(await sathi.pageToken()).toBe(first)
    expect(calls).toEqual(['pair', 'token'])
    expect(await store.load()).toEqual({ siteId: 7, key: 'secret-key' })

    clock.now += 15 * 60_000 - 61_000
    expect(await sathi.pageToken()).toBe(first)
    clock.now += 2_000
    expect(await sathi.pageToken()).toBe('token-3')
  })

  it('uses the saved key after a restart, without a code', async () => {
    await store.save({ siteId: 7, key: 'secret-key' })
    const clock = { now: 5 }
    const { calls, fetchFn } = fakeSathi(clock)
    const sathi = sathiConnector({ ...config, code: '' }, store, fetchFn, () => clock.now)
    expect(await sathi.pageToken()).toBe('token-1')
    expect(calls).toEqual(['token'])
  })

  it('gives no token and no key file when the code is wrong, and says so once', async () => {
    const { fetchFn } = fakeSathi({ now: 0 })
    const clock = { now: 0 }
    const sathi = sathiConnector({ ...config, code: 'WRONG' }, store, fetchFn, () => clock.now)
    expect(await sathi.pageToken()).toBe('')
    clock.now += 60_000
    expect(await sathi.pageToken()).toBe('')
    expect(await store.load()).toBeNull()
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(vi.mocked(console.warn).mock.calls.join()).not.toContain('WRONG')
  })

  it('lets a second instance use the key the first one saved, with the code already spent', async () => {
    const clock = { now: 1_000_000 }
    const { calls, fetchFn } = fakeSathi(clock)
    const first = sathiConnector(config, store, fetchFn, () => clock.now)
    const second = sathiConnector(config, store, fetchFn, () => clock.now)
    await first.pageToken()
    expect(await second.pageToken()).not.toBe('')
    expect(calls).toEqual(['pair', 'token', 'token'])
  })

  it('still works when the key cannot be saved, and does not put the key in a message', async () => {
    const clock = { now: 1_000_000 }
    const { fetchFn } = fakeSathi(clock)
    const broken: KeyStore = { load: async () => null, save: async () => { throw new Error('secret-key down') } }
    expect(await sathiConnector(config, broken, fetchFn, () => clock.now).pageToken()).not.toBe('')
    expect(vi.mocked(console.warn).mock.calls.join()).not.toContain('secret-key')
  })

  it('gives no token when Sathi cannot be reached', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const sathi = sathiConnector(config, store, down)
    expect(await sathi.pageToken()).toBe('')
  })

  it('stays off with no address, and rejects an address that is not a web address', () => {
    expect(sathiConfig({})).toBeNull()
    expect(sathiConfig({ SATHI_URL: 'javascript:alert(1)' })).toBeNull()
    expect(sathiConfig({ SATHI_URL: 'http://localhost:3007/', SATHI_SITE_ID: '2', SATHI_PAIRING_CODE: ' abc ' }))
      .toEqual({ url: 'http://localhost:3007', siteId: 2, code: 'abc', origin: 'http://localhost:3001' })
  })
})

describe('policy for Sathi', () => {
  it('adds only the address of Sathi to script-src and connect-src', () => {
    const headers = sathiHeaders('http://sathi.test')
    const csp = headers['Content-Security-Policy']
    expect(csp).toContain("script-src 'self' http://sathi.test 'wasm-unsafe-eval';")
    expect(csp).toContain("connect-src 'self' http://sathi.test;")
    expect(csp).toContain("media-src 'self' blob:;")
    expect(headers['Permissions-Policy']).toBe(HEADERS['Permissions-Policy'])
  })

  it('leaves the normal policy without Sathi', () => {
    expect(HEADERS['Content-Security-Policy']).not.toContain('script-src')
  })
})
