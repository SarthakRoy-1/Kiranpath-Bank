// "Sathi settings" on the bank's settings page: the visitor's own choices for how Sathi talks to them. Shown only once Sathi is connected.
// Sathi keeps the choices in this browser. None of them lets Sathi do more; it still never presses a button or moves money.
import { el } from './dom.ts'
import type { Lang } from './journey.ts'
import { icon } from './icons.ts'
import { card } from './site.ts'

interface Prefs { speak: boolean; greet: boolean; nick: string; side: 'left' | 'right' | '' }
interface SathiPrefs {
  prefs?: { get: () => Prefs; set: (next: Partial<Prefs>) => boolean }
  tour?: () => void
  prints?: { available: () => boolean; max: number; list: () => { name: string }[]; rename: (index: number, name: string) => boolean; remove: (index: number) => boolean; enrol: () => boolean }
}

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
  voiceTitle: { en: 'Voice recognition', hi: 'आवाज़ से पहचान' },
  voiceText: { en: 'Sathi can learn your voice on this device and greet you by the name you give it. It never replaces your MPIN or password.', hi: 'साथी इस डिवाइस पर आपकी आवाज़ सीख सकता है और आपके दिए नाम से आपका स्वागत कर सकता है। यह आपके MPIN या पासवर्ड की जगह नहीं लेता।' },
  voiceName: { en: 'Voice name', hi: 'आवाज़ का नाम' },
  rename: { en: 'Save name', hi: 'नाम सहेजें' },
  remove: { en: 'Delete', hi: 'मिटाएँ' },
  teach: { en: 'Teach Sathi my voice', hi: 'साथी को मेरी आवाज़ सिखाएँ' },
  another: { en: 'Add another voice', hi: 'एक और आवाज़ जोड़ें' },
  needName: { en: 'Please type a name.', hi: 'कृपया नाम लिखिए।' },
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
  const voices = el('div', { className: 'sathi-voices' })
  const prints = sathi.prints
  // The voices live in this browser; Sathi's own screen records a new one and tells this page when it closes.
  const drawVoices = () => {
    voices.replaceChildren()
    if (!prints?.available()) return
    voices.append(el('h3', { textContent: WORDS.voiceTitle[lang] }), el('p', { className: 'muted', textContent: WORDS.voiceText[lang] }))
    const list = prints.list()
    list.forEach((voice, i) => {
      const name = el('input', { type: 'text', maxLength: 30, value: voice.name, autocomplete: 'off' })
      name.setAttribute('aria-label', WORDS.voiceName[lang])
      const rename = el('button', { type: 'button', className: 'button secondary', textContent: WORDS.rename[lang] })
      rename.onclick = () => { const ok = prints.rename(i, name.value); drawVoices(); status.textContent = ok ? WORDS.saved[lang] : WORDS.needName[lang] }
      const remove = el('button', { type: 'button', className: 'button secondary', textContent: WORDS.remove[lang] })
      remove.onclick = () => { prints.remove(i); drawVoices() }
      voices.append(el('div', { className: 'chips' }, name, rename, remove))
    })
    if (list.length < prints.max) {
      const add = el('button', { type: 'button', className: 'button secondary', textContent: list.length ? WORDS.another[lang] : WORDS.teach[lang] })
      add.onclick = () => void prints.enrol()
      voices.append(add)
    }
  }
  drawVoices()
  // One listener for good; it calls whichever copy of the card is on the page now.
  const hook = window as { onsathivoices?: () => void; sathiVoicesHooked?: boolean }
  hook.onsathivoices = drawVoices
  if (!hook.sathiVoicesHooked) (hook.sathiVoicesHooked = true), addEventListener('sathi-voices', () => hook.onsathivoices?.())
  return card(WORDS.title[lang], tick('speak'), tick('greet'), el('label', { textContent: WORDS.nick[lang] }, nick), el('label', { textContent: WORDS.side[lang] }, side), again, voices, status)
}
