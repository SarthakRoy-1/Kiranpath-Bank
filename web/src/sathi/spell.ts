// Joins a word that is spelled out ("S, U, double N, Y" or "सु नी ता").
// shortcut: Hindi is joined syllable by syllable; matra names ("छोटी इ की मात्रा") are not understood.
import { normalize } from './text.ts'

// How a recogniser may write the name of an English letter.
const LETTERS: Record<string, string> = {
  ay: 'a', bee: 'b', see: 'c', sea: 'c', dee: 'd', ee: 'e', ef: 'f', gee: 'g', aitch: 'h', jay: 'j', kay: 'k', el: 'l', em: 'm', en: 'n',
  oh: 'o', pee: 'p', queue: 'q', are: 'r', ess: 's', tee: 't', tea: 't', you: 'u', vee: 'v', ex: 'x', why: 'y', zee: 'z', zed: 'z',
}
const SKIP = new Set('um uh capital small letter and then अम्म फिर और'.split(' ').map(normalize))
const TWICE = new Set(['double', 'डबल'].map(normalize))
const SPACE = new Set(['space', 'स्पेस'].map(normalize))

/** The word spelled, or null when the words are not a spelling. One whole word, as typed, is taken as it is. */
export function spelled(text: string): string | null {
  const said = text.normalize('NFC').split(/[\s,.\-–_।]+/u).filter((part) => part && !SKIP.has(normalize(part)))
  if (said.length === 1) return /^\p{L}[\p{L}\p{M}]+$/u.test(said[0]) ? capital(said[0].toLowerCase()) : null
  let out = ''
  let times = 1
  for (let i = 0; i < said.length; i++) {
    const part = normalize(said[i])
    if (TWICE.has(part)) times = 2
    else if (SPACE.has(part)) out += ' '
    // "S for sugar" names the letter by a word, which is dropped.
    else if (part === 'for' && out) i++
    else {
      const latin = /^[a-z]$/.test(part) ? part : LETTERS[part]
      // A Hindi piece is one syllable: a letter or two with their marks.
      const hindi = /^[ऀ-ॿ]+$/.test(said[i]) && said[i].replace(/\p{M}/gu, '').length <= 2
      if (!latin && !hindi) return null
      out += (latin ?? said[i]).repeat(times)
      times = 1
    }
  }
  out = out.trim()
  return out.length > 1 ? out.split(/\s+/).map(capital).join(' ') : null
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
