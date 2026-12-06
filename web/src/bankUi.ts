// Small pieces shared by the bank pages.
import type { Account } from './account.ts'
import type { User } from './authClient.ts'
import type { Store } from './bankStore.ts'
import type { Lang, Pack } from './journey.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import type { IconName } from './icons.ts'
import { money } from './site.ts'

/** Each page and the pack string that titles it. */
export const TAB_TITLES = {
  home: 'navHome', accounts: 'navAccounts', pay: 'sendTitle', bills: 'navBills', deposits: 'navDeposits', cards: 'navCards',
  loans: 'ratesTitle', score: 'navScore', help: 'navHelp', profile: 'navProfile', services: 'navServices', settings: 'navSettings', alerts: 'navAlerts', search: 'navSearch',
} as const
export type Tab = keyof typeof TAB_TITLES

/** Which page an address such as "#help/safety" names. Anything unknown is home. */
export function tabFrom(hash: string): { tab: Tab; section: string } {
  const [name, section = ''] = hash.slice(1).split('/')
  return { tab: Object.hasOwn(TAB_TITLES, name) ? (name as Tab) : 'home', section }
}

export const hrefFor = (tab: Tab) => (tab === 'home' ? '#' : `#${tab}`)

export interface BankPage {
  pack: Pack
  lang: Lang
  tab: Tab
  /** What follows the page name in the address: a help section, a payee, a bill or an inner tab. */
  section: string
  heading: HTMLElement
  /** The loan application's start button, which Sathi can press after a yes. */
  start: HTMLElement
  score: number
  account: Account
  store: Store
  /** The name typed into the loan form, or else the signed-in name. */
  name: string
  user: User | null
  askSathi(): void
  redraw(): void
  setLang(lang: Lang): void
}

export const words = ({ pack, lang }: BankPage) => (key: string) => pack.ui[key][lang]

export const button = (textContent: string, run: () => void, className = 'button') => {
  const node = el('button', { type: 'button', className, textContent })
  node.onclick = run
  return node
}

/** A link with an icon and its word, used for the quick actions, menus and the bottom bar. */
export const shortcut = (name: IconName, textContent: string, href: string) => el('a', { href }, icon(name), el('span', { textContent }))

export const more = (textContent: string, href: string) => el('a', { href, className: 'link', textContent })

/** A list of places to go, each with an arrow. */
export const menu = (entries: [IconName, string, string][]) =>
  el('ul', { className: 'card menu' }, ...entries.map(([glyph, text, href]) => {
    const link = shortcut(glyph, text, href)
    link.append(icon('chevron'))
    return el('li', {}, link)
  }))

/** A 3D picture (Microsoft Fluent Emoji, MIT licence) for an icon that has one. Decorative only. */
const PICTURES: Partial<Record<IconName, string>> = {
  card: 'card', wallet: 'money', percent: 'coin', gauge: 'chart', shield: 'shield', receipt: 'receipt', bell: 'bell', bank: 'bank',
}
export const picture = (glyph: IconName, size = 64): Element => PICTURES[glyph]
  ? el('img', { src: `/3d/${PICTURES[glyph]}.png`, alt: '', width: size, height: size, className: 'art' })
  : icon(glyph)

/** The bank's own offer: a coloured top with the words, and a pale strip with the action. */
export const tile = (colour: 'gold' | 'violet' | 'sky' | 'rose', glyph: IconName, title: string, text: string, action: string, href: string) =>
  el('a', { href, className: `tile tile-${colour}` },
    el('span', { className: 'tile-top' }, el('span', {}, el('strong', { textContent: title }), el('small', { textContent: text })), picture(glyph)),
    el('span', { className: 'tile-go' }, el('span', { textContent: action }), icon('chevron')))

/** A row that swipes sideways, with dots showing which item is in view. */
export function carousel(items: HTMLElement[]): HTMLElement {
  const row = el('div', { className: 'ads' }, ...items)
  const dots = items.map((_, i) => el('i', { className: i ? '' : 'on' }))
  row.onscroll = () => {
    const at = Math.round((row.scrollLeft / Math.max(1, row.scrollWidth - row.clientWidth)) * (items.length - 1))
    dots.forEach((dot, i) => (dot.className = i === at ? 'on' : ''))
  }
  const marks = el('div', { className: 'dots' }, ...dots)
  marks.setAttribute('aria-hidden', 'true')
  return el('div', { className: 'carousel' }, row, marks)
}

/** Two or more views of one page, each with its own address. */
export function innerTabs(tab: Tab, current: string, entries: [string, string][]): HTMLElement {
  return el('nav', { className: 'inner-tabs' }, ...entries.map(([key, textContent]) => {
    const link = el('a', { href: key ? `#${tab}/${key}` : `#${tab}`, textContent })
    if (key === current) link.setAttribute('aria-current', 'true')
    return link
  }))
}

export const empty = (glyph: IconName, title: string, text = '') =>
  el('div', { className: 'empty' }, picture(glyph, 112), el('strong', { textContent: title }), el('p', { textContent: text }))

export function activity({ lang, account }: BankPage, entries = account.entries): HTMLElement {
  return el('ul', { className: 'activity' }, ...entries.map((entry) => el('li', {},
    el('span', {}, el('strong', { textContent: entry.label[lang] }), el('small', { textContent: entry.date[lang] })),
    el('b', { className: entry.amount > 0 ? 'in' : '', textContent: `${entry.amount > 0 ? '+' : '−'}${money.format(Math.abs(entry.amount))}` }))))
}

/** A box that filters a list by name as the user types. */
export function finder<T>(label: string, items: T[], name: (item: T) => string, show: (found: T[]) => void): HTMLInputElement {
  const input = el('input', { type: 'search', autocomplete: 'off', maxLength: 40, placeholder: label, className: 'finder' })
  input.setAttribute('aria-label', label)
  const find = () => {
    const wanted = input.value.trim().toLocaleLowerCase()
    show(items.filter((item) => name(item).toLocaleLowerCase().includes(wanted)))
  }
  input.oninput = find
  find()
  return input
}
