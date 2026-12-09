import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp, createHandler, HEADERS, resolveStatic } from '../server/app.ts'
import { openAuth } from '../server/auth.ts'
import { bankApi } from '../server/bankApi.ts'
import { openBank } from '../server/bankDb.ts'
import { openDb } from '../server/db.ts'
import type { Connector } from '../server/sathiConnector.ts'
import type { Pack } from '../web/src/journey.ts'

describe('resolveStatic', () => {
  const root = join(tmpdir(), 'site')

  it('maps / to index.html', () => {
    expect(resolveStatic(root, '/')).toBe(join(root, 'index.html'))
  })

  it.each(['/../secret', '/%2e%2e/secret', '/%2e%2e%2f%2e%2e%2f.env', '/..%5c..%5c.env', '/%'])(
    'never leaves the root: %s',
    (url) => {
      const file = resolveStatic(root, url)
      expect(file === null || file.startsWith(root)).toBe(true)
    },
  )
})

describe('resolveStatic with a zero byte', () => {
  it('refuses it', () => {
    expect(resolveStatic(join(tmpdir(), 'site'), '/%00')).toBeNull()
  })
})

describe('hosted copy (Vercel)', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

  it('sends the same security headers as the Node server on static files', () => {
    const hosted = Object.fromEntries(config.headers[0].headers.map((h: { key: string; value: string }) => [h.key, h.value]))
    expect(hosted).toEqual(HEADERS)
  })

  it('leaves the home page and the API to the function, which sets its own headers', () => {
    const source = new RegExp(`^${config.headers[0].source}$`)
    expect(['/', '/api', '/api/bank', '/api/auth/me'].filter((path) => source.test(path))).toEqual([])
    expect(['/assets/index-1.js', '/journey.json', '/logo.svg', '/apiary.txt'].every((path) => source.test(path))).toBe(true)
    const send = config.rewrites.map((r: { source: string; destination: string }) => [r.source, r.destination])
    expect(send).toEqual([['/', '/api'], ['/api/(.*)', '/api']])
  })

  it('keeps the home page out of the public files, so the function sends it with the policy for Sathi', () => {
    expect(config.buildCommand).toContain('mv dist/index.html dist/app.html')
    expect(config.outputDirectory).toBe('dist')
    expect(config.functions['api/index.ts'].includeFiles).toContain('dist/{app.html,journey.json}')
  })
})

describe('server', () => {
  let dir: string
  let base: string
  let server: ReturnType<typeof createApp>

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sathi-'))
    await writeFile(join(dir, 'index.html'), '<h1>ok</h1>')
    server = createApp(dir)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })

  it('serves the main page with security headers', async () => {
    const res = await fetch(base + '/')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('ok')
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
  })

  it('returns 404 for a missing file and 405 for other methods', async () => {
    expect((await fetch(base + '/nope.js')).status).toBe(404)
    expect((await fetch(base + '/', { method: 'POST' })).status).toBe(405)
  })
})

describe('home page as a function sends it (Vercel)', () => {
  let dir: string
  let base: string
  let server: ReturnType<typeof createServer>

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sathi-'))
    await writeFile(join(dir, 'app.html'), '<h1>home</h1>')
    await writeFile(join(dir, 'index.html'), '<h1>wrong</h1>')
    const sathi: Connector = { url: 'https://sathi.example', pageToken: async () => '' }
    server = createServer(createHandler(dir, undefined, sathi, 'app.html'))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })

  it('serves app.html for / with the policy that allows Sathi', async () => {
    const res = await fetch(base + '/')
    expect(await res.text()).toBe('<h1>home</h1>')
    const csp = res.headers.get('content-security-policy')
    expect(csp).toContain("script-src 'self' https://sathi.example 'wasm-unsafe-eval';")
    expect(csp).toContain("connect-src 'self' https://sathi.example;")
    expect(csp).toContain("media-src 'self' blob:;")
    expect(await (await fetch(base + '/index.html')).text()).toBe('<h1>home</h1>')
  })
})

describe('who is asking', () => {
  const run = async (trust: boolean, forwarded: (i: number) => string) => {
    const db = await openDb({}, ':memory:')
    const server = createServer(createHandler(tmpdir(), bankApi(openBank(db, JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))), openAuth(db), undefined, trust)))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth/logout`
    const codes: number[] = []
    for (let i = 0; i < 22; i++) codes.push((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': forwarded(i) }, body: '{}' })).status)
    server.close()
    return codes
  }

  it('counts the real address behind a proxy we trust (TRUST_PROXY=1), by the first value of X-Forwarded-For', async () => {
    expect((await run(true, (i) => `10.0.0.${i}, 1.1.1.1`)).includes(429)).toBe(false)
    expect((await run(true, () => '10.0.0.9, 1.1.1.1')).at(-1)).toBe(429)
  })

  it('ignores X-Forwarded-For otherwise, so it cannot be used to dodge the limit', async () => {
    expect((await run(false, (i) => `10.0.0.${i}`)).at(-1)).toBe(429)
  })
})

describe('Sathi only after sign-in', () => {
  const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
  const connector: Connector = { url: 'https://sathi.example', pageToken: async () => 'tok' }
  let dir: string
  let base: string
  let server: ReturnType<typeof createApp>

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sathi-'))
    await writeFile(join(dir, 'index.html'), readFileSync(new URL('../web/index.html', import.meta.url)))
    const db = await openDb({}, ':memory:')
    server = createApp(dir, bankApi(openBank(db, pack), openAuth(db), connector), connector)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })

  it('gives the token only to a signed-in user', async () => {
    const res = await fetch(base + '/api/sathi-token')
    expect(res.status).toBe(401)
    expect(await res.text()).not.toContain('tok')
  })

  it('puts no Sathi script in the page, but allows its address for the later load', async () => {
    const res = await fetch(base + '/')
    expect(await res.text()).not.toContain('sathi.js')
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self' https://sathi.example")
  })
})
