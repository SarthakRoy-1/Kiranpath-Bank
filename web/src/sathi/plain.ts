// Turns the way people really talk ("umm… my my name is, sir, Sunita") into the words that matter, by fixed rules.
// shortcut: common hesitations only; free speech needs a language model (planned, not built).
import { parseAmount } from './numbers.ts'
import { normalize } from './text.ts'

const words = (text: string) => new Set(text.split(' ').map(normalize))

// Sounds and politeness that never change an answer.
const FILLERS = words(
  'um umm ummm uhm uh uhh er err hmm hmmm hmmmm mmm ah ahh actually basically like well so sir madam ji haan maybe around about roughly approximately see okay just matlab yaani '
  + 'अरे वो वह मतलब जी हाँ हां लगभग करीब आसपास अच्छा देखिए सर मैडम भैया दीदी हमको यानी एक्चुअली वैसे अम्म उम्म हम्म आं '
)
const FILLER_PHRASES = /\b(you see|you know|i mean to say|i think)\b|वो क्या है कि|क्या है कि/giu

// "ten… no no, twelve": what follows one of these replaces the number said just before it.
const CORRECTIONS = /[\s,]+(?:no no|no sorry|sorry no|no wait|wait no|actually no|or rather|i mean|sorry|नहीं नहीं|नहीं सॉरी|माफ़ कीजिए|माफ़ करना|ना ना)[\s,]+/iu

function correct(text: string): string {
  const found = CORRECTIONS.exec(text)
  if (!found) return text
  const before = text.slice(0, found.index).trim().split(/\s+/)
  const after = text.slice(found.index + found[0].length)
  const amounts = [after, before.join(' ')].map((part) => parseAmount(part) !== null)
  if (amounts[0] !== amounts[1]) return text
  if (amounts[0]) while (before.length && parseAmount(before[before.length - 1]) !== null) before.pop()
  else {
    // "Sunita, no no, Anita": a short correction replaces as many words as it has.
    const count = after.trim().split(/\s+/).length
    if (count > 3 || count > before.length) return text
    before.splice(-count)
  }
  return correct(`${before.join(' ')} ${after}`.trim())
}

/** Drops fillers and a word stuttered twice in a row. */
function smooth(text: string): string {
  const kept = text.replace(FILLER_PHRASES, ' ')
    // "ta-tailoring", "s-s-sewing": a stammered first sound is dropped.
    .replace(/(?<![\p{L}\p{M}])([\p{L}\p{M}]{1,3})[-–…]+\s*(?=\1)/giu, '')
    .split(/\s+/)
    // A "ना" in the middle is a verbal tic; at the end, or alone, it can mean "no".
    .filter((word, i, all) => !FILLERS.has(normalize(word)) && !(normalize(word) === 'ना' && i < all.length - 1))
  return unrepeat(kept).join(' ')
}

/** Drops a word, or a run of up to four words, said again straight away ("I want to, I want to"). */
function unrepeat(said: string[]): string[] {
  const out = [...said]
  for (let size = 4; size > 0; size--) {
    for (let i = 0; i + 2 * size <= out.length; ) {
      const same = out.slice(i, i + size).every((word, k) => normalize(word) === normalize(out[i + size + k]))
      if (same) out.splice(i, size)
      else i++
    }
  }
  return out
}

// Where the answer sits inside a longer sentence, for the box being asked about. The first group is kept.
const CORE: Record<string, RegExp[]> = {
  name: [
    /(?:my name is|my name's|name is|people call me|they call me|call me|myself|my self|this is|it is|it's|i am|i'm)\s+(.+?)(?=\s+(?:from|and|but|i|here|speaking)\b|[,.]|$)/iu,
    /^(.+?)\s+(?:is my name|here|speaking)[.!]?$/iu,
    /^(?:नाम\s+)?(.+?)\s+(?:मेरा नाम है|नाम है मेरा)[।.]?$/u,
    /(?:मेरा नाम|मैं)\s+(.+?)(?=\s+(?:है|हूँ|हूं|से|और)(?:\s|$)|[,।]|$)/u,
  ],
  business: [
    /(?:i do|i run|i have|i own|i am doing|i work in|doing|running)\s+(?:a\s+|an\s+|my\s+)?(?:own\s+)?(?:small\s+)?(.+?(?:work|shop|business|stall|store|centre|center|parlour|dairy))\b/iu,
    /(?:i am|i'm|i work as)\s+(?:a|an)\s+(.+?)(?=\s+(?:and|but|from|by)\b|[,.]|$)/iu,
    /(?:it is|it's|this is)\s+(?:a|an|my)\s+(.+?(?:work|shop|business|stall|store))\b/iu,
    /(?:i\s+)?(sell\s+.+?)(?=\s+(?:and|but|from|in|at|near)\b|[,.]|$)/iu,
    /(?:मैं\s+)?(?:घर पर(?: ही)?\s+)?(\S+(?:\s+(?:का|की)\s+(?:काम|दुकान)))/u,
  ],
  purpose: [
    /(?:want to|need to|have to|going to|like to|planning to|thinking to|to|for)\s+((?:buy|buying|purchase|purchasing|repair|repairing|open|opening|expand|expanding|start|starting|get|getting|pay|paying|build|building)\b.+?)(?:\s+(?:that is it|that s it|only|please))?[.!]?$/iu,
    /(?:i need|i want|it is|it's|this is)\s+(?:money\s+|the loan\s+|a loan\s+)?for\s+(.+?)[.!]?$/iu,
    /(?:तो|इसलिए)\s+(.+?)\s+(?:लेनी|लेना|खरीदनी|खरीदना)(?:\s+है)?[।.]?$/u,
  ],
}

/** The words to read an answer from, empty when it was only fillers. `asked` is the box Sathi just asked about. */
export function plain(text: string, asked?: string): string {
  const clean = smooth(correct(text))
  // A sentence that also gives numbers may fill several boxes, so it is left whole.
  if (!asked || parseAmount(clean) !== null) return clean
  for (const pattern of CORE[asked] ?? []) {
    const core = pattern.exec(clean)?.[1]?.trim()
    if (core) return core
  }
  return clean
}
