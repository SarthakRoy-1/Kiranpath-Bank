import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Lang, Pack } from '../web/src/journey.ts'
import { createSession } from '../web/src/sathi/session.ts'
import { captureAll } from '../web/src/sathi/statement.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const loan = pack.screens.find((s) => s.id === 'loan')!
const read = (lang: Lang, text: string, expected = 'name') =>
  Object.fromEntries(captureAll(loan, text, expected).map((c) => [c.fieldId, c.value]))

describe('one statement, several details', () => {
  const all = { name: 'Sunita Das', business: 'tailoring shop', loan_amount: '20000', purpose: 'a sewing machine', monthly_income: '15000', tenure: '12' }

  it.each([
    'my name is Sathi and I need 20,000 rupees for a tailoring machine',
    'my name is Sathi I need 20,000 rupees for a tailoring machine',
    'My name is Sathi, and I need twenty thousand rupees for a tailoring machine.',
  ])('%s', (text) => {
    expect(read('en', text)).toEqual({ name: 'Sathi', loan_amount: '20000', purpose: 'a tailoring machine' })
  })

  it.each([
    'my name is Sunita Das, I run a tailoring shop, I need twenty thousand rupees for a sewing machine, I earn fifteen thousand a month and I will repay in one year',
    'my name is Sunita Das I run a tailoring shop I need 20000 rupees for a sewing machine I earn 15000 a month and I will repay in 12 months',
  ])('fills all six: %s', (text) => {
    expect(read('en', text)).toEqual(all)
  })

  it('reads a Hindi statement', () => {
    expect(read('hi', 'मेरा नाम सुनीता है और मुझे सिलाई मशीन के लिए बीस हज़ार रुपये चाहिए')).toEqual({ name: 'सुनीता', loan_amount: '20000', purpose: 'सिलाई मशीन' })
  })

  it('keeps joined words inside one answer', () => {
    expect(read('en', 'I run a tea and snacks shop', 'business')).toEqual({ business: 'tea and snacks shop' })
    expect(read('en', 'bread and butter shop', 'business')).toEqual({ business: 'bread and butter shop' })
  })

  it('leaves a doubtful number to be asked', () => {
    expect(read('en', 'my name is Sunita, 20000')).toEqual({ name: 'Sunita' })
    expect(read('en', 'I need 10000 rupees, I need 20000 rupees', 'loan_amount')).not.toHaveProperty('loan_amount')
  })

  it('fills what was said, asks only for what is missing, then checks all', () => {
    const session = createSession(pack)
    const ctx = { screen: loan, lang: 'en' as const, values: {} as Record<string, string> }
    session.choose('do', ctx)
    /** Says something and writes the answers into the boxes, as the page would. */
    const say = (text: string) => {
      const out = session.hear(text, ctx)
      for (const act of out.acts ?? []) if (act.value !== undefined) ctx.values[act.fieldId] = act.value
      return out
    }
    expect(say('my name is Sathi and I need 20,000 rupees for a tailoring machine').acts!.length).toBeGreaterThan(1)
    expect(session.prompt(ctx).highlight).toBe('business')
    say('tailoring shop')
    session.prompt(ctx)
    say('15000')
    session.prompt(ctx)
    say('no')
    session.prompt(ctx)
    say('one year')
    expect(session.prompt(ctx).readback![0]).toEqual({ fieldId: 'name', text: 'Your name is Sathi.' })
    expect(say('yes').say).toBe(pack.ui.confirmed.en)
  })
})
