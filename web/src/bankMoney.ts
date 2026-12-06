// The money pages: statement, send money and deposits. Bills and cards have their own files.
import { checkAmount, maturity, MIN_DEPOSIT, MIN_MONTHLY, recurringMaturity, statementCsv } from './account.ts'
import type { BankAction } from './account.ts'
import { activity, button, carousel, finder, innerTabs, shortcut, tile, words } from './bankUi.ts'
import type { BankPage } from './bankUi.ts'
import { el } from './dom.ts'
import { card, money, terms } from './site.ts'

export const note = (page: BankPage) => el('p', { className: 'hint', textContent: words(page)('noMoney') })

/** Asks before anything leaves the account, then shows a receipt. Nothing changes until "Confirm". */
export function confirmInside(page: BankPage, box: HTMLElement, question: string, details: [string, string][], action: BankAction, doneTitle = 'paymentDone') {
  const t = words(page)
  const confirm = button(t('confirmButton'), async () => {
    // One press, one payment: the button stays off while the bank answers.
    confirm.disabled = true
    const refusal = await page.store.act(action)
    if (refusal) return box.replaceChildren(el('p', { className: 'error', textContent: t(refusal) }), button(t('back'), page.redraw))
    box.replaceChildren(el('h2', { textContent: t(doneTitle) }), terms(details), note(page), button(t('doneButton'), page.redraw))
  })
  box.replaceChildren(el('h2', { textContent: question }), terms(details), note(page), confirm, button(t('cancelButtonShort'), page.redraw, 'button secondary'))
  box.scrollIntoView({ block: 'nearest' })
}

/** A box for a whole number of rupees. */
export function amountInput(label: string): [HTMLElement, HTMLInputElement] {
  const input = el('input', { type: 'text', id: 'bank-amount', inputMode: 'numeric', autocomplete: 'off', maxLength: 6 })
  input.oninput = () => (input.value = input.value.replace(/\D/g, ''))
  return [el('div', { className: 'field' }, el('label', { htmlFor: input.id, textContent: label }), input), input]
}

/** Tap targets for picking one thing. */
export function chooser<T>(items: T[], name: (item: T) => string, start: number, picked: (item: T) => void): HTMLElement {
  const chips = items.map((item) => button(name(item), () => mark(item), 'chip'))
  const mark = (item: T) => {
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(items[i] === item)))
    picked(item)
  }
  mark(items[start])
  return el('div', { className: 'chips' }, ...chips)
}

export function accounts(page: BankPage): Node[] {
  const t = words(page)
  const { account, pack } = page
  const list = el('div', {})
  const filters: [string, (amount: number) => boolean][] = [['filterAll', () => true], ['filterIn', (a) => a > 0], ['filterOut', (a) => a < 0]]
  const pick = chooser(filters, ([key]) => t(key), 0, ([, keep]) => list.replaceChildren(activity(page, account.entries.filter((e) => keep(e.amount)))))
  return [card(t('savings'), el('p', { id: 'balance-figure', className: 'figure', textContent: money.format(account.balance) }),
    el('p', { className: 'hint', textContent: `${pack.bank.account} · ${t('sampleData')}` })),
    card(t('statement'), pick, list, button(t('downloadStatement'), () => {
      // The mark at the start lets spreadsheet programs read Hindi.
      const file = URL.createObjectURL(new Blob(['\ufeff' + statementCsv(pack, page.lang, account)], { type: 'text/csv' }))
      el('a', { href: file, download: 'kiranpath-prototype-statement.csv' }).click()
      setTimeout(() => URL.revokeObjectURL(file), 1000)
    }, 'button secondary'))]
}

/** Only saved sample payees can be chosen: there is no box for an account, UPI or mobile number. */
export function pay(page: BankPage): Node[] {
  const t = words(page)
  const { account, pack, lang, section } = page
  const box = el('div', { className: 'card' })
  let payee = pack.bank.payees.find((p) => p.id === section) ?? pack.bank.payees[0]
  const who = el('div', {})
  const search = finder(t('findPayee'), pack.bank.payees, (p) => p.name[lang], (found) => {
    if (found.length) who.replaceChildren(chooser(found, (p) => p.name[lang], Math.max(0, found.indexOf(payee)), (p) => (payee = p)))
    else who.replaceChildren(el('p', { className: 'hint', textContent: t('nothingFound') }))
  })
  const [field, input] = amountInput(t('amountLabel'))
  const error = el('p', { className: 'error' })
  error.setAttribute('role', 'alert')
  const next = button(t('reviewButton'), () => {
    const amount = Number(input.value)
    // A search that matches nobody must not send to the payee picked before it.
    const refusal = who.querySelector('.chips') ? checkAmount(account, amount) : 'nothingFound'
    if (refusal) return void (error.textContent = t(refusal))
    const chosen = payee
    confirmInside(page, box, t('sendTitle'), [[t('payTo'), chosen.name[lang]], [t('amountLabel'), money.format(amount)]],
      { type: 'transfer', payee: chosen.id, amount })
  })
  next.id = 'send-review'
  box.append(el('h2', { textContent: t('payTo') }), search, who, field, error, next, note(page))
  return [box,
    el('div', { className: 'tiles' }, shortcut('bank', t('statement'), '#accounts'), shortcut('receipt', t('navBills'), '#bills')),
    card(t('balanceLabel'), el('p', { id: 'send-balance', className: 'figure', textContent: money.format(account.balance) }))]
}

export function deposits(page: BankPage): Node[] {
  const t = words(page)
  const { account, pack, section } = page
  const recurring = section === 'rd'
  const months = (value: number) => t('monthsLabel').replace('{months}', String(value))
  const least = recurring ? MIN_MONTHLY : MIN_DEPOSIT
  const worth = recurring ? recurringMaturity : maturity
  const box = el('div', { className: 'card' })
  const [field, input] = amountInput(t(recurring ? 'monthlyAmount' : 'amountLabel'))
  const result = el('p', { className: 'hint' })
  result.setAttribute('aria-live', 'polite')
  let plan = pack.bank.deposits[1]
  const show = () => {
    const amount = Number(input.value)
    result.textContent = amount >= least
      ? t('maturityLabel').replace('{value}', money.format(worth(amount, plan.months, plan.rate)))
      : t('minDeposit').replace('{value}', money.format(least))
  }
  const period = chooser(pack.bank.deposits, (d) => `${months(d.months)} · ${d.rate}%`, 1, (d) => {
    plan = d
    show()
  })
  input.addEventListener('input', show)
  const title = t(recurring ? 'openRecurring' : 'openDeposit')
  const open = button(title, () => {
    const amount = Number(input.value)
    const refusal = checkAmount(account, amount, least)
    if (refusal) return void (result.textContent = t(refusal))
    confirmInside(page, box, title, [[t(recurring ? 'monthlyAmount' : 'amountLabel'), money.format(amount)], [months(plan.months), `${plan.rate}%`]],
      { type: 'deposit', months: plan.months, amount, recurring })
  })
  open.id = 'deposit-open'
  box.append(el('h2', { textContent: t('depositRates') }), period, field, result, open, note(page))
  const total = account.deposits.reduce((sum, d) => sum + d.amount, 0)
  const mine = card(t('yourDeposits'), el('p', { id: 'deposits-total', className: 'figure', textContent: money.format(total) }), ...(account.deposits.length
    ? [terms(account.deposits.map((d) => [`${t(d.recurring ? 'recurringEntry' : 'depositEntry')} · ${money.format(d.amount)} · ${months(d.months)}`, money.format(d.maturity)]))]
    : []))
  return [innerTabs('deposits', recurring ? 'rd' : '', [['', t('depositEntry')], ['rd', t('recurringEntry')]]), box, mine,
    carousel(pack.bank.deposits.map((d, i) => tile((['violet', 'sky', 'gold'] as const)[i % 3], 'wallet', `${d.rate}%`,
      `${t(recurring ? 'recurringEntry' : 'depositEntry')} · ${months(d.months)}`, t('sampleData'), recurring ? '#deposits/rd' : '#deposits')))]
}
