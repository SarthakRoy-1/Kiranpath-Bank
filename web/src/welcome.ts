// What a customer meets first: a greeting that asks for their language, then a short walkthrough.
import { LANGS } from './journey.ts'
import type { Lang, Pack } from './journey.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import { speak, stopSpeaking } from './sathi/speech.ts'
import { logo } from './site.ts'

/** Each step: what to point at on the home page, and what to say about it. */
const TOUR = [
  ['#sathi-button', 'tourStartTitle', 'tourStartText'],
  ['#start', 'tourFillTitle', 'tourFillText'],
  ['.app-nav a[href="#help"]', 'tourSafeTitle', 'tourSafeText'],
] as const

/** Set once the walkthrough has been finished or skipped, so this browser is not shown it again. */
const SEEN_KEY = 'sathi.tourSeen'

/** Storage may be blocked; then the walkthrough is simply shown again. */
function tourSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === 'yes'
  } catch {
    return false
  }
}

function rememberTour() {
  try {
    localStorage.setItem(SEEN_KEY, 'yes')
  } catch {
    // Nothing to do: it will be shown again next time.
  }
}

function dialog(className: string): HTMLDialogElement {
  const box = el('dialog', { className })
  box.onclose = () => box.remove()
  document.body.append(box)
  return box
}

/** Walks through the screen, one arrow at a time. Skip, or Escape, ends it at any point. */
function tour(pack: Pack, lang: Lang, greeting: Promise<boolean>, done: () => void) {
  const t = (key: string) => pack.ui[key][lang]
  const box = dialog('tour')
  let step = 0
  // Says why the greeting was silent, on a device with no voice for the language.
  let silent = false
  const show = () => {
    const [selector, title, text] = TOUR[step]
    const target = document.querySelector<HTMLElement>(selector)
    if (!target) return box.close()
    target.scrollIntoView({ block: 'center' })
    const gap = 8
    const last = step === TOUR.length - 1
    const next = el('button', { type: 'button', className: 'button', textContent: t(last ? 'tourDone' : 'tourNext') })
    next.onclick = () => {
      step++
      if (last) box.close()
      else show()
    }
    const skip = el('button', { type: 'button', className: 'link', textContent: t('tourSkip'), hidden: last })
    skip.onclick = () => box.close()
    const card = el('div', { className: 'tour-card' }, el('p', { className: 'count', textContent: `${step + 1} / ${TOUR.length}` }),
      el('h2', { textContent: t(title) }), el('p', { textContent: t(text) }), ...(silent ? [el('p', { className: 'count', textContent: t('noVoice') })] : []), next, skip)
    box.replaceChildren(card)
    const room = card.offsetHeight + gap + 72
    let at = target.getBoundingClientRect()
    // On a short screen a centred target leaves too little room either side, so it is moved low.
    if (at.top < room && innerHeight - at.bottom < room) {
      // Low, but clear of the bottom menu, which would otherwise cover it.
      const bar = document.querySelector<HTMLElement>('.app-nav')?.offsetHeight ?? 0
      // On a wide screen the menu runs down the side and covers nothing below.
      const menu = bar < innerHeight / 2 ? bar : 0
      window.scrollBy({ top: at.bottom - innerHeight + menu + 2 * gap, behavior: 'instant' })
      at = target.getBoundingClientRect()
    }
    // The card sits on the side of the target that has more room, with the arrow between them, and never off the screen.
    const above = at.top > innerHeight - at.bottom
    const edge = innerHeight - card.offsetHeight - gap
    if (above) card.style.bottom = `${Math.min(innerHeight - at.top + gap + 64, edge)}px`
    else card.style.top = `${Math.min(at.bottom + gap + 72, edge)}px`
    const ring = el('div', { className: 'tour-ring' })
    Object.assign(ring.style, { left: `${at.left - gap}px`, top: `${at.top - gap}px`, width: `${at.width + 2 * gap}px`, height: `${at.height + 2 * gap}px` })
    const arrow = el('div', { className: above ? 'tour-arrow down' : 'tour-arrow up' }, icon('back'))
    arrow.style.left = `${Math.min(Math.max(at.left + at.width / 2 - 24, 8), innerWidth - 56)}px`
    arrow.style.top = `${above ? at.top - gap - 56 : at.bottom + gap + 8}px`
    box.prepend(ring, arrow)
    next.focus()
  }
  const redraw = () => show()
  addEventListener('resize', redraw)
  box.addEventListener('close', () => {
    removeEventListener('resize', redraw)
    stopSpeaking()
    window.scrollTo(0, 0)
    rememberTour()
    done()
  })
  box.showModal()
  show()
  void greeting.then((spoken) => {
    silent = !spoken
    if (silent && box.open) show()
  })
}

/** Greets the customer in each language and asks which one they want. */
export function welcome(pack: Pack, setLang: (lang: Lang) => void, whenSignedIn: (next: () => void) => void, done: () => void) {
  const box = dialog('welcome')
  const choose = (lang: Lang) => {
    setLang(lang)
    box.close()
    // Sound is allowed now, because the customer has just tapped.
    const greeting = speak(pack.ui.welcomeSpoken[lang], lang)
    // The language is asked every time; the walkthrough only until it has been seen once.
    // It points at the home page, so it waits for the sign-in.
    whenSignedIn(() => (tourSeen() ? done() : tour(pack, lang, greeting, done)))
  }
  const buttons = LANGS.map((lang) => {
    const button = el('button', { type: 'button', className: 'button', lang }, icon('languages'), el('span', { textContent: pack.languages[lang] }))
    button.onclick = () => choose(lang)
    return button
  })
  box.append(el('p', { className: 'prototype-tag', textContent: pack.ui.prototypeTag.en }), logo(), el('h2', { textContent: pack.app }),
    ...LANGS.map((lang) => el('p', { lang, textContent: pack.ui.welcomeAsk[lang] })), ...buttons)
  // Escape keeps the language already shown.
  box.showModal()
}
