// Browser speech (keyless mode). TypeScript has no types for recognition, so only what is used is declared.
import type { Lang } from '../journey.ts'
import { HEARD } from '../idle.ts'

export const LOCALES: Record<Lang, string> = { hi: 'hi-IN', en: 'en-IN' }

interface Recognition {
  lang: string
  interimResults: boolean
  onaudiostart: (() => void) | null
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}
type RecognitionClass = new () => Recognition

const recognitionClass = (): RecognitionClass | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export const canListen = () => Boolean(recognitionClass())

/**
 * Joins recognition results. Android Chrome often sends the whole sentence again, a little longer each time,
 * so a piece that continues what is already there replaces it.
 */
export function joinResults(pieces: string[]): string {
  return pieces.reduce((all, piece) => {
    const next = piece.trim()
    if (next.toLowerCase().startsWith(all.toLowerCase())) return next
    if (all.toLowerCase().startsWith(next.toLowerCase())) return all
    return `${all} ${next}`
  }, '')
}

/**
 * Listens for one utterance. Exactly one of `onText` or `onEnd` runs; `onReady` runs once the mic is really open.
 * Returns a cancel function.
 */
export function listen(lang: Lang, onText: (text: string) => void, onEnd: (error?: string) => void, onReady = () => {}): () => void {
  const recognition = new (recognitionClass()!)()
  let error: string | undefined
  let cancelled = false
  let partial = ''
  let delivered = false
  const deliver = (text: string) => {
    delivered = true
    onText(text)
  }
  recognition.lang = LOCALES[lang]
  // Short replies such as "yes" often end without a final result, so the partial one is kept.
  recognition.interimResults = true
  recognition.onaudiostart = () => {
    if (!cancelled) onReady()
  }
  recognition.onresult = (event) => {
    if (cancelled || delivered) return
    // Hearing the user counts as activity for the idle timer.
    globalThis.document?.dispatchEvent(new Event(HEARD))
    const results = Array.from(event.results)
    partial = joinResults(results.map((r) => r[0].transcript))
    if (results.every((r) => r.isFinal)) deliver(partial)
  }
  recognition.onerror = (event) => (error = event.error)
  recognition.onend = () => {
    if (cancelled || delivered) return
    if (partial && (!error || error === 'no-speech')) deliver(partial)
    else onEnd(error)
  }
  try {
    recognition.start()
  } catch {
    queueMicrotask(() => onEnd('start-failed'))
  }
  return () => {
    cancelled = true
    recognition.abort()
  }
}

// Asking for the list early makes the browser load it before the first thing is spoken.
globalThis.speechSynthesis?.getVoices()

type Found = { matches: SpeechSynthesisVoice[]; any: boolean }

/** Languages this device showed no voice for after a wait; they are not waited for again. */
const gaveUp = new Set<Lang>()

/**
 * The voices for a language. Browsers add voices late, online ones last, and speaking early uses the wrong accent,
 * so this waits a moment until a matching one appears.
 */
function voicesFor(synth: SpeechSynthesis, lang: Lang): Found | Promise<Found> {
  const look = () => {
    const all = synth.getVoices()
    return { matches: all.filter((v) => v.lang.toLowerCase().startsWith(lang)), any: all.length > 0 }
  }
  if (look().matches.length || gaveUp.has(lang)) return look()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      synth.removeEventListener('voiceschanged', changed)
      const found = look()
      if (!found.matches.length) gaveUp.add(lang)
      resolve(found)
    }
    const changed = () => look().matches.length && done()
    const timer = setTimeout(done, 1500)
    synth.addEventListener('voiceschanged', changed)
  })
}

// An Indian voice comes first, so no American or British accent wins on quality alone. Among those, downloaded
// "premium" and "enhanced" voices (iPhone) and network or neural ones sound far better than the old built-in ones.
const quality = (voice: SpeechSynthesisVoice, lang: Lang) =>
  (voice.lang.replace('_', '-') === LOCALES[lang] ? 4 : 0)
  + (/premium/i.test(voice.name) ? 3 : /enhanced|natural|neural|online|google/i.test(voice.name) ? 2 : 0)

let latest = 0 // Changes when speech is replaced or stopped, so a late one stays silent.

/** Speaks the text. Resolves false when this device has no voice for the language. */
export async function speak(text: string, lang: Lang): Promise<boolean> {
  const synth = window.speechSynthesis
  if (!synth) return false
  synth.cancel()
  const mine = ++latest
  let found = voicesFor(synth, lang)
  // Waited for only when needed: iPhones may stay silent unless speech starts inside the tap itself.
  if (found instanceof Promise) found = await found
  if (mine !== latest) return true
  const { matches, any } = found
  const [voice] = matches.sort((a, b) => quality(b, lang) - quality(a, lang))
  if (any && !voice) return false

  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = LOCALES[lang]
    if (voice) utterance.voice = voice
    // Some browsers never fire "end", so also watch whether speech has stopped.
    let started = false
    const watch = setInterval(() => {
      if (synth.speaking) started = true
      else if (started && !synth.pending) done(true)
    }, 200)
    const timer = setTimeout(() => done(true), 3000 + text.length * 120)
    const done = (spoken: boolean) => {
      clearInterval(watch)
      clearTimeout(timer)
      resolve(spoken)
    }
    utterance.onstart = () => (started = true)
    utterance.onend = () => done(true)
    utterance.onerror = (event) => done(event.error === 'interrupted' || event.error === 'canceled')
    synth.speak(utterance)
  })
}

export function stopSpeaking() {
  latest++
  window.speechSynthesis?.cancel()
}
