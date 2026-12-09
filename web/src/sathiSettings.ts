// "Sathi settings" on the bank's settings page: the visitor's own choices for how Sathi talks to them. Shown only once Sathi is connected.
// Sathi keeps the choices in this browser. None of them lets Sathi do more; it still never presses a button or moves money.
import { el } from './dom.ts'
import type { Lang } from './journey.ts'
import { icon } from './icons.ts'
import { card } from './site.ts'

interface Prefs { speak: boolean; greet: boolean; nick: string; side: 'left' | 'right' | '' }
interface SathiPrefs { prefs?: { get: () => Prefs; set: (next: Partial<Prefs>) => boolean }; tour?: () => void }

const WORDS = {
  title: { en: 'Sathi settings', hi: 'साथी सेटिंग्स' },
  speak: { en: 'Speak replies aloud', hi: 'जवाब बोलकर सुनाएँ' },
  greet: { en: 'Greet me by name', hi: 'मुझे नाम से बुलाएँ' },
  nick: { en: 'What should Sathi call you?', hi: 'साथी आपको क्या कहकर बुलाए?' },
  nickHint: { en: 'Your first name', hi: 'आपका पहला नाम' },
  side: { en: 'Button position', hi: 'बटन की जगह' },
  right: { en: 'Right', hi: 'दाईं ओर' },
  left: { en: 'Left', hi: 'बाईं ओर' },
  tour: { en: 'Show the walkthrough again', hi: 'टूर फिर से दिखाएँ' },
  saved: { en: 'Saved.', hi: 'सहेज लिया।' },
} satisfies Record<string, Record<Lang, string>>

export function sathiSettingsCard(lang: Lang): Node | null {
  const sathi = (window as { sathi?: SathiPrefs }).sathi
  if (!sathi?.prefs) return null
  const { get, set } = sathi.prefs
  const now = get()
  const status = el('p', { className: 'muted', role: 'status' })
  const save = (next: Partial<Prefs>) => { status.textContent = set(next) ? WORDS.saved[lang] : '' }
  const tick = (key: 'speak' | 'greet') => {
    const box = el('input', { type: 'checkbox', checked: now[key] })
    box.onchange = () => save({ [key]: box.checked })
    return el('label', { className: 'check' }, box, el('span', { textContent: WORDS[key][lang] }))
  }
  const nick = el('input', { type: 'text', maxLength: 30, value: now.nick, placeholder: WORDS.nickHint[lang], autocomplete: 'off' })
  nick.onchange = () => save({ nick: nick.value })
  const side = el('select', {}, ...([['', WORDS.right[lang]], ['left', WORDS.left[lang]]] as const).map(([value, textContent]) => {
    const option = el('option', { value, textContent })
    option.selected = (now.side || '') === value
    return option
  }))
  side.onchange = () => save({ side: side.value === 'left' ? 'left' : 'right' })
  const again = el('button', { type: 'button', className: 'button secondary' }, icon('play'), el('span', { textContent: WORDS.tour[lang] }))
  again.onclick = () => sathi.tour?.()
  return card(WORDS.title[lang], tick('speak'), tick('greet'), el('label', { textContent: WORDS.nick[lang] }, nick), el('label', { textContent: WORDS.side[lang] }, side), again, status)
}
