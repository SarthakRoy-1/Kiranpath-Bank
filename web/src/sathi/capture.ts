// Keyless value extraction: turns "my name is Sunita" into a suggested change. The guard still decides.
import { fieldError } from '../journey.ts'
import type { Field, Screen } from '../journey.ts'
import { parseAmount } from './numbers.ts'
import { normalize } from './text.ts'
import { isProtected } from './guard.ts'
import { score } from './match.ts'

export interface Change {
  fieldId: string
  action: 'fill' | 'select'
  value: string
}

const TRAILING = /[\s.,!?।]+(है|हैं|हूँ|हूं)?[\s.,!?।]*$/u
// Words around a purpose that are not part of it: "for a shop repair", "दुकान के लिए".
const AROUND = /^for\s+|\s+(के लिए( चाहिए)?)$/giu

/** The words after a lead-in such as "my name is", or null when there is no lead-in. */
function afterLead(field: Field, text: string): string | null {
  const said = text.normalize('NFC')
  const lower = said.toLowerCase()
  const leads = Object.values(field.capture ?? {}).flat().sort((a, b) => b.length - a.length)
  for (const lead of leads) {
    const at = ` ${lower}`.indexOf(` ${lead.normalize('NFC').toLowerCase()} `)
    if (at >= 0) return said.slice(at + lead.normalize('NFC').length)
  }
  return null
}

export const spokenAfterLead = (field: Field, text: string) => afterLead(field, text) !== null

/** The value one field takes from words that belong to it. */
export const readField = (field: Field, text: string, whole = false) => read(field, text, whole)

const CURRENCY = new Set('rupees rupee rs रुपये रुपए रुपया'.split(' ').map(normalize))

const NOT_NAME = /\b(wrong|incorrect|change|correct|spelling|mistake)\b|गलत|ग़लत|गलती|बदल|स्पेलिंग/iu

const tidy = (value: string) => value.replace(TRAILING, '').trim()

/** "I have a loan with an EMI" is about borrowing, not somebody's name or business. */
const BORROWING = /\b(loans?|emis?)\b|लोन|किस्त|ईएमआई/iu

/** True when the whole reply means 0 for this field. */
export const saysZero = (field: Field, text: string) =>
  Object.values(field.zero ?? {}).flat().map(normalize).includes(normalize(text))

/** True when the words mean 0 for this field wherever they are said. */
export const saysNone = (field: Field, text: string) => Boolean(field.none && score(normalize(text), field.none))

/** The value this field would take from the words, or null. */
function read(field: Field, text: string, expected: boolean): string | null {
  if (field.type === 'text') {
    const rest = afterLead(field, text)
    let value = tidy(rest ?? (expected ? text : ''))
    if (field.id === 'purpose') value = value.replace(AROUND, '')
    // "My name is wrong" asks for a change; it is not a name.
    if (field.id === 'name' && NOT_NAME.test(value)) return null
    // Nobody's name has a number in it, and no text box takes an amount on its own.
    if (field.id === 'name' && (/\p{N}/u.test(value) || parseAmount(value) !== null)) return null
    if (value && value.split(/\s+/).every((word) => parseAmount(word) !== null || CURRENCY.has(normalize(word)))) return null
    // "For 12 months" after a lead-in is a period, not a name or a purpose.
    if (rest !== null && /^\d/.test(value)) return null
    if (rest !== null && field.id !== 'purpose' && BORROWING.test(value)) return null
    return value && fieldError(field, value) === null ? value : null
  }
  if (field.type === 'select') {
    const said = normalize(text)
    const named = field.options!.filter((o) => o.phrases && score(said, o.phrases))
    if (named.length === 1) return named[0].value
    const amount = String(parseAmount(text))
    return field.options!.some((o) => o.value === amount) ? amount : null
  }
  if (field.type === 'number') {
    if (saysNone(field, text) || (expected && saysZero(field, text))) return '0'
    const amount = parseAmount(text)
    return amount !== null && fieldError(field, String(amount)) === null ? String(amount) : null
  }
  return null
}

export function capture(screen: Screen, text: string, expected?: string): Change | null {
  const said = normalize(text)
  // "Continue" is a button, not somebody's name.
  if (screen.fields.some((f) => (f.type === 'button' || f.type === 'upload') && score(said, f.phrases) === said.length)) return null
  const found = screen.fields
    .filter((field) => !isProtected(field))
    // A field that accepts any small number takes one only when it was asked for or the words name it.
    .filter((field) => !field.zero || field.id === expected || score(said, field.phrases) > 0 || saysNone(field, text))
    .map((field) => ({
      field,
      value: read(field, text, field.id === expected),
      led: field.type === 'text' && afterLead(field, text) !== null,
      points: score(said, field.phrases),
    }))
    .filter((m): m is typeof m & { value: string } => m.value !== null)

  // Order of trust: an explicit lead-in, a field the words name, the field just asked about, then the only possible one.
  const byName = found.filter((m) => m.points).sort((a, b) => b.points - a.points)
  const match = found.find((m) => m.led) ?? byName[0] ?? found.find((m) => m.field.id === expected) ?? (found.length === 1 ? found[0] : undefined)
  if (!match) return null
  return { fieldId: match.field.id, action: match.field.type === 'select' ? 'select' : 'fill', value: match.value }
}
