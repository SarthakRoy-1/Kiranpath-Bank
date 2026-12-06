// Spoken amounts to digits, and digits to Indian-style words, in Hindi and English.
import type { Lang } from '../journey.ts'
import { normalize } from './text.ts'

const list = (text: string) => text.split(' ')

// Index = value, 0 to 99. Hindi has a separate word for each.
const WORDS: Record<Lang, string[]> = {
  en: [
    ...list('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'),
    ...list('twenty thirty forty fifty sixty seventy eighty ninety').flatMap((ten) => [
      ten,
      ...list('one two three four five six seven eight nine').map((one) => `${ten}-${one}`),
    ]),
  ],
  hi: list(
    'शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस ' +
      'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस ' +
      'चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ ' +
      'साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी ' +
      'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे',
  ),
}

const SCALES: Record<Lang, [number, string][]> = {
  en: [[10_000_000, 'crore'], [100_000, 'lakh'], [1000, 'thousand'], [100, 'hundred']],
  hi: [[10_000_000, 'करोड़'], [100_000, 'लाख'], [1000, 'हज़ार'], [100, 'सौ']],
}

const VALUES = new Map<string, number>()
const MULTIPLIERS = new Map<string, number>()
for (const words of Object.values(WORDS))
  words.forEach((word, value) => VALUES.set(normalize(word).replaceAll(' ', ''), value))
for (const scales of Object.values(SCALES)) for (const [value, word] of scales) MULTIPLIERS.set(normalize(word), value)
// Common alternative spellings that speech recognition produces.
for (const [word, value] of [['पांच', 5], ['छः', 6], ['डेढ़', 1.5], ['ढाई', 2.5]] as const) VALUES.set(normalize(word), value)
for (const [word, value] of [['lac', 100_000], ['lakhs', 100_000]] as const) MULTIPLIERS.set(normalize(word), value)
const HALF = new Set(['साढ़े'].map(normalize))
// "Quarter more/less" words change the amount, so refuse to guess.
const UNSUPPORTED = new Set(['सवा', 'पौने', 'half', 'quarter', 'point'].map(normalize))

// A hundred is often said as one word (अठारहसौ), so the number is split off it.
const JOINED_HUNDRED = new RegExp(`^(.+?)(${['सौ'].map(normalize).join('|')})$`)
function splitHundred(token: string): string[] {
  const [, head, hundred] = (!VALUES.has(token) && token.match(JOINED_HUNDRED)) || []
  return head && VALUES.has(head) ? [head, hundred] : [token]
}

// Devanagari digits start at offset 0x66 in their 128-character block.
const digit = (c: string) => String((c.charCodeAt(0) & 0x7f) - 0x66)

export const asciiDigits = (text: string) => text.replace(/[०-९]/g, digit)

/** The single amount said in the text, or null when there is none, several, or it is unclear. */
export function parseAmount(text: string): number | null {
  const plain = asciiDigits(text)
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/(\d)\.(?=\d)/g, '$1point')
  const tokens: string[] = []
  const raw = normalize(plain).split(' ')
  for (let i = 0; i < raw.length; i++) {
    // "twenty five" and "twenty-five" are both one number.
    const joined = raw[i] + (raw[i + 1] ?? '')
    if (/ty$/.test(raw[i]) && VALUES.has(`${raw[i]}-${raw[i + 1]}`.replace('-', ''))) tokens.push(joined), i++
    else tokens.push(...raw[i].split(/(?<=\d)(?=\p{L})/u).flatMap(splitHundred))
  }

  const groups: number[] = []
  let total = 0
  let current = 0
  let active = false
  let half = false
  const close = () => {
    if (active) groups.push(total + current)
    total = current = 0
    active = false
  }
  let previous = ''
  for (const token of tokens) {
    if (UNSUPPORTED.has(token) || /\dpoint\d/.test(token)) return null
    const multiplier = MULTIPLIERS.get(token)
    const value = /^\d+$/.test(token) ? Number(token) : VALUES.get(token)
    if (HALF.has(token)) {
      half = true
    } else if (multiplier) {
      const base = current || 1
      if (multiplier === 100) current = base * 100
      else {
        total += base * multiplier
        current = 0
      }
      active = true
      previous = 'multiplier'
    } else if (value !== undefined) {
      // Two plain numbers in a row ("five six") is not one amount.
      if (previous === 'value' && !(current % 100 === 0 && current > 0)) close()
      current += value + (half ? 0.5 : 0)
      half = false
      active = true
      previous = 'value'
    } else if (!(token === 'and' && active)) {
      close()
      previous = ''
    }
  }
  close()
  return groups.length === 1 && Number.isInteger(groups[0]) ? groups[0] : null
}

/** 125000 -> "one lakh twenty-five thousand" in the chosen language. */
export function toWords(amount: number, lang: Lang): string {
  if (!Number.isInteger(amount) || amount < 0 || amount >= 1_000_000_000) throw new RangeError(`cannot read ${amount}`)
  if (amount < 100) return WORDS[lang][amount]
  const [scale, name] = SCALES[lang].find(([value]) => amount >= value)!
  const head = `${toWords(Math.floor(amount / scale), lang)} ${name}`
  return amount % scale ? `${head} ${toWords(amount % scale, lang)}` : head
}
