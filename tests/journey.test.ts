import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fieldError, findOffer, loanLimit, maxLoan, rateFor, validatePack } from '../web/src/journey.ts'
import type { Pack } from '../web/src/journey.ts'

// The fixed figures in these tests were worked out at 24% a year.
const load = (): Pack => {
  const loaded: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
  loaded.terms.interestRate = 24
  return loaded
}
const pack = load()
const field = (id: string) => pack.screens.flatMap((s) => s.fields).find((f) => f.id === id)!

describe('journey pack', () => {
  it('is valid and has the seven screens in order', () => {
    expect(validatePack(pack)).toEqual([])
    expect(pack.screens.map((s) => s.id)).toEqual(['welcome', 'aadhaar_upload', 'loan', 'ekyc', 'statement', 'mandate', 'kfs'])
  })

  it.each(['aadhaar', 'aadhaar_file', 'statement_file', 'otp', 'mandate_consent', 'mandate_approve', 'kfs_consent', 'esign'])('protects %s', (id) => {
    expect(field(id)).toMatchObject({ protected: true, actions: [] })
  })

  it('rejects an action on a protected field, a missing translation and a bad example', () => {
    const bad = load()
    bad.screens[3].fields[1].actions = ['fill']
    bad.screens[0].title.hi = ''
    bad.terms.examples.push({ amount: 20000, tenureMonths: 5 })
    expect(validatePack(bad).join('\n')).toMatch(/protected/)
    expect(validatePack(bad).join('\n')).toMatch(/missing hi/)
    expect(validatePack(bad).join('\n')).toMatch(/not offered/)
  })

  it('asks for income before the amount, and offers 3, 6, 9 and 12 months', () => {
    const loan = pack.screens[2].fields.map((f) => f.id)
    expect(loan.indexOf('monthly_income')).toBeLessThan(loan.indexOf('loan_amount'))
    expect(field('tenure').options!.map((o) => o.value)).toEqual(['3', '6', '9', '12'])
  })
})

describe('loan figures', () => {
  it.each([[900, 11], [750, 11], [749, 14.5], [680, 14.5], [679, 19], [650, 19]])('gives score %i the rate %f%%', (score, rate) => {
    expect(rateFor(pack.terms, score)).toBe(rate)
  })

  it('lends more and charges less at a better score', () => {
    const at = (score: number) => {
      const own = load()
      own.terms.interestRate = rateFor(own.terms, score)
      return { emi: findOffer(own, '50000', '12')!.kfs.emi, most: maxLoan(own, 10000, 12) }
    }
    expect(at(800).emi).toBeLessThan(at(660).emi)
    expect(at(800).most).toBeGreaterThan(at(660).most)
  })

  it('rejects rates that leave a score without one', () => {
    const bad = load()
    bad.terms.rates.pop()
    expect(validatePack(bad).join()).toMatch(/terms.rates/)
  })

  // Worked out by hand beforehand, so the formula is checked against fixed numbers.
  it.each([
    [10000, 6, 1785, 32.5, 9764],
    [20000, 12, 1891, 28.7, 19528],
    [30000, 6, 5356, 32.6, 29292],
  ])('%i over %i months', (amount, months, emi, apr, amountReceived) => {
    expect(findOffer(pack, String(amount), String(months))!.kfs).toMatchObject({ emi, apr, amountReceived, totalPayable: emi * months })
  })

  it('works for any whole amount and no other period', () => {
    expect(findOffer(pack, '25750', '9')!.kfs.emi).toBeGreaterThan(0)
    for (const [amount, months] of [['25000', '5'], ['999', '6'], ['500001', '12'], ['abc', '6'], ['', '']])
      expect(findOffer(pack, amount, months)).toBeUndefined()
  })

  it('never lets the instalment pass 50% of income', () => {
    for (const income of [5000, 10000, 15000, 80000])
      for (const months of [3, 6, 9, 12]) {
        const most = maxLoan(pack, income, months)
        expect(findOffer(pack, String(most), String(months))!.kfs.emi).toBeLessThanOrEqual(income * 0.5)
      }
    expect(maxLoan(pack, 10000, 12)).toBe(52800)
    expect(maxLoan(pack, 10_000_000, 12)).toBe(500000)
  })

  // Published example figures for ₹2,00,000 over 36 months, as an outside check on the instalment formula.
  it.each([[11, 6548], [14.5, 6884], [19, 7331]])('matches the usual EMI at %f%% a year', (interestRate, emi) => {
    const other = load()
    other.terms.interestRate = interestRate
    other.screens[2].fields.find((f) => f.id === 'tenure')!.options!.push({ value: '36', label: field('tenure').label })
    expect(findOffer(other, '200000', '36')!.kfs.emi).toBe(emi)
  })

  const limit = (monthly_income: string, loan_amount: string, tenure = '') => loanLimit(pack, { monthly_income, loan_amount, tenure })

  it('refuses one crore on ten thousand a month', () => {
    expect(limit('10000', '10000000')).toMatchObject({ fieldId: 'loan_amount', amount: 52800 })
  })

  it('points at the period when more months would allow the loan', () => {
    expect(limit('10000', '30000', '3')).toMatchObject({ fieldId: 'tenure', amount: 14400 })
    expect(limit('10000', '30000', '12')).toBeNull()
  })

  it('handles small loans, small incomes and empty boxes', () => {
    expect(limit('10000', '500')).toMatchObject({ key: 'underMinimum' })
    expect(limit('150', '')).toMatchObject({ fieldId: 'monthly_income' })
    expect(limit('', '')).toBeNull()
    expect(limit('', '20000')).toBeNull()
  })
})

describe('fieldError', () => {
  it.each([
    ['otp', '123456', null],
    ['otp', '12345', 'invalid'],
    ['otp', '', 'required'],
    ['monthly_income', '15000', null],
    ['monthly_income', '999', 'invalid'],
    ['monthly_income', 'abc', 'invalid'],
    ['loan_amount', '20000', null],
    ['loan_amount', '25.5', 'invalid'],
    ['purpose', 'school fees', null],
    ['name', '   ', 'required'],
    ['kfs_consent', '', 'required'],
    ['kfs_consent', 'yes', null],
    ['statement_file', '', 'required'],
  ])('%s = "%s" gives %s', (id, value, expected) => {
    expect(fieldError(field(id), value)).toBe(expected)
  })
})
