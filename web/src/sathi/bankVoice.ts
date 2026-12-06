// Sathi on the bank pages, with no keys: which page was asked for, and what to say there.
// It only reads the account. Nothing here can press, pay or change anything.
import { outstanding, schedule } from '../journey.ts'
import type { BANK_TOPICS, Lang, Pack } from '../journey.ts'
import type { Account } from '../account.ts'
import { score as matches } from './match.ts'
import { toWords } from './numbers.ts'
import { normalize } from './text.ts'

export interface BankReply {
  say: string
  /** The page to open, as it appears after "#"; empty for home. Missing means stay. */
  open?: string
  /** The part of the page to light up, by its data-sathi name. */
  spot?: string
  /** The spot holds a button only the user may press. */
  mine?: boolean
  /** Start the loan application's conversation from home. */
  apply?: boolean
  /** The words held a secret, so they are not shown back. */
  secret?: boolean
}

export function bankAsk(pack: Pack, lang: Lang, account: Account, creditScore: number, text: string): BankReply | null {
  const said = normalize(text)
  if (!said) return null
  const has = (topic: (typeof BANK_TOPICS)[number]) => matches(said, pack.bankVoice[topic]) > 0
  const t = (key: string, words: Record<string, string> = {}) => pack.ui[key][lang].replace(/\{(\w+)\}/g, (_, name) => words[name] ?? '')
  const money = (amount: number) => `${toWords(amount, lang)} ${t('rupees')}`
  const end = lang === 'en' ? '.' : '।'
  const named = <T extends { name: { hi: string; en: string } }>(list: T[]) => list.find((item) => matches(said, { hi: [item.name.hi], en: [item.name.en] }))

  /** A page, what is on it, and, if the words ask to do something there, the button that is the user's. */
  const at = (open: string, say: string, spot?: string, doing = has('doing')): BankReply =>
    spot && doing ? { open, say: `${say} ${t('bvYourPress')}`, spot, mine: true } : { open, say }

  if (has('secret')) return { say: t('bvSecret'), secret: true }
  if (has('apply')) return { open: '', say: '', apply: true }
  if (matches(said, pack.commands.help)) return { open: 'help', say: `${t('helpline')}: ${pack.helpline}${end}` }

  if (has('calculator')) return at('loans/calculator', t('bvCalculator'))
  if (has('myLoan')) {
    const running = account.loans.filter((l) => !l.closed)
    if (!running.length) return { open: 'loans/mine', say: t('bvNoLoan') }
    const next = schedule(running[0])[running[0].paid].pay
    return at('loans/mine', t('bvLoan', { count: toWords(running.length, lang), left: money(running.reduce((sum, l) => sum + outstanding(l), 0)), next: money(next) }), 'loan')
  }
  if (has('rates')) return { open: 'loans', say: t('bvRates') }

  const credit = has('creditCard')
  if (has('cardBlock')) return at(credit ? 'cards/credit' : 'cards', t('bvCards'), 'block', true)
  if (has('cardControls')) return at(credit ? 'cards/credit' : 'cards', t('bvCards'), has('limit') && !credit ? 'limits' : 'controls', true)
  if (has('rewards')) return at('cards/rewards', t('bvPoints', { points: String(account.points) }), 'redeem')
  if (credit) {
    const say = account.creditDue
      ? t('bvCreditDue', { amount: money(account.creditDue), date: pack.bank.credit.dueDate[lang] })
      : t('nothingDue')
    return at('cards/credit', say, account.creditDue ? 'cardpay' : undefined)
  }
  if (has('card')) return at('cards', t('bvCards'))

  if (has('recurring')) return at('deposits/rd', t('bvDeposits'), 'deposit')
  if (has('deposit')) {
    const total = account.deposits.reduce((sum, d) => sum + d.amount, 0)
    return at('deposits', total ? t('bvDepositTotal', { amount: money(total) }) : t('bvDeposits'), 'deposit')
  }

  const bill = named(pack.bank.bills)
  if (bill) {
    const paid = account.paidBills.has(bill.id)
    const say = `${t('bvBill', { name: bill.name[lang], amount: money(bill.amount), date: bill.due[lang] })}${paid ? ` ${t('bvPaid')}` : ''}`
    return at(`bills/${bill.id}`, say, paid ? undefined : 'bill')
  }
  if (has('bills')) {
    const due = pack.bank.bills.filter((b) => !account.paidBills.has(b.id))
    return at('bills', t('bvBills', { count: toWords(due.length, lang) }), due.length ? 'bill' : undefined)
  }

  if (has('services')) return at('services', t('bvServices'), has('complaint') ? 'complaint' : 'cheque')

  const payee = named(pack.bank.payees)
  if (payee || has('send')) return at(payee ? `pay/${payee.id}` : 'pay', t('bvSend'), 'send', true)

  if (has('statement')) {
    const last = account.entries[0]
    const say = last ? t(last.amount < 0 ? 'bvLastOut' : 'bvLastIn', { name: last.label[lang], amount: money(Math.abs(last.amount)) }) : t('bvStatement')
    return { open: 'accounts', say }
  }
  if (has('balance')) return { open: 'accounts', say: t('bvBalance', { amount: money(account.balance) }) }
  if (has('score')) return { open: 'score', say: t('bvScore', { score: String(creditScore) }) }
  if (has('alerts')) return { open: 'alerts', say: t('bvAlerts') }
  if (has('profile')) return { open: 'profile', say: t('bvProfile') }
  if (has('settings')) return { open: 'settings', say: t('bvSettings') }
  if (has('home')) return { open: '', say: t('bvHome') }
  if (has('loanWord')) return { open: '', say: '', apply: true }
  return null
}
