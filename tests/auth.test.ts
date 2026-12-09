import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { openAuth } from '../server/auth.ts'
import { bankApi } from '../server/bankApi.ts'
import { openBank } from '../server/bankDb.ts'
import { openDb } from '../server/db.ts'
import { normalizePhone, passwordChecks, passwordScore, signupError } from '../web/src/authRules.ts'
import type { Pack } from '../web/src/journey.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
// Made-up values, for tests only.
const PASS = 'Blue-Kettle-42!x'
const form = {
  name: 'Test Person', email: 'test.person@example.com', confirmEmail: 'test.person@example.com',
  phone: '90000 00001', password: PASS, confirmPassword: PASS, consent: true,
}

describe('sign-up rules', () => {
  it('reads an Indian mobile number in the usual ways, and nothing else', () => {
    for (const typed of ['9000000001', '+91 90000-00001', '09000000001']) expect(normalizePhone(typed)).toBe('9000000001')
    for (const typed of ['12345', '5000000001', '90000000011', 'abcdefghij']) expect(normalizePhone(typed)).toBeNull()
  })

  it.each([
    ['short', 'Ab1!x'], ['no capital', 'blue-kettle-42'], ['no small letter', 'BLUE-KETTLE-42'],
    ['no number', 'Blue-Kettle-xx'], ['no symbol', 'BlueKettle42xx'], ['a common word', 'Password-123'],
    ['the email name', 'Test.Person-42'], ['the phone number', 'Aa!9000000001'], ['too long', `Aa1!${'x'.repeat(200)}`],
  ])('does not accept a password with %s', (_why, password) => {
    expect(signupError({ ...form, password, confirmPassword: password })).toBe('passwordWeak')
  })

  it('names the first thing wrong with the form', () => {
    expect(signupError(form)).toBeNull()
    expect(signupError({ ...form, name: '1' })).toBe('nameInvalid')
    expect(signupError({ ...form, email: 'x@y' })).toBe('emailInvalid')
    expect(signupError({ ...form, confirmEmail: 'other@example.com' })).toBe('emailMismatch')
    expect(signupError({ ...form, phone: '123' })).toBe('phoneInvalid')
    expect(signupError({ ...form, confirmPassword: PASS + 'y' })).toBe('passwordMismatch')
    expect(signupError({ ...form, consent: false })).toBe('consentNeeded')
    expect(signupError(null)).toBe('nameInvalid')
  })

  it('scores a better password higher', () => {
    expect(passwordScore('')).toBe(0)
    expect(passwordScore('abc')).toBeLessThan(passwordScore('abcDEF12'))
    expect(passwordScore(PASS)).toBe(4)
    expect(Object.values(passwordChecks(PASS)).every(Boolean)).toBe(true)
  })
})

describe('accounts and sessions', () => {
  let clock = 0
  const open = async () => {
    const db = await openDb({}, ':memory:')
    return { db, auth: openAuth(db, () => clock) }
  }

  it('keeps a salted hash, never the password', async () => {
    const { db, auth } = await open()
    const { token } = (await auth.signup(form)) as { token: string }
    await auth.signup({ ...form, email: 'b@example.com', confirmEmail: 'b@example.com', phone: '9000000002' })
    const rows = (await db.execute('SELECT * FROM users')).rows as { salt: Uint8Array; hash: Uint8Array }[]
    expect(JSON.stringify(rows)).not.toContain(PASS)
    // The same password gives a different hash, because each has its own salt.
    expect(Buffer.from(rows[0].hash).equals(Buffer.from(rows[1].hash))).toBe(false)
    const sessions = (await db.execute('SELECT * FROM sessions')).rows
    expect(JSON.stringify(sessions)).not.toContain(token)
  })

  it('refuses a second account with the same email or phone', async () => {
    const { auth } = await open()
    await auth.signup(form)
    expect(await auth.signup({ ...form, phone: '9000000002' })).toEqual({ error: 'accountExists' })
    expect(await auth.signup({ ...form, email: 'b@example.com', confirmEmail: 'b@example.com' })).toEqual({ error: 'accountExists' })
  })

  it('signs in with email or phone, shows masked details, and tells an unknown account from a wrong password', async () => {
    const { auth } = await open()
    await auth.signup(form)
    for (const who of ['Test.Person@Example.com', '+91 9000000001']) {
      const result = await auth.login(who, PASS)
      expect(result).toMatchObject({ user: { name: 'Test Person', email: 't••••@example.com', phone: 'XXXXXX0001' } })
    }
    expect(await auth.login(form.email, 'wrong-Password-1')).toEqual({ error: 'loginWrong' })
    expect(await auth.login('nobody@example.com', PASS)).toEqual({ error: 'noAccount' })
    expect(await auth.login(null, null)).toEqual({ error: 'loginWrong' })
  })

  it('locks an account for 15 minutes after five wrong passwords, by either name', async () => {
    const { auth } = await open()
    await auth.signup(form)
    for (let i = 0; i < 5; i++) await auth.login(i % 2 ? form.email : form.phone, 'wrong-Password-1')
    expect(await auth.login(form.email, PASS)).toEqual({ error: 'tooManyTries' })
    clock += 15 * 60_000 + 1
    expect(await auth.login(form.email, PASS)).toHaveProperty('token')
  })

  it('ends a session on sign-out, when idle, after 8 hours, and when a newer sign-in is made', async () => {
    const { auth } = await open()
    const token = async () => ((await auth.login(form.email, PASS)) as { token: string }).token
    await auth.signup(form)

    const first = await token()
    const second = await token()
    expect(await auth.user(first)).toBeNull()
    expect(await auth.user(second)).not.toBeNull()
    await auth.logout(second)
    expect(await auth.user(second)).toBeNull()

    const idle = await token()
    clock += 31 * 60_000
    expect(await auth.user(idle)).toBeNull()

    const long = await token()
    for (let i = 0; i < 16; i++) {
      clock += 29 * 60_000
      await auth.user(long)
    }
    clock += 29 * 60_000
    expect(await auth.user(long)).toBeNull()
  })
})

describe('sign-in over the API', () => {
  let server: ReturnType<typeof createApp>
  let base: string

  beforeAll(async () => {
    const db = await openDb({}, ':memory:')
    server = createApp(tmpdir(), bankApi(openBank(db, pack), openAuth(db)))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
  })
  afterAll(() => server.close())

  const post = (path: string, body: unknown, cookie = '') =>
    fetch(`${base}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })

  it('keeps the bank closed without a session and gives each customer their own', async () => {
    expect((await fetch(`${base}/bank`)).status).toBe(401)
    expect((await post('bank', { type: 'bill', bill: 'phone' })).status).toBe(401)
    expect((await (await fetch(`${base}/auth/me`)).json()).user).toBeNull()

    const join = async (email: string, phone: string) => {
      const res = await post('auth/signup', { ...form, email, confirmEmail: email, phone })
      expect(res.status).toBe(200)
      const cookie = res.headers.get('set-cookie')!
      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('SameSite=Strict')
      return cookie.split(';')[0]
    }
    const one = await join('one@example.com', '9000000011')
    const two = await join('two@example.com', '9000000012')

    expect((await post('bank', { type: 'bill', bill: 'phone' }, one)).status).toBe(200)
    const read = async (cookie: string) => (await (await fetch(`${base}/bank`, { headers: { cookie } })).json())
    expect((await read(one)).paidBills).toEqual(['phone'])
    expect((await read(two)).paidBills).toEqual([])

    expect((await post('auth/logout', {}, one)).status).toBe(200)
    expect((await fetch(`${base}/bank`, { headers: { cookie: one } })).status).toBe(401)
  })

  it('answers a bad sign-up with the reason and no session', async () => {
    const res = await post('auth/signup', { ...form, password: 'short', confirmPassword: 'short' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'passwordWeak' })
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})
