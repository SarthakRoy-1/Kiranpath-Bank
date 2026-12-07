import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp, HEADERS, resolveStatic } from '../server/app.ts'
import { openAuth } from '../server/auth.ts'
import { bankApi } from '../server/bankApi.ts'
import { openBank } from '../server/bankDb.ts'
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

describe('hosted copy', () => {
  it('sends the same security headers as the Node server', () => {
    const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
    const hosted = Object.fromEntries(config.headers[0].headers.map((h: { key: string; value: string }) => [h.key, h.value]))
    expect(hosted).toEqual(HEADERS)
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

describe('Sathi only after sign-in', () => {
  const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
  const connector: Connector = { url: 'https://sathi.example', pageToken: async () => 'tok' }
  let dir: string
  let base: string
  let server: ReturnType<typeof createApp>

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sathi-'))
    await writeFile(join(dir, 'index.html'), readFileSync(new URL('../web/index.html', import.meta.url)))
    const bank = openBank(':memory:', pack)
    server = createApp(dir, bankApi(bank, openAuth(bank.db), connector), connector)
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
