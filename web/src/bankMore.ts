// Profile, settings, notifications, search and the Reach us page. Nothing here can change identity details.
import { button, empty, finder, innerTabs, menu, TAB_TITLES, hrefFor, words } from './bankUi.ts'
import type { BankPage, Tab } from './bankUi.ts'
import { LANGS } from './journey.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import { sathiSettingsCard } from './sathiSettings.ts'
import { sathiVoiceCard } from './sathiVoice.ts'
import { card, disclosure, rows, safetyRows, steps, terms } from './site.ts'

export function profile(page: BankPage): Node[] {
  const { pack, lang, name, section, user } = page
  const t = words(page)
  const { bank } = pack
  const kyc = section === 'kyc'
  // Every value is made up and already masked.
  const details: [string, string][] = kyc
    ? [[t('aadhaarLabel'), bank.aadhaar], [t('panLabel'), bank.pan], [t('kycStatus'), t('sampleData')]]
    : [[t('emailLabel'), user?.email ?? bank.email], [t('mobileLabel'), user?.phone ?? bank.mobile], [t('birthLabel'), bank.birth], [t('savings'), bank.account]]
  return [
    el('div', { className: 'person' }, el('span', { className: 'face' }, icon('user')),
      el('strong', { textContent: name || bank.holder[lang] }), el('small', { textContent: `${t('customerId')} ${bank.customerId} · ${t('sampleData')}` })),
    innerTabs('profile', kyc ? 'kyc' : '', [['', t('personalTab')], ['kyc', t('kycTab')]]),
    el('div', { className: 'card details' }, terms(details)),
    menu([['settings', t('navSettings'), '#settings'], ['file', t('navServices'), '#services'], ['bank', t('navAccounts'), '#accounts'], ['gauge', t('navScore'), '#score'], ['help', t('navHelp'), '#help']]),
  ]
}

export function settings({ pack, lang, setLang }: BankPage): Node[] {
  const t = (key: string) => pack.ui[key][lang]
  const chips = LANGS.map((code) => {
    const chip = el('button', { type: 'button', className: 'chip', lang: code, textContent: pack.languages[code] })
    chip.setAttribute('aria-pressed', String(code === lang))
    chip.onclick = () => {
      setLang(code)
      // The page is redrawn, so focus is put back on the chosen language.
      document.querySelector<HTMLElement>(`.chip[lang="${code}"]`)?.focus()
    }
    return chip
  })
  return [
    el('h2', { className: 'group', textContent: t('preferences') }),
    card(t('language'), el('div', { className: 'chips' }, ...chips)),
    ...[sathiSettingsCard(lang), sathiVoiceCard(lang)].filter((n): n is Node => n !== null),
    menu([['card', t('cardControls'), '#cards'], ['bell', t('navAlerts'), '#alerts']]),
    el('h2', { className: 'group', textContent: t('support') }),
    menu([['help', t('navHelp'), '#help'], ['file', t('docsTitle'), '#help/papers'], ['list', t('faqTitle'), '#help/questions'], ['shield', t('safetyTitle'), '#help/safety']]),
  ]
}

export function alerts(page: BankPage): Node[] {
  const { pack, lang, account, redraw } = page
  const t = words(page)
  if (account.alertsRead) return [empty('bell', t('noAlerts'), t('noAlertsText'))]
  return [...pack.bank.alerts.map((alert) => card(alert.title[lang], el('p', { className: 'intro', textContent: alert.body[lang] }))),
    button(t('markRead'), () => {
      account.alertsRead = true
      redraw()
    }, 'button secondary')]
}

/** Finds a page by its name, in the language being shown. */
export function search(page: BankPage): Node[] {
  const t = words(page)
  const targets = (Object.keys(TAB_TITLES) as Tab[]).filter((tab) => tab !== 'search')
  const list = el('div', {})
  const input = finder(t('searchHint'), targets, (tab) => t(TAB_TITLES[tab]), (found) =>
    list.replaceChildren(found.length
      ? menu(found.map((tab) => ['search', t(TAB_TITLES[tab]), hrefFor(tab)]))
      : empty('search', t('nothingFound'))))
  return [el('div', { className: 'search-row' }, input, el('a', { href: '#', textContent: t('cancelButtonShort') })), list]
}

export function help(page: BankPage): Node[] {
  const { pack, lang, section } = page
  const t = words(page)
  const how = steps(pack.screens.slice(1).map((s) => [s.title[lang], s.explain[lang]]))
  const questions: [string, string][] = [['faqSign', 'faqSignA'], ['faqPay', 'faqPayA']]
  const sections = [
    disclosure('how', t('howTitle'), how),
    disclosure('papers', t('docsTitle'), rows(['smartphone', 'file', 'bank'], ['docMobile', 'docStatement', 'docAccount'].map(t))),
    // Questions are shown in full, so no nested accordion is needed.
    disclosure('questions', t('faqTitle'), ...questions.map(([q, a]) => el('div', { className: 'faq' }, el('strong', { textContent: t(q) }), el('p', { textContent: t(a) })))),
    disclosure('safety', t('safetyTitle'), safetyRows(pack, lang)),
  ]
  for (const part of sections) part.open = part.id === section
  const call = el('a', { href: `tel:${pack.helpline.replace(/\D/g, '')}`, className: 'button', textContent: `${t('callUs')} ${pack.helpline}` })
  return [call, ...sections]
}
