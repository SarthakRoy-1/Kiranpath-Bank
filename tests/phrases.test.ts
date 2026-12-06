import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Pack } from '../web/src/journey.ts'
import { parseReply } from '../web/src/sathi/confirm.ts'
import { score } from '../web/src/sathi/match.ts'
import { normalize } from '../web/src/sathi/text.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))

describe('ways of answering Sathi', () => {
  it.each(['yes it is correct', 'yes everything is right', 'yes you can', 'yes continue', 'yes press it', 'all correct', 'that is correct', 'सब सही है', 'हाँ सब ठीक है', 'हाँ आगे बढ़िए', 'हाँ दबा दीजिए'])('yes: %s', (text) => {
    expect(parseReply(text)).toBe('yes')
  })

  it.each(['not correct', 'that is incorrect', 'it isn t correct', 'there is a mistake', 'सब सही नहीं है', 'गलती है'])('no: %s', (text) => {
    expect(parseReply(text)).toBe('no')
  })

  it.each(['hmm', 'अच्छा', 'जी', 'sir', 'is it correct', 'is it ok', 'ok?', 'सब', 'correct the name', 'ok one minute'])('still not a yes: %s', (text) => {
    expect(parseReply(text)).not.toBe('yes')
  })

  it.each(['ok', 'okay sir', 'sure', 'alright', 'done', 'confirm', 'proceed', 'continue', 'go ahead', 'please do', 'ठीक है', 'ओके', 'बिल्कुल', 'चलिए', 'आगे बढ़िए'])('agreeing counts as yes: %s', (text) => {
    expect(parseReply(text)).toBe('yes')
  })

  // Whatever asks for something else must never press a button or confirm the form.
  it.each(['change', 'cancel', 'undo', 'unsure', 'pause', 'step', 'fees', 'help', 'guideMode'] as const)('no %s phrase is heard as yes', (command) => {
    for (const phrase of Object.values(pack.commands[command]).flat()) expect([phrase, parseReply(phrase) === 'yes']).toEqual([phrase, false])
  })

  const COMMANDS = ['doMode', 'guideMode'] as const
  it.each(COMMANDS)('every %s phrase picks that mode and not the other', (mode) => {
    const other = COMMANDS.find((c) => c !== mode)!
    for (const phrase of Object.values(pack.commands[mode]).flat()) {
      const said = normalize(phrase)
      expect([phrase, score(said, pack.commands[mode]) > score(said, pack.commands[other])]).toEqual([phrase, true])
    }
  })

  it.each(['shoe show room', 'tour guide work', 'auto filling station', 'mobile repair shop', 'tea stall at the bus stop', 'सिलाई का काम', 'कपड़े की दुकान'])('an ordinary answer is no command: %s', (text) => {
    for (const command of ['doMode', 'guideMode', 'cancel', 'undo'] as const) expect([command, score(normalize(text), pack.commands[command])]).toEqual([command, 0])
  })

  it('no yes reply is mistaken for a command that would cancel or change', () => {
    for (const text of ['yes', 'yes please', 'all correct', 'हाँ', 'सब सही है'])
      for (const command of ['cancel', 'change', 'undo'] as const) expect([text, score(normalize(text), pack.commands[command])]).toEqual([text, 0])
  })
})
