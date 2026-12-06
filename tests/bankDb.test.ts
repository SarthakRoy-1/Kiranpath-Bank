import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { bankApi } from '../server/bankApi.ts'
import { openAuth } from '../server/auth.ts'
import { openBank } from '../server/bankDb.ts'
import { openAccount, statementCsv } from '../web/src/account.ts'
import { findOffer, schedule } from '../web/src/journey.ts'
import type { Pack } from '../web/src/journey.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const start = pack.bank.balance
let dir: string

beforeAll(async () => (dir = await mkdtemp(join(tmpdir(), 'bank-'))))
afterAll(() => rm(dir, { recursive: true, force: true }))

describe('bank database', () => {
  it('starts from the made-up sample', () => {
    const state = openBank(':memory:', pack).read(1)
    expect(state.balance).toBe(start)
    expect(state.entries).toEqual(pack.bank.transactions)
  })

  it('still has every change after it is closed and opened again', () => {
    const path = join(dir, 'kept.db')
    const first = openBank(path, pack)
    expect(first.act(1, { type: 'transfer', payee: 'rina', amount: 500 }).refusal).toBeNull()
    expect(first.act(1, { type: 'bill', bill: 'phone' }).refusal).toBeNull()
    expect(first.act(1, { type: 'deposit', months: 12, amount: 1000, recurring: false }).refusal).toBeNull()
    expect(first.act(1, { type: 'switch', name: 'lockCard', on: true }).refusal).toBeNull()
    const saved = first.read(1)
    first.close()
    const again = openBank(path, pack)
    expect(again.read(1)).toEqual(saved)
    expect(saved.balance).toBe(start - 500 - 299 - 1000)
    expect(saved.entries.map((e) => e.amount).slice(0, 3)).toEqual([-1000, -299, -500])
    expect(saved.paidBills).toEqual(['phone'])
    expect(saved.cardSwitches).toEqual(['lockCard'])
    again.close()
  })

  it.each([
    [null], ['transfer'], [{ type: 'drop' }], [{ type: 'transfer', payee: 'nobody', amount: 10 }],
    [{ type: 'transfer', payee: 'rina', amount: '10' }], [{ type: 'transfer', payee: 'rina', amount: -10 }],
    [{ type: 'transfer', payee: 'rina', amount: 99999 }], [{ type: 'bill', bill: "x'; DROP TABLE entries;--" }],
    [{ type: 'deposit', months: 7, amount: 5000, recurring: false }], [{ type: 'switch', name: 'other', on: true }],
    [{ type: 'switch', name: 'lockCard', on: 'yes' }], [{ type: 'request', topic: 'other' }],
  ])('refuses %j and changes nothing', (action) => {
    const bank = openBank(':memory:', pack)
    const before = bank.read(1)
    expect(bank.act(1, action).refusal).not.toBeNull()
    expect(bank.read(1)).toEqual(before)
  })
})

describe('service requests', () => {
  it('keeps each one once', () => {
    const bank = openBank(':memory:', pack)
    expect(bank.act(1, { type: 'request', topic: 'cheque25' }).refusal).toBeNull()
    expect(bank.act(1, { type: 'request', topic: 'complaintApp' }).refusal).toBeNull()
    expect(bank.act(1, { type: 'request', topic: 'cheque25' }).refusal).toBe('alreadyAsked')
    expect(bank.read(1).requests).toEqual(['cheque25', 'complaintApp'])
  })

  it('puts the prototype notice and every entry in the statement file', () => {
    const lines = statementCsv(pack, 'en', openAccount(pack.bank)).split('\r\n')
    expect(lines[0]).toContain(pack.ui.prototypeTag.en)
    expect(lines).toHaveLength(pack.bank.transactions.length + 2)
  })
})

describe('bills and cards', () => {
  const fresh = () => openBank(':memory:', pack)

  it('keeps auto-pay choices and takes no unknown bill', () => {
    const bank = fresh()
    bank.act(1, { type: 'autopay', bill: 'water', on: true })
    bank.act(1, { type: 'autopay', bill: 'water', on: true })
    expect(bank.read(1).autopay).toEqual(['water'])
    bank.act(1, { type: 'autopay', bill: 'water', on: false })
    expect(bank.read(1).autopay).toEqual([])
    expect(bank.act(1, { type: 'autopay', bill: 'nothing', on: true }).refusal).toBe('badRequest')
  })

  it('pays no more of the card bill than is owed', () => {
    const bank = fresh()
    const { due } = pack.bank.credit
    expect(bank.act(1, { type: 'cardpay', amount: due + 1 }).refusal).toBe('badAmount')
    expect(bank.act(1, { type: 'cardpay', amount: -1 }).refusal).toBe('badAmount')
    expect(bank.act(1, { type: 'cardpay', amount: due }).state).toMatchObject({ creditDue: 0, balance: start - due })
  })

  it('turns points into cashback only while there are enough', () => {
    const bank = fresh()
    expect(bank.act(1, { type: 'redeem', reward: 'cash250' }).state).toMatchObject({ points: pack.bank.credit.points - 900, balance: start + 250 })
    expect(bank.act(1, { type: 'redeem', reward: 'cash250' }).refusal).toBe('noPoints')
    expect(bank.act(1, { type: 'redeem', reward: 'free-money' }).refusal).toBe('badRequest')
  })

  it('takes only the listed limits and cards', () => {
    const bank = fresh()
    expect(bank.act(1, { type: 'limit', name: 'limitAtm', amount: 25000 }).refusal).toBeNull()
    expect(bank.act(1, { type: 'limit', name: 'limitAtm', amount: 999999 }).refusal).toBe('badRequest')
    expect(bank.act(1, { type: 'limit', name: 'toString', amount: 1 }).refusal).toBe('badRequest')
    expect(bank.act(1, { type: 'block', card: 'credit' }).state.blocked).toEqual(['credit'])
    expect(bank.act(1, { type: 'switch', name: 'creditOnline', on: true }).refusal).toBe('blockedText')
    expect(bank.act(1, { type: 'switch', name: 'onlinePayments', on: true }).refusal).toBeNull()
    bank.act(1, { type: 'block', card: 'debit' })
    expect(bank.act(1, { type: 'limit', name: 'limitAtm', amount: 5000 }).refusal).toBe('blockedText')
    bank.act(1, { type: 'replace', card: 'debit' })
    expect(bank.act(1, { type: 'replace', card: 'credit' }).state.blocked).toEqual([])
    expect(bank.act(1, { type: 'block', card: 'gold' }).refusal).toBe('badRequest')
  })
})

describe('bank API', () => {
  let server: ReturnType<typeof createApp>
  let url: string
  let cookie: string

  beforeAll(async () => {
    const bank = openBank(':memory:', pack)
    const auth = openAuth(bank.db)
    server = createApp(dir, bankApi(bank, auth))
    const joined = await auth.signup({ name: 'Test Person', email: 'a@example.com', confirmEmail: 'a@example.com', phone: '9000000001', password: 'Blue-Kettle-42!x', confirmPassword: 'Blue-Kettle-42!x', consent: true })
    cookie = `kp_session=${(joined as { token: string }).token}`
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bank`
  })
  afterAll(() => server.close())

  const post = (body: string, headers: Record<string, string> = { 'content-type': 'application/json' }) => fetch(url, { method: 'POST', headers: { ...headers, cookie }, body })
  const balance = async () => (await (await fetch(url, { headers: { cookie } })).json()).balance

  it('takes money out only for a sound request', async () => {
    const res = await post(JSON.stringify({ type: 'transfer', payee: 'rina', amount: 100 }))
    expect(res.status).toBe(200)
    expect((await res.json()).state.balance).toBe(start - 100)
  })

  it.each([
    ['a form post from another site', '{"type":"bill","bill":"water"}', { 'content-type': 'text/plain' }, 415],
    ['a request marked cross-site', '{"type":"bill","bill":"water"}', { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, 403],
    ['broken JSON', '{', { 'content-type': 'application/json' }, 400],
    ['a huge body', JSON.stringify({ type: 'x'.repeat(5000) }), { 'content-type': 'application/json' }, 413],
  ])('turns away %s', async (_name, body, headers, status) => {
    const before = await balance()
    expect((await post(body, headers)).status).toBe(status)
    expect(await balance()).toBe(before)
  })

  it('knows no other API address', async () => {
    expect((await fetch(url + '/nope')).status).toBe(404)
    expect((await fetch(url, { method: 'DELETE' })).status).toBe(405)
  })

  it('limits how fast changes can be made', async () => {
    let last = 0
    for (let i = 0; i < 70 && last !== 429; i++) last = (await post('{"type":"drop"}')).status
    expect(last).toBe(429)
  })
})

describe('demo loans', () => {
  const rate = pack.terms.rates.at(-1)!.interestRate
  const take = { type: 'loan', amount: 20000, months: 6, rate }
  const offer = findOffer({ ...pack, terms: { ...pack.terms, interestRate: rate } }, '20000', '6')!

  it('pays out what is received after charges', () => {
    const { refusal, state } = openBank(':memory:', pack).act(1, take)
    expect(refusal).toBeNull()
    expect(state.balance).toBe(start + offer.kfs.amountReceived)
    expect(state.loans).toEqual([{ id: 1, amount: 20000, months: 6, rate, emi: offer.kfs.emi, paid: 0, closed: false }])
  })

  it('takes no rate, amount or period the pack does not offer', () => {
    const bank = openBank(':memory:', pack)
    for (const wrong of [{ rate: 1 }, { amount: pack.terms.maxAmount + 1 }, { months: 7 }, { amount: '20000' }]) {
      expect(bank.act(1, { ...take, ...wrong }).refusal).toBe('badRequest')
    }
    expect(bank.read(1).loans).toEqual([])
  })

  it('has a schedule that clears exactly the amount lent', () => {
    const rows = schedule({ id: 1, amount: 20000, months: 6, rate, emi: offer.kfs.emi, paid: 0, closed: false })
    expect(rows.reduce((sum, r) => sum + r.principal, 0)).toBe(20000)
    expect(rows.at(-1)!.left).toBe(0)
    expect(Math.abs(rows.at(-1)!.pay - offer.kfs.emi)).toBeLessThan(10)
  })

  it('closes after the last instalment or when paid off', () => {
    const bank = openBank(':memory:', pack)
    bank.act(1, take)
    for (let i = 0; i < 6; i++) expect(bank.act(1, { type: 'emi', loan: 1 }).refusal).toBeNull()
    expect(bank.read(1).loans[0]).toMatchObject({ paid: 6, closed: true })
    expect(bank.act(1, { type: 'emi', loan: 1 }).refusal).toBe('loanClosed')
    bank.act(1, take)
    const before = bank.read(1).balance
    expect(bank.act(1, { type: 'prepay', loan: 2 }).state.balance).toBe(before - 20000)
    expect(bank.act(1, { type: 'prepay', loan: 9 }).refusal).toBe('badRequest')
  })

  it('keeps no more than five, dropping a closed one first', () => {
    const bank = openBank(':memory:', pack)
    for (let i = 0; i < 5; i++) bank.act(1, take)
    expect(bank.act(1, take).refusal).toBe('tooManyLoans')
    bank.act(1, { type: 'prepay', loan: 1 })
    expect(bank.act(1, take).state.loans.map((l) => l.id)).toEqual([2, 3, 4, 5, 6])
  })
})
