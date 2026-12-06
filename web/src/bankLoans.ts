// Loans: what is offered, an instalment calculator, and the demo loans already taken with their repayments.
import { amountInput, chooser, confirmInside } from './bankMoney.ts'
import { button, innerTabs, more, words } from './bankUi.ts'
import type { BankPage } from './bankUi.ts'
import { findOffer, KFS_KEYS, outstanding, schedule } from './journey.ts'
import type { Loan } from './journey.ts'
import { el } from './dom.ts'
import { card, field, money, steps, terms } from './site.ts'

const monthsLabel = ({ pack, lang }: BankPage, value: number) => field(pack, 'tenure').options!.find((o) => o.value === String(value))!.label[lang]

function offered(page: BankPage): Node[] {
  const { pack } = page
  const t = words(page)
  const examples = pack.terms.examples.map((e) => findOffer(pack, String(e.amount), String(e.tenureMonths))!)
  const rates = pack.terms.rates.map((r) => r.interestRate)
  const periods = field(pack, 'tenure').options!.map((o) => Number(o.value))
  const footnote = t('rateNote')
    .replace('{low}', String(Math.min(...rates))).replace('{high}', String(Math.max(...rates)))
    .replace('{short}', String(Math.min(...periods))).replace('{long}', String(Math.max(...periods)))
  return [
    el('ul', { className: 'offers' }, ...examples.map((o) => el('li', { className: 'card' },
      el('div', {}, el('strong', { textContent: money.format(o.amount) }), el('span', { textContent: monthsLabel(page, o.tenureMonths) })),
      el('div', {}, el('strong', { textContent: money.format(o.kfs.emi) }), el('span', { textContent: t('perMonth') })),
      el('small', { textContent: `${t('apr')} ${o.kfs.apr}% · ${t('totalPayable')} ${money.format(o.kfs.totalPayable)}` })))),
    el('a', { id: 'loans-start', href: '#', className: 'button', textContent: t('start') }),
    card(t('simpleSteps'), steps([[t('stepTell'), t('stepTellText')], [t('stepCheck'), t('stepCheckText')], [t('stepSign'), t('stepSignText')]])),
    card(t('importantTitle'), el('div', {}, more(t('safetyTitle'), '#help/safety'), more(t('faqTitle'), '#help/questions'), more(t('docsTitle'), '#help/papers')),
      el('p', { className: 'hint', textContent: footnote })),
  ]
}

/** The same figures the application would give, at this customer's sample rate. */
function calculator(page: BankPage): Node[] {
  const { pack } = page
  const t = words(page)
  const periods = field(pack, 'tenure').options!.map((o) => Number(o.value))
  const [box, input] = amountInput(t('amountLabel'))
  input.value = String(pack.terms.examples[0].amount)
  const result = el('div', {})
  result.setAttribute('role', 'status')
  let months = periods[0]
  const work = () => {
    const offer = findOffer(pack, input.value, String(months))
    result.replaceChildren(offer
      ? terms(KFS_KEYS.map((key) => [t(key), key === 'interestRate' || key === 'apr' ? `${offer.kfs[key]}%` : money.format(offer.kfs[key])]))
      : el('p', { className: 'error', textContent: t('calcHint').replace('{min}', money.format(pack.terms.minAmount)).replace('{max}', money.format(pack.terms.maxAmount)) }))
  }
  input.addEventListener('input', work)
  const chips = chooser(periods, (m) => monthsLabel(page, m), 0, (m) => {
    months = m
    work()
  })
  return [card(t('calculator'), box, chips, result)]
}

function repayments(page: BankPage, loan: Loan): HTMLElement {
  const t = words(page)
  const row = (tag: 'th' | 'td', cells: (string | number)[]) => el('tr', {}, ...cells.map((c) => el(tag, { textContent: String(c) })))
  const rows = schedule(loan).map((r, i) => {
    const line = row('td', [i + 1, money.format(r.pay), money.format(r.interest), money.format(r.principal), money.format(r.left)])
    if (i < loan.paid) line.className = 'done'
    return line
  })
  return el('details', {}, el('summary', { className: 'link', textContent: t('scheduleTitle') }),
    el('div', { className: 'schedule' }, el('table', {},
      el('thead', {}, row('th', ['monthCol', 'instalmentCol', 'interestCol', 'principalCol', 'leftCol'].map(t))), el('tbody', {}, ...rows))),
    el('p', { className: 'hint', textContent: t('roundNote') }))
}

function loanCard(page: BankPage, loan: Loan): HTMLElement {
  const t = words(page)
  const box = el('div', { className: 'card' })
  const title = `${t('loanName')} LN-${1000 + loan.id}`
  const left = outstanding(loan)
  box.append(el('h2', { textContent: title }),
    el('p', { className: loan.closed ? 'paid' : 'hint', textContent: t(loan.closed ? 'loanDone' : 'loanRunning') }),
    terms([[t('loanAmount'), money.format(loan.amount)], [t('interestRate'), `${loan.rate}%`], [t('emi'), money.format(loan.emi)],
      [t('instalmentsPaid'), `${loan.paid} / ${loan.months}`], [t('outstanding'), money.format(left)]]))
  if (!loan.closed) {
    const next = schedule(loan)[loan.paid].pay
    box.append(
      button(t('payEmi'), () => confirmInside(page, box, t('payEmi'), [[t('amountLabel'), money.format(next)]], { type: 'emi', loan: loan.id })),
      button(t('prepayLoan'), () => confirmInside(page, box, t('prepayLoan'), [[t('amountLabel'), money.format(left)]], { type: 'prepay', loan: loan.id }), 'button secondary'),
      el('p', { className: 'hint', textContent: t('prepayNote') }))
  }
  box.append(repayments(page, loan))
  return box
}

export function loans(page: BankPage): Node[] {
  const t = words(page)
  const view = page.section === 'mine' || page.section === 'calculator' ? page.section : ''
  const taken = [...page.account.loans].reverse()
  const body = view === 'calculator' ? calculator(page)
    : view !== 'mine' ? offered(page)
      : [card(t('outstanding'), el('p', { id: 'loans-outstanding', className: 'figure', textContent: money.format(taken.reduce((sum, loan) => sum + outstanding(loan), 0)) })),
        ...(taken.length ? [el('div', { className: 'page-list' }, ...taken.map((loan) => loanCard(page, loan)))]
          : [el('p', { className: 'hint', textContent: t('noLoans') }), el('a', { href: '#', className: 'button', textContent: t('start') })])]
  return [innerTabs('loans', view, [['', t('loanOffers')], ['mine', t('myLoans')], ['calculator', t('calculator')]]), ...body]
}
