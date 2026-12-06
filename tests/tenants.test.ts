// Banks that Sathi serves: one-time pairing code, then a key only that bank's server holds, then short-lived page tokens.
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { openTenants, sign } from '../server/tenants.ts'

const ORIGIN = 'https://demo-bank.example'
const setup = () => {
  let time = 1_000_000
  const tenants = openTenants(new DatabaseSync(':memory:'), () => time)
  return { tenants, tick: (ms: number) => (time += ms), now: () => time }
}

describe('adding a bank', () => {
  it('takes a name and a web address, and nothing else', () => {
    const { tenants } = setup()
    expect(tenants.add('Demo Bank', ORIGIN)).toMatchObject({ id: expect.any(Number) })
    for (const origin of ['demo-bank.example', 'javascript:alert(1)', 'https://demo-bank.example/path', 'ftp://x.example', 'http://demo-bank.example'])
      expect(tenants.add('X', origin)).toEqual({ error: 'badOrigin' })
    expect(tenants.add('', ORIGIN)).toEqual({ error: 'badName' })
    // Plain http is for the machine's own demos only.
    expect(tenants.add('Local', 'http://localhost:3001')).toMatchObject({ id: expect.any(Number) })
  })
})

describe('pairing', () => {
  it('pairs once with the code, from the registered address, and gives a key', () => {
    const { tenants } = setup()
    const { id } = tenants.add('Demo Bank', ORIGIN) as { id: number }
    const code = tenants.newCode(id)!
    expect(code.length).toBeGreaterThan(20)
    const paired = tenants.pair(code, ORIGIN)
    expect(paired).toMatchObject({ siteId: id, key: expect.any(String) })
    expect(tenants.list()[0]).toMatchObject({ status: 'connected' })
    // The code is spent.
    expect(tenants.pair(code, ORIGIN)).toEqual({ error: 'badCode' })
  })

  it('refuses a wrong code, another address, and an old code', () => {
    const { tenants, tick } = setup()
    const { id } = tenants.add('Demo Bank', ORIGIN) as { id: number }
    const code = tenants.newCode(id)!
    expect(tenants.pair('not-the-code', ORIGIN)).toEqual({ error: 'badCode' })
    expect(tenants.pair(code, 'https://lookalike.example')).toEqual({ error: 'badCode' })
    // A wrong address does not spend the code.
    tick(11 * 60_000)
    expect(tenants.pair(code, ORIGIN)).toEqual({ error: 'badCode' })
  })

  it('keeps only a hash of the code', () => {
    const db = new DatabaseSync(':memory:')
    const tenants = openTenants(db)
    const { id } = tenants.add('Demo Bank', ORIGIN) as { id: number }
    const code = tenants.newCode(id)!
    expect(JSON.stringify(db.prepare('SELECT * FROM banks').all())).not.toContain(code)
  })

  it('stops guessing', () => {
    const { tenants } = setup()
    const { id } = tenants.add('Demo Bank', ORIGIN) as { id: number }
    const code = tenants.newCode(id)!
    for (let i = 0; i < 10; i++) tenants.pair(`guess-${i}`, ORIGIN)
    expect(tenants.pair(code, ORIGIN)).toEqual({ error: 'tooManyTries' })
  })
})

describe('the bank server asks for a page token', () => {
  const paired = () => {
    const kit = setup()
    const { id } = kit.tenants.add('Demo Bank', ORIGIN) as { id: number }
    const { key } = kit.tenants.pair(kit.tenants.newCode(id)!, ORIGIN) as { key: string }
    return { ...kit, id, key }
  }
  const ask = (kit: ReturnType<typeof paired>, over: Partial<{ siteId: number; stamp: number; body: string; key: string }> = {}) => {
    const body = over.body ?? '{}'
    const stamp = over.stamp ?? kit.now()
    return kit.tenants.token(over.siteId ?? kit.id, String(stamp), body, sign(over.key ?? kit.key, `${stamp}.${body}`))
  }

  it('gives a token for a good signature, which works only from the registered address', () => {
    const kit = paired()
    const issued = ask(kit) as { token: string }
    expect(issued.token).toEqual(expect.any(String))
    expect(kit.tenants.check(issued.token, ORIGIN)).toMatchObject({ siteId: kit.id })
    expect(kit.tenants.check(issued.token, 'https://lookalike.example')).toBeNull()
    expect(kit.tenants.check('garbage', ORIGIN)).toBeNull()
  })

  it('refuses a wrong key, an old stamp and a body that was changed', () => {
    const kit = paired()
    expect(ask(kit, { key: 'another-key' })).toEqual({ error: 'badSignature' })
    expect(ask(kit, { stamp: kit.now() - 6 * 60_000 })).toEqual({ error: 'badSignature' })
    const stamp = kit.now()
    expect(kit.tenants.token(kit.id, String(stamp), '{"x":1}', sign(kit.key, `${stamp}.{}`))).toEqual({ error: 'badSignature' })
    expect(ask(kit, { siteId: 999 })).toEqual({ error: 'badSignature' })
  })

  it('lets a token run out', () => {
    const kit = paired()
    const { token } = ask(kit) as { token: string }
    kit.tick(16 * 60_000)
    expect(kit.tenants.check(token, ORIGIN)).toBeNull()
  })

  it('ends everything when the bank is disconnected, disabled or its key changed', () => {
    const kit = paired()
    const { token } = ask(kit) as { token: string }
    kit.tenants.disconnect(kit.id)
    expect(kit.tenants.check(token, ORIGIN)).toBeNull()
    expect(ask(kit)).toEqual({ error: 'badSignature' })
    // Pairing again gives a different key, so the old one is dead.
    const second = kit.tenants.pair(kit.tenants.newCode(kit.id)!, ORIGIN) as { key: string }
    expect(second.key).not.toBe(kit.key)
    expect(ask(kit)).toEqual({ error: 'badSignature' })
    expect(ask(kit, { key: second.key })).toMatchObject({ token: expect.any(String) })
    kit.tenants.disable(kit.id)
    expect(ask(kit, { key: second.key })).toEqual({ error: 'badSignature' })
  })
})
