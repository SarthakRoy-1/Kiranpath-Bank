import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loanLimit, maxLoan } from '../web/src/journey.ts'
import type { Lang, Pack } from '../web/src/journey.ts'
import { createSession } from '../web/src/sathi/session.ts'
import { captureAll } from '../web/src/sathi/statement.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const loan = pack.screens.find((s) => s.id === 'loan')!
const read = (lang: Lang, text: string, expected?: string) =>
  Object.fromEntries(captureAll(loan, text, expected).map((c) => [c.fieldId, c.value]))

function start(lang: Lang = 'en', values: Record<string, string> = {}) {
  const session = createSession(pack)
  const ctx = { screen: loan, lang, values }
  session.choose('do', ctx)
  const say = (text: string) => {
    const out = session.hear(text, ctx)
    for (const act of out.acts ?? []) if (act.value !== undefined) values[act.fieldId] = act.value
    return out
  }
  return { session, ctx, values, say }
}

describe('current EMIs in the lending limit', () => {
  const limit = (values: Record<string, string>) => loanLimit(pack, values)

  it('takes them out of the half of income allowed', () => {
    // 20000 income less 4000 of EMIs leaves the same room as 12000 income with none.
    expect(maxLoan(pack, 20000, 12, 4000)).toBe(maxLoan(pack, 12000, 12))
    expect(maxLoan(pack, 20000, 12, 15000)).toBe(0)
    expect(limit({ monthly_income: '10000', existing_emi: '0', loan_amount: '40000' })).toBeNull()
    expect(limit({ monthly_income: '10000', existing_emi: '3000', loan_amount: '40000' }))
      .toMatchObject({ fieldId: 'loan_amount', amount: maxLoan(pack, 10000, 12, 3000) })
  })

  it('says when they leave no room, apart from a low income', () => {
    expect(limit({ monthly_income: '10000', existing_emi: '5000' })).toMatchObject({ fieldId: 'existing_emi', key: 'noRoom' })
    expect(limit({ monthly_income: '150', existing_emi: '5000' })).toMatchObject({ key: 'incomeTooLow' })
  })
})

describe('saying zero', () => {
  it.each([
    ['en', ['no', 'No.', 'none', 'zero', 'nothing', 'no loan', 'no, I don\'t', '0', 'I have no EMI']],
    ['hi', ['नहीं', 'कोई नहीं', 'शून्य', 'कुछ नहीं', 'कोई लोन नहीं है', '०']],
  ] as const)('fills 0 when asked in %s', (lang, replies) => {
    for (const reply of replies) {
      const { say, values } = start(lang, { name: 'A', business: 'B', monthly_income: '15000' })
      say(reply)
      expect([reply, values]).toEqual([reply, { name: 'A', business: 'B', monthly_income: '15000', existing_emi: '0' }])
    }
  })

  it('means zero only for that question', () => {
    for (const reply of ['no', 'नहीं']) {
      const { say } = start('en', { name: 'A', business: 'B' })
      expect(say(reply).acts).toBeUndefined()
    }
    expect(read('en', 'zero', 'monthly_income')).toEqual({})
    expect(read('en', '12', 'tenure')).toEqual({ tenure: '12' })
    expect(read('en', 'none', 'name')).not.toHaveProperty('existing_emi')
  })

  it('does not take another no word as zero', () => {
    const { say } = start('en', { name: 'A', business: 'B', monthly_income: '15000' })
    for (const reply of ['stop', 'wait', 'yes']) expect(say(reply).acts).toBeUndefined()
  })

  it('takes a number when asked', () => {
    expect(read('en', '3000', 'existing_emi')).toEqual({ existing_emi: '3000' })
    expect(read('hi', 'तीन हज़ार', 'existing_emi')).toEqual({ existing_emi: '3000' })
  })
})

describe('income and EMI in one statement', () => {
  it.each([
    ['en', 'I earn 20000 and pay 3000 EMI'],
    ['en', 'I earn twenty thousand and pay three thousand EMI'],
    ['en', 'I pay 3000 EMI and earn 20000'],
    ['en', 'I earn 20,000, my EMI is 3,000'],
    ['hi', 'मेरी कमाई 20000 है और EMI 3000 है'],
    ['hi', 'मैं बीस हज़ार कमाता हूँ और तीन हज़ार EMI भरता हूँ'],
  ] as const)('%s: %s', (lang, text) => {
    expect(read(lang, text, 'name')).toEqual({ monthly_income: '20000', existing_emi: '3000' })
  })

  it('reads "no EMI" inside a statement, and never as a business', () => {
    expect(read('en', 'I earn 20000 and I have no EMI', 'name')).toEqual({ monthly_income: '20000', existing_emi: '0' })
    expect(read('en', 'I have a loan with 3000 EMI', 'business')).toEqual({ existing_emi: '3000' })
  })

  it('keeps a spoken hundred together', () => {
    expect(read('en', 'my EMI is two hundred and fifty', 'existing_emi')).toEqual({ existing_emi: '250' })
  })
})

describe('questions and no room', () => {
  it.each([
    ['en', 'what is my EMI'],
    ['hi', 'मेरी EMI कितनी है'],
  ] as const)('answers "%s: %s" and writes nothing', (lang, text) => {
    const { say } = start(lang, { name: 'A', business: 'B', monthly_income: '15000' })
    const out = say(text)
    expect(out.acts).toBeUndefined()
    expect(out.say).toBe(pack.ui.feesFirst[lang])
  })

  it('writes the EMI, stops asking, and a bare "no" does not rewrite it', () => {
    const { session, ctx, say, values } = start('en', { name: 'A', business: 'B', monthly_income: '10000' })
    expect(say('6000').acts).toMatchObject([{ fieldId: 'existing_emi', value: '6000' }])
    expect(session.prompt(ctx)).toEqual({ say: pack.ui.noRoom.en, highlight: 'existing_emi' })
    say('no')
    expect(values.existing_emi).toBe('6000')
    say('my EMI is 1000')
    expect(session.prompt(ctx).highlight).toBe('loan_amount')
  })

  it('checks again when EMIs are raised after the amount', () => {
    const { session, ctx, say } = start('en', { name: 'A', business: 'B', monthly_income: '10000', existing_emi: '0', loan_amount: '40000', purpose: 'C', tenure: '12' })
    say('my EMI is 3000')
    expect(session.prompt(ctx).highlight).toBe('loan_amount')
  })
})

describe('aadhaar upload', () => {
  const screen = pack.screens.find((s) => s.id === 'aadhaar_upload')!

  it('is left to the user, then Sathi offers Continue', () => {
    const session = createSession(pack)
    const ctx = { screen, lang: 'en' as const, values: {} as Record<string, string> }
    const first = session.choose('do', ctx)
    expect(first.say).toContain(pack.ui.yourStep.en)
    expect(first.highlight).toBe('aadhaar_file')
    for (const text of ['upload my aadhaar', 'attach it', 'yes']) expect(session.hear(text, ctx).acts).toBeUndefined()
    ctx.values.aadhaar_file = 'sample'
    expect(session.prompt(ctx)).toMatchObject({ highlight: 'aadhaar_next' })
    expect(session.hear('yes', ctx).acts).toMatchObject([{ fieldId: 'aadhaar_next', action: 'next' }])
  })
})
