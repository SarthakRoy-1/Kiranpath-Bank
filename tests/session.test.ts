import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Lang, Pack } from '../web/src/journey.ts'
import { findOffer } from '../web/src/journey.ts'
import { createSession } from '../web/src/sathi/session.ts'
import type { Out } from '../web/src/sathi/session.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
// The fixed figures in these tests were worked out at 24% a year.
pack.terms.interestRate = 24

function start(screenId: string, lang: Lang = 'en', values: Record<string, string> = {}) {
  const session = createSession(pack)
  const ctx = { screen: pack.screens.find((s) => s.id === screenId)!, lang, values }
  /** Says something and applies any approved change, as the page would. */
  const say = (text: string): Out => {
    const out = session.hear(text, ctx)
    for (const act of out.acts ?? []) if (act.value !== undefined) values[act.fieldId] = act.value
    return out
  }
  return { session, ctx, values, say }
}

const ANSWERS: Record<Lang, [string, string, string][]> = {
  en: [
    ['name', 'my name is Sarthak Roy', 'Sarthak Roy'],
    ['business', 'I have a tailoring shop', 'tailoring shop'],
    ['monthly_income', 'fifteen thousand', '15000'],
    ['existing_emi', 'no loan', '0'],
    ['loan_amount', 'twenty thousand rupees', '20000'],
    ['purpose', 'for a sewing machine', 'a sewing machine'],
    ['tenure', 'one year', '12'],
  ],
  hi: [
    ['name', 'मेरा नाम सुनीता है', 'सुनीता'],
    ['business', 'सिलाई की दुकान', 'सिलाई की दुकान'],
    ['monthly_income', 'पंद्रह हज़ार', '15000'],
    ['existing_emi', 'कोई नहीं', '0'],
    ['loan_amount', 'बीस हज़ार रुपये', '20000'],
    ['purpose', 'सिलाई मशीन', 'सिलाई मशीन'],
    ['tenure', 'बारह महीने', '12'],
  ],
}
const YES: Record<Lang, string> = { en: 'yes', hi: 'हाँ' }

describe('do it for me', () => {
  /** Answers every loan question, checking each is written at once, and returns the final check. */
  function answerAll(lang: Lang = 'en', values: Record<string, string> = {}) {
    const kit = start('loan', lang, values)
    let out = kit.session.choose('do', kit.ctx)
    for (const [id, spoken, value] of ANSWERS[lang]) {
      if (kit.values[id]) continue
      expect(out.highlight).toBe(id)
      const filled = kit.say(spoken)
      expect(filled.acts).toMatchObject([{ fieldId: id, value }])
      expect(filled.say).toBe('')
      out = kit.session.prompt(kit.ctx)
    }
    return { ...kit, review: out }
  }

  it.each(['en', 'hi'] as const)('fills each answer in %s, then checks them all once', (lang) => {
    const { session, ctx, values, say, review } = answerAll(lang)
    expect(values).toEqual(Object.fromEntries(ANSWERS[lang].map(([id, , value]) => [id, value])))
    // One part for each box, in order and with that box lit, then the question.
    expect(review.readback!.map((p) => p.fieldId)).toEqual([...ANSWERS[lang].map(([id]) => id), undefined])
    for (const [i, [id]] of ANSWERS[lang].entries())
      expect(review.readback![i].text.startsWith(ctx.screen.fields.find((f) => f.id === id)!.said![lang].split('{value}')[0])).toBe(true)
    expect(review.readback!.at(-1)!.text).toBe(pack.ui.reviewConfirm[lang])
    expect(session.asking).toBe('yesno')
    expect(say(YES[lang])).toMatchObject({ say: pack.ui.confirmed[lang], acts: [] })
    session.prompt(ctx)
    expect(session.waiting).toBe(true) // now offering to press Continue
    expect(say(YES[lang]).acts).toMatchObject([{ fieldId: 'loan_next', action: 'next' }])
  })

  it.each(['no', 'hmm', 'maybe', 'अच्छा'])('does not confirm after "%s", and asks change or cancel', (reply) => {
    const { session, say, values } = answerAll()
    const before = { ...values }
    const out = say(reply)
    expect(out.say).toBe(pack.ui.changeOrCancel.en)
    expect(out.acts).toBeUndefined()
    expect(session.asking).toBe('change')
    expect(values).toEqual(before)
  })

  it.each([
    ['en', 'no', 'change', 'income', '20000'],
    ['hi', 'नहीं', 'बदलना है', 'कमाई', 'बीस हज़ार'],
  ] as const)('changes a named answer in %s and checks again', (lang, no, change, field, amount) => {
    const { session, ctx, say, values } = answerAll(lang)
    say(no)
    expect(say(change).say).toContain(pack.ui.whichChange[lang])
    expect(say(field)).toMatchObject({ highlight: 'monthly_income' })
    expect(say(amount).acts).toMatchObject([{ fieldId: 'monthly_income', value: '20000' }])
    expect(values.monthly_income).toBe('20000')
    expect(session.prompt(ctx).readback!.at(-1)!.text).toBe(pack.ui.changedConfirm[lang])
    expect(say(YES[lang]).say).toBe(pack.ui.confirmed[lang])
  })

  it('does not write a loan the income cannot carry, and says the most allowed', () => {
    const { session, ctx, say, values } = start('loan')
    session.choose('do', ctx)
    say('my name is Sunita')
    say('I earn 10000 a month')
    const out = say('I need one crore rupees')
    expect(out.acts).toBeUndefined()
    expect(out.say).toContain('fifty-two thousand eight hundred')
    expect(values.loan_amount).toBeUndefined()
    expect(say('40000').acts).toMatchObject([{ fieldId: 'loan_amount', value: '40000' }])
  })

  it('asks for more months when the period is too short for the amount', () => {
    const { session, ctx, say, values } = start('loan', 'en', { name: 'A', business: 'B', monthly_income: '10000', existing_emi: '0', loan_amount: '30000', purpose: 'C' })
    session.choose('do', ctx)
    expect(say('three months').say).toContain('Choose more months')
    expect(values.tenure).toBeUndefined()
    expect(say('twelve months').acts).toMatchObject([{ fieldId: 'tenure', value: '12' }])
  })

  it('catches an income lowered after the amount', () => {
    const { session, ctx, say, values } = answerAll()
    say('my income is 2000')
    expect(values.monthly_income).toBe('2000')
    const next = session.prompt(ctx)
    expect(next.highlight).toBe('loan_amount')
    expect(session.asking).toBeNull()
  })

  it('after an edit, reads back only the changed answer and asks again', () => {
    const { session, ctx, say } = answerAll()
    say('no my income is 20000')
    const again = session.prompt(ctx)
    expect(again.say).toBe(pack.ui.changedIntro.en)
    expect(again.readback!.map((p) => p.fieldId)).toEqual(['monthly_income', undefined])
    expect(again.readback!.at(-1)!.text).toBe(pack.ui.changedConfirm.en)
    expect(say('yes').say).toBe(pack.ui.confirmed.en)
  })

  it('puts the question again when the answer was not taken', () => {
    const { session, ctx, say } = start('loan')
    session.choose('do', ctx)
    say('x'.repeat(200))
    expect(say('x'.repeat(200)).say).toContain(ctx.screen.fields.find((f) => f.id === 'name')!.ask!.en)
  })

  it('takes a correction said in one go', () => {
    const { say, values } = answerAll()
    expect(say('no my income is 20000').acts).toMatchObject([{ fieldId: 'monthly_income' }])
    expect(values.monthly_income).toBe('20000')
  })

  it('goes back to the check after "no changes"', () => {
    const { say } = answerAll()
    say('no')
    const back = say('no')
    expect(back.say).toBe(pack.ui.reviewConfirm.en)
    expect(back.readback).toBeUndefined()
  })

  it.each([
    ['en', 'cancel'],
    ['hi', 'रद्द करो'],
  ] as const)('cancel in %s puts every box back and presses nothing', (lang, word) => {
    const { session, ctx, say, values } = answerAll(lang, { name: 'Typed by hand' })
    say(lang === 'en' ? 'no' : 'नहीं')
    const out = say(word)
    expect(out.say).toBe(pack.ui.formCancelled[lang])
    expect(out.acts!.every((act) => act.restore)).toBe(true)
    expect(values).toEqual({ name: 'Typed by hand', business: '', monthly_income: '', existing_emi: '', loan_amount: '', purpose: '', tenure: '' })
    expect(session.prompt(ctx).say).toBe(pack.ui.restartHint[lang])
    expect(say(YES[lang]).acts).toBeUndefined()
    expect(session.waiting).toBe(false)
  })

  it('can cancel half way through the questions', () => {
    const { session, ctx, say, values } = start('loan')
    session.choose('do', ctx)
    say('my name is Sarthak Roy')
    say('cancel')
    expect(values.name).toBe('')
  })

  it.each(['yes', 'no'])('does not take "%s" as an answer to a question', (reply) => {
    const { session, ctx, say } = start('loan')
    session.choose('do', ctx)
    expect(say(reply)).toMatchObject({ highlight: 'name' })
    expect(say('yes').acts).toBeUndefined()
    expect(session.waiting).toBe(false)
  })

  it('keeps an answer to a question other than the one asked', () => {
    const { session, ctx, say } = start('loan')
    session.choose('do', ctx)
    expect(say('I earn 15000 a month').acts).toMatchObject([{ fieldId: 'monthly_income' }])
    expect(session.prompt(ctx).highlight).toBe('name')
  })

  it.each([
    ['en', "I don't know"], ['en', 'wait a minute'], ['en', 'one second please'], ['en', 'I did not understand'],
    ['en', 'can you repeat'], ['en', 'hello'], ['en', 'I have a question'], ['en', 'go back'],
    ['hi', 'मुझे नहीं पता'], ['hi', 'रुकिए'],
  ] as const)('does not write "%s" "%s" into a box', (lang, text) => {
    const { session, ctx, say } = start('loan', lang)
    session.choose('do', ctx)
    expect(say(text).acts).toBeUndefined()
  })

  it('still takes names and purposes that merely contain such a short word', () => {
    const { session, ctx, say } = start('loan')
    session.choose('do', ctx)
    expect(say('Hi Tech Shop').acts).toHaveLength(1)
  })

  it('does not treat "continue" as a name', () => {
    const { session, ctx, say } = start('loan')
    session.choose('do', ctx)
    expect(say('continue').highlight).toBe('loan_next')
  })

  it('forgets the check when the screen changes', () => {
    const { session, ctx } = answerAll()
    ctx.screen = pack.screens.find((s) => s.id === 'ekyc')!
    expect(session.answer(true, ctx).acts).toBeUndefined()
    session.enter(ctx)
    expect(session.cancel(ctx).acts).toEqual([])
  })

  it.each([
    ['ekyc', 'my otp is 123456'],
    ['mandate', 'approve it'],
    ['mandate', 'I allow auto debit'],
    ['kfs', 'sign it for me'],
    ['kfs', 'I understood the terms'],
  ])('never acts on the protected step: %s "%s"', (screen, text) => {
    const { session, ctx, say } = start(screen)
    session.choose('do', ctx)
    expect(say(text).acts).toBeUndefined()
    expect(say('yes').acts).toBeUndefined()
  })
})

describe('show me', () => {
  it('highlights and never acts', () => {
    const { session, ctx, say } = start('loan')
    session.choose('guide', ctx)
    const out = say('my name is Sarthak Roy')
    expect(out).toMatchObject({ highlight: 'name' })
    expect(session.waiting).toBe(false)
    expect(say('yes').acts).toBeUndefined()
  })

  it('is what an unclear choice gives', () => {
    const { session, say } = start('loan')
    say('my name is Sarthak Roy')
    expect(session.mode).toBe('guide')
    expect(session.waiting).toBe(false)
  })

  it('can be switched by voice, which also drops a pending change', () => {
    const { session, say } = start('loan')
    say('you do it')
    expect(session.mode).toBe('do')
    say('my name is Sarthak Roy')
    expect(say('show me').acts).toBeUndefined()
    expect(session.mode).toBe('guide')
  })
})

describe('key fact statement', () => {
  const values = { loan_amount: '20000', tenure: '12' }

  it('reads the terms, asks for the instalment and checks the answer', () => {
    const { session, ctx, say } = start('kfs', 'en', { ...values })
    const out = session.choose('guide', ctx)
    expect(out.say).toContain('one thousand eight hundred ninety-one rupees')
    expect(out.say).toContain('28.7%')
    expect(out.say).toContain(pack.ui.checkEmi.en)
    expect(say('1891').say).toContain(pack.ui.checkRight.en)
  })

  it('corrects a wrong instalment', () => {
    const { session, ctx, say } = start('kfs', 'en', { ...values })
    session.choose('guide', ctx)
    expect(say('two thousand').say).toContain('one thousand eight hundred ninety-one')
  })
})

describe('the offer after the loan details', () => {
  it.each(['hi', 'en'] as const)('is said on the next step in %s', (lang) => {
    const session = createSession(pack)
    const screen = pack.screens.find((s) => s.id === 'ekyc')!
    const ctx = { screen, lang, values: { loan_amount: '20000', tenure: '6' }, score: 777 }
    const out = session.choose('guide', ctx)
    // One part for each figure, in the order they are lit.
    expect(out.readback!.map((p) => p.fieldId)).toEqual(['offer-score', 'offer-rate', 'offer-amount', 'offer-months', 'offer-emi', 'offer-total', undefined])
    expect(out.readback![0].text).toContain('777')
    const said = [out.say, ...out.readback!.map((p) => p.text)].join(' ')
    expect(said).toContain(`${findOffer(pack, '20000', '6')!.kfs.interestRate}%`)
    expect(said).not.toContain('{')
    expect(session.enter({ ...ctx, values: {} }).say).not.toContain('%')
  })
})
