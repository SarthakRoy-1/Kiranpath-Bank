// Replies people give besides the answer itself: wait, say it again, explain, change this, don't cancel.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Lang, Pack } from '../web/src/journey.ts'
import { createSession } from '../web/src/sathi/session.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const FILLED = { name: 'Sunita', business: 'tailoring work', monthly_income: '20000', existing_emi: '0', loan_amount: '20000', purpose: 'a sewing machine', tenure: '12' }
const ui = (key: string, lang: Lang) => pack.ui[key][lang]

function start(screenId: string, lang: Lang, values: Record<string, string> = {}) {
  const session = createSession(pack)
  const ctx = { screen: pack.screens.find((s) => s.id === screenId)!, lang, values }
  const say = (text: string) => {
    const out = session.hear(text, ctx)
    for (const act of out.acts ?? []) if (act.value !== undefined) ctx.values[act.fieldId] = act.value
    return out
  }
  return { session, ctx, say }
}

/** The loan form filled and waiting at "Is everything correct?", or further on. */
function at(stage: 'review' | 'change' | 'which', lang: Lang) {
  const kit = start('loan', lang)
  kit.session.choose('do', kit.ctx)
  const spoken = lang === 'en'
    ? ['my name is Sunita', 'tailoring work', '20000', '0', '20000', 'a sewing machine', '12 months']
    : ['मेरा नाम सुनीता है', 'सिलाई का काम', '20000', '0', '20000', 'सिलाई मशीन', '12 महीने']
  for (const text of spoken) {
    kit.say(text)
    kit.session.prompt(kit.ctx)
  }
  if (stage !== 'review') kit.say(lang === 'en' ? 'no' : 'नहीं')
  if (stage === 'which') kit.say(lang === 'en' ? 'change' : 'बदलना है')
  return kit
}

describe('at the final check', () => {
  it.each([
    ['en', "Don't cancel it yet."], ['en', 'Please do not cancel.'], ['hi', 'अभी रद्द मत करना।'], ['hi', 'फ़ॉर्म कैंसल मत करो'],
    ['en', 'I need some time.'], ['en', 'Wait for a moment.'], ['en', 'I need some time to decide.'], ['hi', 'मुझे थोड़ा समय चाहिए।'], ['hi', 'मैं सोचकर बताता हूँ।'],
    ['en', "I don't know what to do."], ['en', 'Can I continue later?'], ['hi', 'क्या बाद में फिर से कर सकता हूँ?'],
  ] as const)('%s "%s" changes nothing and waits', (lang, text) => {
    const { say, ctx, session } = at('change', lang)
    const kept = { ...ctx.values }
    const out = say(text)
    expect(out.acts).toBeUndefined()
    expect(ctx.values).toEqual(kept)
    expect(out.say).toBe(`${ui('takeTime', lang)} ${ui('changeOrCancel', lang)}`)
    expect(session.asking).toBe('change')
  })

  it.each([
    ['en', 'I want to change something.'], ['en', 'I want to change my details.'], ['en', 'I gave the wrong information.'], ['en', 'Yes, I need to correct one answer.'], ['en', 'I entered something incorrectly.'], ['hi', 'दो चीजें बदलनी हैं।'], ['en', 'Tell me what I can change.'],
    ['hi', 'मैंने गलत जानकारी दे दी।'], ['hi', 'मुझसे गलती हो गई।'], ['hi', 'क्या-क्या बदल सकता हूँ?'],
  ] as const)('%s "%s" asks which one', (lang, text) => {
    expect(at('change', lang).say(text).say.startsWith(ui('whichChange', lang))).toBe(true)
  })

  it.each([
    ['en', 'The repayment period.', 'tenure'], ['en', 'I want to change the number of months.', 'tenure'], ['hi', 'महीनों की संख्या बदलनी है।', 'tenure'],
    ['hi', 'पैसे किस काम में लगेंगे, वो बदलना है।', 'purpose'], ['hi', 'मेरी महीने की कमाई गलत है।', 'monthly_income'],
    ['en', 'Change my existing loan details.', 'existing_emi'], ['hi', 'पुराने लोन की जानकारी बदलनी है।', 'existing_emi'],
    ['en', 'I want a different loan amount.', 'loan_amount'],
  ] as const)('%s "%s" asks for %s', (lang, text, field) => {
    expect(at('which', lang).say(text).highlight).toBe(field)
  })

  it.each([
    ['en', "I don't want this loan anymore."], ['en', 'Stop the application.'], ['hi', 'अब मुझे लोन नहीं चाहिए।'], ['hi', 'मुझे आगे नहीं बढ़ना।'],
  ] as const)('%s "%s" cancels', (lang, text) => {
    expect(at('change', lang).say(text).say).toBe(ui('formCancelled', lang))
  })

  it.each([
    ['en', 'Read it again.'], ['en', 'Can you repeat everything?'], ['en', 'Please explain it again.'], ['hi', 'फिर से पढ़कर सुनाओ।'], ['hi', 'सब एक बार फिर बता दो।'],
  ] as const)('%s "%s" reads the answers again', (lang, text) => {
    expect(at('review', lang).say(text).readback).toHaveLength(Object.keys(FILLED).length + 1)
  })

  it.each([
    ['en', "That's right."], ['en', 'Everything looks good.'], ['en', 'All the details are correct.'], ['en', "Yes, that's what I said."],
    ['hi', 'सारी जानकारी सही है।'], ['hi', 'हाँ, मैंने यही बताया था।'],
  ] as const)('%s "%s" confirms', (lang, text) => {
    expect(at('review', lang).say(text).say).toBe(ui('confirmed', lang))
  })

  it.each([['en', 'I think it is correct.'], ['hi', 'शायद सही है।'], ['hi', 'बाकी सब सही है।']] as const)('%s "%s" is still not a yes', (lang, text) => {
    expect(at('review', lang).say(text).say).not.toBe(ui('confirmed', lang))
  })
})

describe('asked to press a button', () => {
  const button = (lang: Lang) => {
    const kit = start('welcome', lang)
    kit.session.choose('do', kit.ctx)
    return kit
  }
  it.each([
    ['en', "That's fine."], ['en', 'Go ahead and press it.'], ['en', "Okay, I'm ready."], ['hi', 'आगे बढ़ सकते हो।'], ['hi', 'ठीक है, मैं तैयार हूँ।'],
  ] as const)('%s "%s" presses it', (lang, text) => {
    expect(button(lang).say(text).acts).toMatchObject([{ action: 'next' }])
  })
  it.each([
    ['en', 'What happens if I press it?'], ['en', "I don't understand this button."], ['en', 'Explain it first.'], ['hi', 'इसे दबाने से क्या होगा?'], ['hi', 'पहले समझा दो।'],
    ['en', 'Can I change my details later?'], ['hi', 'इसे दबाना सुरक्षित है ना?'],
  ] as const)('%s "%s" is explained and nothing is pressed', (lang, text) => {
    const { say, session } = button(lang)
    const out = say(text)
    expect(out.acts).toBeUndefined()
    expect(out.say).toContain(ui('confirmPress', lang).split('{')[0])
    expect(session.asking).toBe('yesno')
  })
  it.each([['en', "I'm not ready."], ['en', "Don't press it."], ['hi', 'मैं तैयार नहीं हूँ।'], ['hi', 'कोई दिक्कत नहीं।']] as const)('%s "%s" presses nothing', (lang, text) => {
    expect(button(lang).say(text).acts).toBeUndefined()
  })
})

describe('the instalment question', () => {
  it.each([['en', 'Please tell me again.'], ['hi', 'फिर से बता दो।'], ['hi', 'पहले सोचने दो।'], ['en', 'Let me think first.']] as const)('%s "%s" is not a wrong answer', (lang, text) => {
    const { session, ctx, say } = start('kfs', lang, { ...FILLED })
    session.choose('do', ctx)
    const out = say(text)
    // The terms are read again and the question stays open; a verdict would come first instead.
    expect(out.say).toBe(`${session.readTerms(ctx)} ${ui('checkEmi', lang)}`)
  })
})

describe('choosing who fills the form', () => {
  it.each([
    ['hi', 'आप मेरे लिए भर दीजिए।'], ['hi', 'मुझे फॉर्म भरना नहीं आता।'], ['hi', 'आप भरना, लेकिन मुझे बताते रहना।'], ['hi', 'आप सवाल पूछो, मैं जवाब देता हूँ।'],
    ['en', "You can fill it. I'll tell you the answers."], ['en', "I'll answer your questions. You fill in the details."], ['en', "You handle the form, but tell me what you're entering."],
  ] as const)('%s "%s" is do it for me', (lang, text) => {
    const { session, ctx, say } = start('welcome', lang)
    session.enter(ctx)
    say(text)
    expect(session.mode).toBe('do')
  })
})

describe('asking for help on a step', () => {
  it.each([
    ['aadhaar_upload', 'en', 'Where should I click?'], ['aadhaar_upload', 'en', 'Please explain it again.'], ['ekyc', 'hi', 'इसे कहाँ डालना है?'],
  ] as const)('%s %s "%s" is explained', (screen, lang, text) => {
    const { session, ctx, say } = start(screen, lang, { ...FILLED })
    session.choose('do', ctx)
    const out = say(text)
    expect(out.failed).toBeFalsy()
    expect(out.say).not.toContain(ui('repeat', lang))
    expect(out.acts).toBeUndefined()
  })
})
