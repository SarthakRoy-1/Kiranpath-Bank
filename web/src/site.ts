// Shared page pieces and the parts of the application screens. Every figure shown here is read from the pack.
import { findOffer, LANGS } from './journey.ts'
import type { Lang, Pack } from './journey.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import type { IconName } from './icons.ts'
import { SCORE_MAX, SCORE_MIN, scoreBand } from './score.ts'

export const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const field = (pack: Pack, id: string) => pack.screens.flatMap((s) => s.fields).find((f) => f.id === id)!
export const card = (title: string, ...children: Node[]) => el('div', { className: 'card' }, el('h2', { textContent: title }), ...children)
const iconRow = (name: IconName, textContent: string) => el('li', {}, icon(name), el('span', { textContent }))
export const rows = (name: IconName[], texts: string[]) => el('ul', { className: 'rows' }, ...texts.map((text, i) => iconRow(name[i], text)))
/** A section that starts folded, so the first view stays short. */
export const disclosure = (id: string, title: string, ...children: Node[]) =>
  el('details', { id, className: 'more' }, el('summary', { textContent: title }), el('div', { className: 'more-body' }, ...children))

/** Name and value pairs. `ids` gives the value of each row a stable id, for the figures that Sathi may read out. */
export const terms = (list: [string, string][], ids: string[] = []) =>
  el('dl', {}, ...list.map(([name, value], i) => el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value, ...(ids[i] ? { id: ids[i] } : {}) }))))

export const logo = () => el('img', { src: '/logo.svg', alt: '', width: 44, height: 44, className: 'logo' })

/** Numbered steps joined by a line: a title and what happens. */
export const steps = (list: [string, string][]) =>
  el('ol', { className: 'steps' }, ...list.map(([title, text]) => el('li', {}, el('strong', { textContent: title }), el('span', { textContent: text }))))

/** The bar above the application: back (or the bank's mark once finished), name and language. */
export function topBar(pack: Pack, lang: Lang, back: (() => void) | null, setLang: (lang: Lang) => void): HTMLElement {
  const select = el('select', { id: 'lang' })
  for (const code of LANGS) select.append(el('option', { value: code, textContent: pack.languages[code] }))
  select.value = lang
  select.onchange = () => setLang(select.value as Lang)
  select.setAttribute('aria-label', pack.ui.language[lang])

  const brand = el('span', { className: 'brand' }, el('strong', { textContent: pack.app }), el('small', { textContent: pack.ui.tagline[lang] }))
  if (!back) return el('div', { className: 'bar' }, logo(), brand, select)
  const button = el('button', { type: 'button', id: 'back', className: 'back' }, icon('back'))
  button.setAttribute('aria-label', pack.ui.back[lang])
  button.onclick = back
  return el('div', { className: 'bar' }, button, brand, select)
}

/** Where the application has got to: three parts of two steps each, and the step count. */
export function progress(pack: Pack, lang: Lang, step: number): HTMLElement {
  const count = pack.ui.stepOf[lang].replace('{n}', String(step)).replace('{total}', String(pack.screens.length - 1))
  const phases = ['phaseDetails', 'phaseVerify', 'phaseSign']
  const now = Math.ceil(step / 2) - 1
  const items = phases.map((key, i) => {
    const item = el('li', { className: i < now ? 'done' : '' }, ...(i < now ? [icon('check')] : []), el('span', { textContent: pack.ui[key][lang] }))
    if (i === now) item.setAttribute('aria-current', 'step')
    return item
  })
  return el('div', { className: 'progress' }, el('ol', {}, ...items), el('p', { textContent: count }))
}

/** A half-circle meter for the sample credit score. The number and band are text; the drawing is decoration. */
export function scoreCard(pack: Pack, lang: Lang, score: number, animate = false): HTMLElement {
  const t = (key: string) => pack.ui[key][lang]
  const band = scoreBand(score)
  const percent = ((score - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * 100
  const arc = (className: string, filled: number) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    // pathLength makes the dash length a percentage of the arc.
    for (const [key, value] of Object.entries({ class: className, d: 'M12 100a88 88 0 0 1 176 0', pathLength: '100', 'stroke-dasharray': `${filled} 100` }))
      path.setAttribute(key, value)
    return path
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 200 112')
  svg.setAttribute('aria-hidden', 'true')
  const level = arc('level', percent)
  svg.append(arc('track', 100), level)
  const number = el('strong', { textContent: String(score) })
  const bandText = el('span', { textContent: t(band) })
  const rate = terms([[t('yourRate'), `${pack.terms.interestRate}%`]])
  const box = card(t('scoreTitle'),
    el('div', { className: 'meter' }, svg, el('p', {}, number, bandText), el('small', { textContent: t('scoreRange') })),
    rate,
    el('p', { className: 'hint', textContent: t('scoreNote') }))
  box.classList.add('score', band)
  // Sathi lights each figure up as it reads it.
  box.querySelector('.meter')!.id = 'offer-score'
  rate.id = 'offer-rate'
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // While counting, the number is hidden from screen readers and the final value is read once at the end.
    const calc = el('p', { className: 'hint', textContent: t('scoreCalculating') })
    const readable = el('span', { className: 'sr-only', textContent: String(score) })
    number.setAttribute('aria-hidden', 'true')
    number.textContent = String(SCORE_MIN)
    level.setAttribute('stroke-dasharray', '0 100')
    bandText.hidden = true
    rate.hidden = true
    number.after(readable)
    box.querySelector('.meter')!.after(calc)
    countUp(2000, (p) => {
      level.setAttribute('stroke-dasharray', `${percent * p} 100`)
      number.textContent = String(Math.round(SCORE_MIN + (score - SCORE_MIN) * p))
    }, () => {
      number.textContent = String(score)
      number.removeAttribute('aria-hidden')
      readable.remove()
      calc.remove()
      bandText.hidden = false
      rate.hidden = false
    })
  }
  return box
}

/** Runs draw from 0 to 1 over the time given, easing out, then calls done. */
function countUp(ms: number, draw: (p: number) => void, done: () => void) {
  const start = performance.now()
  const frame = (now: number) => {
    const p = Math.min((now - start) / ms, 1)
    draw(1 - (1 - p) ** 3)
    if (p < 1) requestAnimationFrame(frame)
    else done()
  }
  requestAnimationFrame(frame)
}

/** The chosen offer, or null until both the amount and the months are picked. */
export function loanSummary(pack: Pack, lang: Lang, values: Record<string, string>): HTMLElement | null {
  const offer = findOffer(pack, values.loan_amount, values.tenure)
  if (!offer) return null
  const chosen = (id: string) => field(pack, id).options!.find((o) => o.value === values[id])!.label[lang]
  const box = card(pack.ui.summaryTitle[lang], terms([
    [field(pack, 'loan_amount').label[lang], money.format(offer.amount)],
    [field(pack, 'tenure').label[lang], chosen('tenure')],
    [pack.ui.emi[lang], money.format(offer.kfs.emi)],
    [pack.ui.totalPayable[lang], money.format(offer.kfs.totalPayable)],
  ]))
  box.classList.add('summary')
  box.querySelectorAll('dl > div').forEach((row, i) => (row.id = `offer-${['amount', 'months', 'emi', 'total'][i]}`))
  return box
}

export function safetyCard(pack: Pack, lang: Lang): HTMLElement {
  return card(pack.ui.safetyTitle[lang], safetyRows(pack, lang))
}

export function safetyRows(pack: Pack, lang: Lang): HTMLElement {
  return rows(['shield', 'phone'], [pack.ui.safetyText[lang], `${pack.ui.helpline[lang]}: ${pack.helpline}`])
}

export function siteFooter(pack: Pack, lang: Lang, saved = false): HTMLElement[] {
  return [el('p', { textContent: `${pack.ui.helpline[lang]}: ${pack.helpline}` }), el('p', { textContent: pack.ui[saved ? 'footerNoteSaved' : 'footerNote'][lang] })]
}
