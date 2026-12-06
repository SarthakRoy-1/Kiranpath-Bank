// Several details from one statement, such as "my name is Sunita and I need 20000 rupees". The guard still decides.
import type { Field, Screen } from '../journey.ts'
import { capture, readField, saysNone, spokenAfterLead } from './capture.ts'
import type { Change } from './capture.ts'
import { isProtected } from './guard.ts'
import { score } from './match.ts'
import { parseAmount } from './numbers.ts'
import { normalize } from './text.ts'

// A new detail usually begins with one of these, so a statement is cut there and at punctuation.
const STARTERS = new Set(['i', 'my', 'repay', 'मुझे', 'मैं', 'मेरा', 'मेरी'].map(normalize))
const JOINERS = new Set(['and', 'और'].map(normalize))

const hasAmount = (words: string[]) => parseAmount(words.join(' ')) !== null

function clauses(text: string): string[] {
  const words = text.trim().split(/\s+/)
  const parts: string[][] = [[]]
  words.forEach((word, i) => {
    const plain = normalize(word)
    // "tea and snacks" stays whole: a joiner only cuts when a new detail follows it.
    if (JOINERS.has(plain) && STARTERS.has(normalize(words[i + 1] ?? ''))) return void parts.push([])
    // It also cuts between two amounts ("earn 20000 and pay 3000"), but not inside "two hundred and fifty".
    if (JOINERS.has(plain) && hasAmount(parts[parts.length - 1]) && hasAmount(words.slice(i + 1))
      && !(plain === 'and' && hasAmount([words[i + 1] ?? '']))) return void parts.push([])
    if (STARTERS.has(plain)) parts.push([])
    parts[parts.length - 1].push(word)
    if (/[,;.!?।]$/u.test(word)) parts.push([])
  })
  return parts.filter((p) => p.length).map((p) => p.join(' '))
}

// Where a purpose sits next to an amount, either side of it. `at` and `rest` are the two capture groups.
const PURPOSE = [
  { pattern: /^(.*?)\s+for\s+(.+)$/iu, at: 2, rest: 1 },
  { pattern: /^(.*?(?:रुपये|रुपए|रुपया))\s+(.+?)\s+के लिए.*$/u, at: 2, rest: 1 },
  { pattern: /^(?:(?:मुझे|मैं)\s+)?(.+?)\s+के लिए\s+(.+)$/u, at: 1, rest: 2 },
]

/** What one part of a statement clearly says. Anything doubtful is left out, to be asked. */
function readClause(fields: Field[], clause: string): Change[] {
  const said = normalize(clause)
  const change = (field: Field, value: string): Change => ({ fieldId: field.id, action: field.type === 'select' ? 'select' : 'fill', value })
  const purpose = fields.find((f) => f.id === 'purpose')
  for (const { pattern, at, rest } of purpose ? PURPOSE : []) {
    const found = pattern.exec(clause)
    // Only a split with an amount on one side and plain words on the other is trusted.
    if (!found || parseAmount(found[rest]) === null || parseAmount(found[at]) !== null) continue
    // "3000 for my EMI" is about a current EMI, not a purpose.
    if (fields.some((f) => f.zero && score(normalize(found[at]), f.phrases))) continue
    const value = readField(purpose!, found[at], true)
    if (value) return [...readClause(fields.filter((f) => f !== purpose), found[rest]), change(purpose!, value)]
  }
  const texts = fields.flatMap((field) => {
    const value = field.type === 'text' && spokenAfterLead(field, clause) ? readField(field, clause) : null
    return value ? [change(field, value)] : []
  })
  // Words used as somebody's name or business are not also read as another detail.
  if (texts.length) return texts

  const found = fields.filter((f) => f.type === 'select').flatMap((field) => {
    const named = field.options!.filter((o) => o.phrases && score(said, o.phrases))
    return named.length === 1 ? [change(field, named[0].value)] : []
  })
  found.push(...fields.filter((f) => saysNone(f, clause)).map((f) => change(f, '0')))
  const amount = parseAmount(clause)
  if (amount === null) return found
  // One number fits one field: the only possible one, or the one these words name best.
  const [first, second] = fields
    .filter((f) => !found.some((c) => c.fieldId === f.id)
      && (f.type === 'number' ? readField(f, String(amount)) !== null : f.options?.some((o) => o.value === String(amount))))
    .map((field) => ({ field, points: score(said, field.phrases) }))
    .filter((m) => !m.field.zero || m.points)
    .sort((a, b) => b.points - a.points)
  if (first && (!second || first.points > second.points)) found.push(change(first.field, String(amount)))
  return found
}

/** Every detail in what was said. A short answer is handled exactly as `capture` does. */
export function captureAll(screen: Screen, text: string, expected?: string): Change[] {
  const fields = screen.fields.filter((f) => !isProtected(f))
  const parts = clauses(text)
  const found = parts.flatMap((part) => readClause(fields, part))
  // Two different values for one field is doubt, so neither is kept.
  const sure = found.filter((c, i) => found.findIndex((o) => o.fieldId === c.fieldId) === i
    && found.every((o) => o.fieldId !== c.fieldId || o.value === c.value))
  // "I have no EMI" is settled here, so those words are not also taken as the answer being asked.
  const none = sure.length === 1 && fields.some((f) => f.id === sure[0].fieldId && saysNone(f, text))
  if (sure.length > 1 || (sure.length === 1 && (parts.length > 1 || none))) return sure
  const one = capture(screen, text, expected)
  return one ? [one] : []
}
