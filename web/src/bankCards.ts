// Debit card, credit card and rewards, with the bank's own advertisements. Every card and number is made up.
import { CARD_SWITCHES, LIMITS } from './account.ts'
import type { CardKind } from './account.ts'
import { bankSwitch } from './bankBills.ts'
import { amountInput, chooser, confirmInside, note } from './bankMoney.ts'
import { activity, button, carousel, innerTabs, menu, tile, words } from './bankUi.ts'
import type { BankPage } from './bankUi.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import { card, money, terms } from './site.ts'

const COLOURS = ['gold', 'violet', 'sky', 'rose'] as const

/** The bank's own advertisements, each marked as one. */
export function offers(page: BankPage): HTMLElement {
  const { pack, lang } = page
  const t = words(page)
  return carousel(pack.bank.offers.map((o, i) => tile(COLOURS[i % 4], o.icon, o.title[lang], `${o.text[lang]} · ${t('offerNote')}`, t('knowMore'), o.href)))
}

const cardName = (page: BankPage, kind: CardKind) => words(page)(kind === 'debit' ? 'debitCard' : 'creditCard')
const cardNumber = (page: BankPage, kind: CardKind) => (kind === 'debit' ? page.pack.bank.card : page.pack.bank.credit.number)

function plastic(page: BankPage, kind: CardKind): HTMLElement {
  const t = words(page)
  const { pack, lang, name } = page
  return el('div', { className: `plastic plastic-${kind}` },
    el('span', {}, el('strong', { textContent: pack.app }), el('small', { textContent: cardName(page, kind) })),
    el('b', { textContent: cardNumber(page, kind) }),
    el('span', {}, el('strong', { textContent: name || pack.bank.holder[lang] }), el('small', { textContent: t('sampleData') })))
}

/** Blocking stops the card until a new one is asked for. Both ask first. */
function blocking(page: BankPage, kind: CardKind): HTMLElement {
  const t = words(page)
  const blocked = page.account.blocked.includes(kind)
  const box = el('div', { className: 'card' })
  const title = t(blocked ? 'replaceCard' : 'blockCard')
  box.append(el('h2', { textContent: title }), el('p', { className: 'hint', textContent: t(blocked ? 'blockedText' : 'blockHint') }),
    button(title, () => confirmInside(page, box, title, [[cardName(page, kind), cardNumber(page, kind)]],
      { type: blocked ? 'replace' : 'block', card: kind }, 'requestDone'), 'button secondary'))
  box.querySelector('button')!.id = `block-${kind}`
  return box
}

function controls(page: BankPage, kind: CardKind): HTMLElement {
  const t = words(page)
  const { account } = page
  const blocked = account.blocked.includes(kind)
  const box = card(t('cardControls'), ...CARD_SWITCHES[kind].map((key) =>
    bankSwitch(page, key, t(key), account.cardSwitches.has(key), (on) => ({ type: 'switch', name: key, on }), blocked)))
  return box
}

function limit(page: BankPage, name: string, choices: number[]): HTMLElement {
  const t = words(page)
  const message = el('p', { className: 'hint' })
  message.setAttribute('role', 'status')
  let saved = page.account.limits[name] ?? choices[1]
  let ready = false
  const chips = chooser(choices, (v) => money.format(v), choices.indexOf(saved), async (amount) => {
    // The first call only marks the current limit.
    if (!ready || amount === saved) return
    const refusal = await page.store.act({ type: 'limit', name, amount })
    if (refusal) {
      // Redrawn, so the marked limit is the one the bank still has.
      page.redraw()
      return
    }
    saved = amount
    message.textContent = t('limitSaved')
  })
  ready = true
  return el('div', { className: 'field' }, el('span', { className: 'label', textContent: t(name) }), chips, message)
}

function debitCard(page: BankPage): Node[] {
  const t = words(page)
  const limits = card(t('limitsTitle'), ...Object.entries(LIMITS).map(([name, choices]) => limit(page, name, choices)))
  return [plastic(page, 'debit'), controls(page, 'debit'), limits,
    card(t('cardStatement'), activity(page, page.account.entries.slice(0, 5)), el('a', { href: '#accounts', className: 'link', textContent: t('statement') })),
    blocking(page, 'debit')]
}

function creditCard(page: BankPage): Node[] {
  const t = words(page)
  const { account, pack, lang } = page
  const { credit } = pack.bank
  const pay = el('div', { className: 'card' }, el('h2', { textContent: t('payDue') }))
  if (account.creditDue > 0) {
    const [field, input] = amountInput(t('amountLabel'))
    input.value = String(account.creditDue)
    const error = el('p', { className: 'error' })
    error.setAttribute('role', 'alert')
    const review = button(t('reviewButton'), () => {
      const amount = Number(input.value)
      if (!amount || amount > account.creditDue) return void (error.textContent = t('badAmount'))
      confirmInside(page, pay, t('payDue'), [[t('amountLabel'), money.format(amount)]], { type: 'cardpay', amount })
    })
    review.id = 'card-pay-review'
    pay.append(field, error, review, note(page))
  } else pay.append(el('p', { className: 'paid', textContent: t('nothingDue') }))
  return [plastic(page, 'credit'),
    card(t('creditCard'), terms([[t('creditLimit'), money.format(credit.limit)], [t('availableCredit'), money.format(credit.limit - account.creditDue)],
      [t('outstanding'), money.format(account.creditDue)], [t('dueLabel'), credit.dueDate[lang]]],
      ['credit-limit', 'credit-available', 'credit-outstanding', 'credit-due-date'])),
    pay, card(t('cardStatement'), activity(page, credit.transactions)), controls(page, 'credit'), blocking(page, 'credit')]
}

function rewards(page: BankPage): Node[] {
  const t = words(page)
  const { account, pack } = page
  const boxes = pack.bank.rewards.map((reward) => {
    const box = el('div', { className: 'card' })
    const title = t('cashbackLabel').replace('{value}', money.format(reward.cash))
    const details: [string, string][] = [[t('pointsLabel'), String(reward.points)]]
    const redeem = button(t('redeemButton'), () => confirmInside(page, box, title, details, { type: 'redeem', reward: reward.id }, 'requestDone'))
    redeem.disabled = account.points < reward.points
    redeem.id = `redeem-${reward.id}`
    box.append(el('h2', { textContent: title }), terms(details), redeem)
    return box
  })
  return [card(t('yourPoints'), el('p', { id: 'points-figure', className: 'figure', textContent: String(account.points) })), ...boxes]
}

export function cards(page: BankPage): Node[] {
  const t = words(page)
  const view = page.section === 'credit' || page.section === 'rewards' ? page.section : ''
  const body = view === 'credit' ? creditCard(page) : view === 'rewards' ? rewards(page) : debitCard(page)
  return [innerTabs('cards', view, [['', t('debitCard')], ['credit', t('creditCard')], ['rewards', t('rewardsTab')]]),
    ...body,
    menu([['help', t('navHelp'), '#help'], ['shield', t('safetyTitle'), '#help/safety']]),
    offers(page),
    el('p', { className: 'secure' }, icon('shield'), el('span', { textContent: t('adSafetyText') })),
  ]
}
