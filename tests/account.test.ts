import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { debit, maturity, openAccount, openDeposit, openRecurring, payBill, recurringMaturity } from '../web/src/account.ts'
import type { Pack } from '../web/src/journey.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const text = { en: 'x', hi: 'x' }
const fresh = () => openAccount(pack.bank)

describe('sample account', () => {
  it('takes money out once and records it first', () => {
    const account = fresh()
    expect(debit(account, 500, text, text)).toBeNull()
    expect(account.balance).toBe(pack.bank.balance - 500)
    expect(account.entries[0].amount).toBe(-500)
    expect(pack.bank.transactions).toHaveLength(account.entries.length - 1)
  })

  it.each([[0, 'badAmount'], [-5, 'badAmount'], [1.5, 'badAmount'], [NaN, 'badAmount'], [100001, 'badAmount'], [99999, 'noFunds']])(
    'refuses %s and changes nothing',
    (amount, refusal) => {
      const account = fresh()
      expect(debit(account, amount, text, text)).toBe(refusal)
      expect(account).toEqual(fresh())
    },
  )

  it('pays a bill only once', () => {
    const account = fresh()
    const [bill] = pack.bank.bills
    expect(payBill(account, bill, text)).toBeNull()
    expect(payBill(account, bill, text)).toBe('alreadyPaid')
    expect(account.balance).toBe(pack.bank.balance - bill.amount)
  })

  it('takes only the first instalment of a recurring deposit', () => {
    expect(recurringMaturity(1000, 12, 0)).toBe(12000)
    expect(recurringMaturity(1000, 12, 8)).toBeGreaterThan(12000)
    expect(recurringMaturity(1000, 12, 8)).toBeLessThan(maturity(12000, 12, 8))
    const account = fresh()
    expect(openRecurring(account, 99, pack.bank.deposits[0], text, text)).toBe('badAmount')
    expect(openRecurring(account, 500, pack.bank.deposits[0], text, text)).toBeNull()
    expect(account.balance).toBe(pack.bank.balance - 500)
    expect(account.deposits[0].recurring).toBe(true)
  })

  it('adds deposit interest every three months', () => {
    expect(maturity(10000, 12, 8)).toBe(10824)
    const account = fresh()
    expect(openDeposit(account, 999, pack.bank.deposits[0], text, text)).toBe('badAmount')
    expect(openDeposit(account, 5000, pack.bank.deposits[0], text, text)).toBeNull()
    expect(account.deposits).toHaveLength(1)
  })
})
