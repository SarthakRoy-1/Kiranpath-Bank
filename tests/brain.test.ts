import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LANGS } from '../web/src/journey.ts'
import type { Pack } from '../web/src/journey.ts'
import { understand } from '../web/src/sathi/brain.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
// The fixed figures in these tests were worked out at 24% a year.
pack.terms.interestRate = 24
const ask = (screenId: string, text: string, lang: 'hi' | 'en' = 'en', values: Record<string, string> = {}) =>
  understand(pack, pack.screens.find((s) => s.id === screenId)!, lang, values, text)

describe('understand', () => {
  it.each([
    ['ekyc', 'Where does this OTP come from?', 'en', 'otp'],
    ['ekyc', 'ओटीपी कहाँ से आएगा', 'hi', 'otp'],
    ['loan', 'what is my income field', 'en', 'monthly_income'],
    ['loan', 'कितने महीने में चुकाना है', 'hi', 'tenure'],
    ['mandate', 'will money be deducted?', 'en', 'mandate_consent'],
    ['kfs', 'how do I sign', 'en', 'esign'],
  ] as const)('%s: "%s" points at %s', (screen, text, lang, fieldId) => {
    expect(ask(screen, text, lang)?.fieldId).toBe(fieldId)
  })

  it.each(LANGS)('answers "what now" in %s with the first unfilled field', (lang) => {
    const question = pack.commands.step[lang][0]
    expect(ask('loan', question, lang)?.fieldId).toBe('name')
    expect(ask('loan', question, lang, { name: 'Sunita' })?.fieldId).toBe('business')
  })

  it('reads fees only from the chosen offer', () => {
    expect(ask('loan', 'what are the fees')?.say).toBe(pack.ui.feesFirst.en)
    const chosen = ask('kfs', 'what are the fees', 'en', { loan_amount: '20000', tenure: '12' })!.say
    expect(chosen).toContain('four hundred rupees')
    expect(chosen).toContain('one thousand eight hundred ninety-one rupees')
  })

  it('gives the helpline when asked for the bank', () => {
    expect(ask('welcome', 'talk to the bank')?.say).toContain(pack.helpline)
  })

  it.each(['', 'what is the weather', 'namesake', 'should I take this'])('admits it does not know: "%s"', (text) => {
    expect(ask('loan', text)).toBeNull()
  })
})
