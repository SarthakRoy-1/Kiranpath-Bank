import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Lang, Pack } from '../web/src/journey.ts'
import { createSession } from '../web/src/sathi/session.ts'
import { spelled } from '../web/src/sathi/spell.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))

describe('spelled', () => {
  it.each([
    ['S U N I T A', 'Sunita'], ['s-u-n-i-t-a', 'Sunita'], ['S, U, double N, Y', 'Sunny'], ['are a m', 'Ram'],
    ['R for Ram A M', 'Ram'], ['R A M space L A L', 'Ram Lal'], ['Suneeta', 'Suneeta'], ['सु नी ता', 'सुनीता'], ['सुनीता', 'सुनीता'],
  ])('reads %s', (said, word) => expect(spelled(said)).toBe(word))
  it.each(['I do not know how', 'my name is Sunita', 's', ''])('refuses %s', (said) => expect(spelled(said)).toBeNull())
})

function start(lang: Lang) {
  const session = createSession(pack)
  const ctx = { screen: pack.screens.find((s) => s.id === 'loan')!, lang, values: {} as Record<string, string> }
  const say = (text: string) => {
    const out = session.hear(text, ctx)
    for (const act of out.acts ?? []) if (act.value !== undefined) ctx.values[act.fieldId] = act.value
    return out
  }
  session.choose('do', ctx)
  return { session, ctx, say }
}

describe('spelling a wrong name', () => {
  it.each([
    ['en', 'my name is Sunita', 'the spelling is wrong', 'S U N E E T A', 'Suneeta'],
    ['hi', 'मेरा नाम सुनीता है', 'स्पेलिंग गलत है', 'सु नी था', 'सुनीथा'],
  ] as const)('asks and fills it in %s', (lang, first, wrong, letters, name) => {
    const { session, say, ctx } = start(lang)
    say(first)
    // The next question is already open, as on the page.
    session.prompt(ctx)
    expect(say(wrong).say).toBe(pack.ui.spellAsk[lang].replace('{field}', ctx.screen.fields[0].label[lang]))
    expect(say(letters).acts).toMatchObject([{ fieldId: 'name', value: name }])
  })

  it('asks again for what is not a spelling, and "no" keeps the old name', () => {
    const { say, ctx } = start('en')
    say('my name is Sunita')
    say('spelling mistake')
    expect(say('I do not know how').acts).toBeUndefined()
    say('please cancel')
    expect(ctx.values.name).toBeDefined()
  })

  it.each([['en', 'My name is wrong.'], ['hi', 'मेरा नाम गलत है।'], ['hi', 'नाम बदलना है।']] as const)('never writes "%s %s" as the name', (lang, said) => {
    const { say, ctx } = start(lang)
    say(lang === 'en' ? 'my name is Sunita' : 'मेरा नाम सुनीता है')
    const kept = ctx.values.name
    say(said)
    expect(ctx.values.name).toBe(kept)
  })
})
