// The bank app around the loan application: its header, home screen, bottom bar and page chooser.
// All account details are made-up samples from the pack. No money exists and nothing is sent anywhere.
import { bills } from './bankBills.ts'
import { loans } from './bankLoans.ts'
import { cards, offers } from './bankCards.ts'
import { accounts, deposits, pay } from './bankMoney.ts'
import { signOut } from './authClient.ts'
import { alerts, help, profile, search, settings } from './bankMore.ts'
import { services } from './bankServices.ts'
import { activity, button, more, shortcut, TAB_TITLES, words } from './bankUi.ts'
import type { BankPage, Tab } from './bankUi.ts'
import { outstanding, schedule } from './journey.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import type { IconName } from './icons.ts'
import { card, logo, money, scoreCard, terms } from './site.ts'

export { TAB_TITLES, tabFrom } from './bankUi.ts'
export type { BankPage, Tab } from './bankUi.ts'

/** The pages the bottom bar leads to. */
const MAIN: readonly [IconName, Tab][] = [['home', 'home'], ['receipt', 'bills'], ['wallet', 'deposits'], ['card', 'cards'], ['help', 'help']]

/** Every page, in the order of the side menu on a wide screen. A phone's bottom bar shows only the ones above. */
const SIDE: readonly [IconName, Tab][] = [['home', 'home'], ['bank', 'accounts'], ['send', 'pay'], ['receipt', 'bills'], ['card', 'cards'], ['wallet', 'deposits'],
  ['percent', 'loans'], ['gauge', 'score'], ['file', 'services'], ['user', 'profile'], ['settings', 'settings'], ['help', 'help']]

/** Asks before ending the session. Logging out clears everything typed or changed, by loading the app afresh. */
function askLogout(page: BankPage) {
  const t = words(page)
  const box = el('dialog', { className: 'logout' })
  box.append(el('span', { className: 'face' }, icon('power')), el('p', { textContent: t('logoutAsk') }),
    el('div', { className: 'pair' }, button(t('cancelButtonShort'), () => box.close(), 'button secondary'),
      button(t('logoutButton'), async () => {
        await signOut()
        history.replaceState(null, '', location.pathname)
        location.reload()
      })))
  box.onclose = () => box.remove()
  document.body.append(box)
  box.showModal()
}

/** Home shows the bank's mark; the bottom bar's pages show their title; every other page can go back. */
export function bankHeader(page: BankPage): HTMLElement {
  const t = words(page)
  const round = (glyph: IconName, label: string, node: HTMLElement) => {
    node.className = 'round'
    node.append(icon(glyph))
    node.setAttribute('aria-label', label)
    return node
  }
  const power = round('power', t('logoutButton'), el('button', { type: 'button' }))
  power.onclick = () => askLogout(page)
  const actions = el('div', { className: 'rounds' },
    round('bell', t('navAlerts'), el('a', { href: '#alerts' })), round('search', t('navSearch'), el('a', { href: '#search' })), power)

  if (page.tab === 'home') {
    const who = el('a', { href: '#profile', className: 'who' }, logo(),
      el('span', { className: 'brand' }, el('strong', { textContent: page.pack.app }), el('small', { textContent: t('tagline') })))
    who.setAttribute('aria-label', `${t('navProfile')}: ${page.pack.app}`)
    return el('div', { className: 'bar' }, who, actions)
  }
  if (MAIN.some(([, tab]) => tab === page.tab)) return el('div', { className: 'bar titled' }, page.heading, actions)
  const back = el('button', { type: 'button', id: 'back', className: 'back' }, icon('back'))
  back.setAttribute('aria-label', t('back'))
  back.onclick = () => (location.hash = '')
  return el('div', { className: 'bar' }, back, page.heading)
}

/** Each entry is its own page with its own address, so the phone's back button works. */
function bottomBar(page: BankPage): HTMLElement {
  const t = words(page)
  const links = SIDE.map(([glyph, tab]) => {
    const link = shortcut(glyph, t(TAB_TITLES[tab]), tab === 'home' ? '#' : `#${tab}`)
    if (!MAIN.some(([, main]) => main === tab)) link.className = 'wide-only'
    if (tab === page.tab) link.setAttribute('aria-current', 'page')
    return link
  })
  const nav = el('nav', { className: 'app-nav' }, el('div', { className: 'nav-brand wide-only' }, logo(), el('strong', { textContent: page.pack.app })), ...links)
  nav.setAttribute('aria-label', page.pack.app)
  // Sathi's walkthrough lights this up and reads these words.
  Object.assign(nav.dataset, { sathiTour: 'Home, cards, payments and more are here.', sathiTourEn: 'These are your main pages: home, cards, payments and more. Just tell me where you want to go.', sathiTourHi: 'ये आपके मुख्य पेज हैं: होम, कार्ड, भुगतान और बहुत कुछ। बस बताइए कि कहाँ जाना है।' })
  return nav
}

/** The account line, the balance (hidden until asked for) and a summary that can be folded away. */
function balancePanel(page: BankPage): HTMLElement {
  const t = words(page)
  const { pack, account } = page
  const label = el('span', { textContent: t('viewBalance') })
  const toggle = el('button', { type: 'button', className: 'balance' }, label, icon('eye'))
  toggle.setAttribute('aria-pressed', 'false')
  Object.assign(toggle.dataset, { sathiTour: 'Your balance is hidden until you tap here.', sathiTourEn: 'Your balance stays hidden until you tap here. I can read it out when you ask.', sathiTourHi: 'आपका बैलेंस यहाँ दबाने तक छिपा रहता है। कहेंगे तो मैं पढ़कर सुना दूँगा।' })
  toggle.onclick = () => {
    const shown = toggle.getAttribute('aria-pressed') === 'false'
    toggle.setAttribute('aria-pressed', String(shown))
    label.textContent = shown ? money.format(account.balance) : t('viewBalance')
  }

  // The other things held with the bank, as figures that lead to their pages.
  const owed = account.loans.reduce((sum, loan) => sum + outstanding(loan), 0)
  const saved = account.deposits.reduce((sum, d) => sum + d.amount, 0)
  const stats: [IconName, string, string, string, string][] = [
    ['card', 'navCards', money.format(account.creditDue), t('outstanding'), '#cards/credit'],
    ['wallet', 'navDeposits', money.format(saved), t('yourDeposits'), '#deposits'],
    ['percent', 'navLoans', money.format(owed), t('outstanding'), '#loans/mine'],
    ['gauge', 'navScore', String(page.score), t('sampleData'), '#score'],
  ]
  const summary = el('div', { className: 'summary-box', hidden: account.summaryHidden }, el('div', { className: 'quick' },
    ...stats.map(([glyph, key, figure, note, href]) => el('a', { href }, icon(glyph), el('span', { textContent: t(key) }),
      el('b', { textContent: figure }), el('small', { textContent: note })))))
  const fold = button(t(account.summaryHidden ? 'showSummary' : 'hideSummary'), () => {
    account.summaryHidden = summary.hidden = !summary.hidden
    fold.textContent = t(summary.hidden ? 'showSummary' : 'hideSummary')
  }, 'link')

  return el('section', { className: 'hero' },
    el('p', { className: 'account' }, el('span', { textContent: `${t('savings')} ${pack.bank.account}` }),
      el('a', { href: '#accounts', textContent: t('manageAccount') })),
    toggle, el('p', { className: 'sample', textContent: t('sampleData') }), more(t('statement'), '#accounts'), summary, fold)
}

function home(page: BankPage): HTMLElement[] {
  const { pack, lang, heading, start, account } = page
  const t = words(page)
  const loan = el('div', { className: 'card loan-ad' }, heading,
    el('p', { className: 'intro', textContent: t('heroRate').replace('{rate}', String(pack.terms.interestRate)) }), start,
    more(t('seeCharges'), '#loans'))

  const people = el('div', { className: 'people' }, ...pack.bank.payees.map((p) =>
    el('a', { href: `#pay/${p.id}` }, el('span', { className: 'initial', textContent: [...p.name[lang]][0] }), el('small', { textContent: p.name[lang] }))))
  const send = card(t('sendTitle'), el('a', { href: '#pay', className: 'search-link' }, icon('search'), el('span', { textContent: t('findPayee') })), people,
    el('div', { className: 'tiles' }, shortcut('receipt', t('navBills'), '#bills'), shortcut('bank', t('statement'), '#accounts'), shortcut('file', t('navServices'), '#services')))

  // A running demo loan's next instalment is due too, ahead of the bills.
  const instalments: [string, string][] = account.loans.filter((l) => !l.closed)
    .map((l) => [`${t('loanName')} LN-${1000 + l.id}`, money.format(schedule(l)[l.paid].pay)])
  const due: [string, string][] = [...instalments, ...pack.bank.bills.filter((b) => !account.paidBills.has(b.id)).slice(0, 4)
    .map((b): [string, string] => [`${b.name[lang]} · ${b.due[lang]}`, money.format(b.amount)])]
  const billCard = card(t('billsDue'), due.length ? terms(due) : el('p', { className: 'hint', textContent: t('noBills') }),
    more(t('navBills'), '#bills'), ...(instalments.length ? [more(t('myLoans'), '#loans/mine')] : []))
  const recent = card(t('recentTitle'), activity(page, account.entries.slice(0, 5)), more(t('statement'), '#accounts'))
  return [balancePanel(page), el('div', { className: 'page sheet' }, loan, recent, billCard, send, offers(page))]
}

export function bankPage(page: BankPage): HTMLElement[] {
  const { pack, lang, tab, score } = page
  if (tab === 'home') return [...home(page), bottomBar(page)]
  const body = {
    accounts, pay, bills, deposits, cards, loans, help, profile, services, settings, alerts, search,
    score: () => [scoreCard(pack, lang, score)],
  }[tab](page)
  return [el('div', { className: 'page' }, ...body), bottomBar(page)]
}
