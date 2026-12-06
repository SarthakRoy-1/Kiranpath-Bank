// Bills: every kind of biller, what is due, auto-pay and what has been paid.
import type { BankAction } from './account.ts'
import { chooser, confirmInside } from './bankMoney.ts'
import { button, finder, shortcut, words } from './bankUi.ts'
import type { BankPage } from './bankUi.ts'
import { BILL_GROUPS } from './journey.ts'
import type { Bank } from './journey.ts'
import { el } from './dom.ts'
import { card, money, terms } from './site.ts'

/** A switch that saves itself, and goes back if the bank says no. */
export function bankSwitch(page: BankPage, id: string, label: string, checked: boolean, change: (on: boolean) => BankAction, disabled = false): HTMLElement {
  const t = words(page)
  const input = el('input', { type: 'checkbox', id, className: 'switch', checked, disabled })
  const error = el('p', { className: 'error' })
  error.setAttribute('role', 'alert')
  input.onchange = async () => {
    input.disabled = true
    const refusal = await page.store.act(change(input.checked))
    input.disabled = false
    if (!refusal) return
    input.checked = !input.checked
    error.textContent = t(refusal)
  }
  return el('div', {}, el('div', { className: 'toggle-row' }, el('label', { htmlFor: id, textContent: label }), input), error)
}

function billCard(page: BankPage, bill: Bank['bills'][number]): HTMLElement {
  const t = words(page)
  const { account, lang } = page
  const box = el('div', { className: 'card' })
  const details: [string, string][] = [[t('dueLabel'), bill.due[lang]], [t('amountLabel'), money.format(bill.amount)]]
  box.append(el('h2', { textContent: bill.name[lang] }), terms(details, [`bill-${bill.id}-due`, `bill-${bill.id}-amount`]))
  if (account.paidBills.has(bill.id)) box.append(el('p', { className: 'paid', textContent: t('paidLabel') }))
  else {
    const pay = button(t('payButton'), () => confirmInside(page, box, bill.name[lang], details, { type: 'bill', bill: bill.id }))
    pay.id = `pay-${bill.id}`
    box.append(pay,
      bankSwitch(page, `auto-${bill.id}`, t('autopayLabel'), account.autopay.includes(bill.id), (on) => ({ type: 'autopay', bill: bill.id, on })))
  }
  return box
}

export function bills(page: BankPage): Node[] {
  const t = words(page)
  const { account, pack, lang, section } = page
  const chosen = pack.bank.bills.find((b) => b.id === section)
  const grid = el('div', { className: 'grid' })
  const search = finder(t('findBill'), pack.bank.bills, (b) => b.name[lang], (found) =>
    grid.replaceChildren(...(found.length
      ? found.map((b) => shortcut(b.icon, b.name[lang], `#bills/${b.id}`))
      : [el('p', { className: 'hint', textContent: t('nothingFound') })])))
  const due = el('div', { className: 'page-list' })
  const filter = chooser(['all', ...BILL_GROUPS], (g) => t(`group_${g}`), 0, (g) => {
    const shown = pack.bank.bills.filter((b) => b !== chosen && !account.paidBills.has(b.id) && (g === 'all' || b.group === g))
    due.replaceChildren(...(shown.length ? shown.map((b) => billCard(page, b)) : [el('p', { className: 'hint', textContent: t('noBills') })]))
  })
  const paid = pack.bank.bills.filter((b) => account.paidBills.has(b.id))
  const auto = pack.bank.bills.filter((b) => account.autopay.includes(b.id) && !account.paidBills.has(b.id))
  return [
    el('div', { className: 'banner' }, el('p', { textContent: t('billsBanner') })),
    ...(chosen ? [billCard(page, chosen)] : []),
    card(t('payCategories'), search, grid),
    card(t('autopayTitle'), auto.length
      ? terms(auto.map((b) => [`${b.name[lang]} · ${b.due[lang]}`, money.format(b.amount)]))
      : el('p', { className: 'hint', textContent: t('noAutopay') }), el('p', { className: 'hint', textContent: t('autopayNote') })),
    card(t('paidBills'), paid.length
      ? terms(paid.map((b) => [b.name[lang], money.format(b.amount)]))
      : el('p', { className: 'hint', textContent: t('noPaidBills') })),
    el('h2', { textContent: t('billsDue') }), filter, due,
  ]
}
