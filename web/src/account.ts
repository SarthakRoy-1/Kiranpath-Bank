// The sample bank account and its rules, used by the browser and the server. No money exists.
import { findOffer, outstanding, schedule } from './journey.ts'
import type { Bank, Lang, Loan, Pack, Text } from './journey.ts'

export const MAX_PAYMENT = 100000
export const MIN_DEPOSIT = 1000
export const MIN_MONTHLY = 100
/** So the demo database cannot be filled up. */
export const MAX_LOANS = 5

export interface Account {
  balance: number
  /** Newest first. */
  entries: { label: Text; date: Text; amount: number }[]
  paidBills: Set<string>
  deposits: { amount: number; months: number; maturity: number; recurring: boolean }[]
  /** Notifications the user has marked as read, and whether the home summary is folded away. */
  alertsRead: boolean
  summaryHidden: boolean
  /** Card switches the user has turned on, by name. */
  cardSwitches: Set<string>
  /** Cheque books and complaints asked for, oldest first. */
  requests: string[]
  /** Bills set to be paid on their due date. */
  autopay: string[]
  /** What is owed on the credit card, and reward points left. */
  creditDue: number
  points: number
  /** Cards blocked until a new one is asked for, and daily limits that were changed. */
  blocked: string[]
  limits: Record<string, number>
  /** Demo loans taken, oldest first. */
  loans: Loan[]
}

export const openAccount = (bank: Bank): Account => ({
  balance: bank.balance, entries: [...bank.transactions], paidBills: new Set(), deposits: [], cardSwitches: new Set(), requests: [], autopay: [], creditDue: bank.credit.due, points: bank.credit.points, blocked: [], limits: {}, loans: [], alertsRead: false, summaryHidden: false,
})

/** The ui string key saying why money cannot leave the account. */
export type Refusal = 'badAmount' | 'noFunds' | 'alreadyPaid' | 'badRequest' | 'alreadyAsked' | 'noPoints' | 'tooManyLoans' | 'loanClosed' | 'blockedText'

export function checkAmount(account: Account, amount: number, least = 1): Refusal | null {
  if (!Number.isInteger(amount) || amount < least || amount > MAX_PAYMENT) return 'badAmount'
  return amount > account.balance ? 'noFunds' : null
}

/** Takes money out and records it, or says why not and changes nothing. */
export function debit(account: Account, amount: number, label: Text, date: Text): Refusal | null {
  const refusal = checkAmount(account, amount)
  if (refusal) return refusal
  account.balance -= amount
  account.entries.unshift({ label, date, amount: -amount })
  return null
}

export function payBill(account: Account, bill: Bank['bills'][number], date: Text): Refusal | null {
  if (account.paidBills.has(bill.id)) return 'alreadyPaid'
  const refusal = debit(account, bill.amount, bill.name, date)
  if (!refusal) account.paidBills.add(bill.id)
  return refusal
}

/** What a fixed deposit is worth at the end, with interest added every three months. */
export const maturity = (amount: number, months: number, yearlyRate: number) => Math.round(amount * (1 + yearlyRate / 400) ** (months / 3))

export function openDeposit(account: Account, amount: number, plan: Bank['deposits'][number], label: Text, date: Text): Refusal | null {
  const refusal = checkAmount(account, amount, MIN_DEPOSIT) ?? debit(account, amount, label, date)
  if (!refusal) account.deposits.push({ amount, months: plan.months, maturity: maturity(amount, plan.months, plan.rate), recurring: false })
  return refusal
}

/** What the same amount paid in every month is worth at the end: each instalment earns for the months it stays. */
export const recurringMaturity = (monthly: number, months: number, yearlyRate: number) =>
  Math.round(Array.from({ length: months }, (_, i) => monthly * (1 + yearlyRate / 400) ** ((i + 1) / 3)).reduce((sum, value) => sum + value, 0))

/** Opens a recurring deposit by taking the first instalment. */
export function openRecurring(account: Account, monthly: number, plan: Bank['deposits'][number], label: Text, date: Text): Refusal | null {
  const refusal = checkAmount(account, monthly, MIN_MONTHLY) ?? debit(account, monthly, label, date)
  if (!refusal) account.deposits.push({ amount: monthly, months: plan.months, maturity: recurringMaturity(monthly, plan.months, plan.rate), recurring: true })
  return refusal
}

/**
 * Pays a demo loan out into the account. The rate must be one the pack offers, and every figure is worked out here.
 */
function takeLoan(account: Account, pack: Pack, amount: number, months: number, rate: number): Refusal | null {
  if (!pack.terms.rates.some((r) => r.interestRate === rate)) return 'badRequest'
  const offer = findOffer({ ...pack, terms: { ...pack.terms, interestRate: rate } }, String(amount), String(months))
  if (!offer) return 'badRequest'
  const id = (account.loans.at(-1)?.id ?? 0) + 1
  if (account.loans.length >= MAX_LOANS) {
    // The oldest finished loan makes room.
    const old = account.loans.findIndex((l) => l.closed)
    if (old < 0) return 'tooManyLoans'
    account.loans.splice(old, 1)
  }
  account.loans.push({ id, amount, months, rate, emi: offer.kfs.emi, paid: 0, closed: false })
  account.balance += offer.kfs.amountReceived
  account.entries.unshift({ label: pack.ui.loanEntry, date: pack.ui.today, amount: offer.kfs.amountReceived })
  return null
}

/** Pays the next instalment, or the whole of what is still owed. */
function repay(account: Account, pack: Pack, id: unknown, whole: boolean): Refusal | null {
  const loan = account.loans.find((l) => l.id === id)
  if (!loan) return 'badRequest'
  if (loan.closed) return 'loanClosed'
  // Not through debit(): a loan can be larger than the most one payment may send.
  const amount = whole ? outstanding(loan) : schedule(loan)[loan.paid].pay
  if (amount > account.balance) return 'noFunds'
  account.balance -= amount
  account.entries.unshift({ label: whole ? pack.ui.prepayEntry : pack.ui.emiEntry, date: pack.ui.today, amount: -amount })
  if (!whole) loan.paid++
  loan.closed = whole || loan.paid === loan.months
  return null
}

export const CARDS = ['debit', 'credit'] as const
export type CardKind = (typeof CARDS)[number]
export const CARD_SWITCHES = { debit: ['lockCard', 'onlinePayments', 'tapToPay'], credit: ['creditLock', 'creditOnline', 'creditTap'] }
/** The daily limits that can be chosen for the debit card. The middle one is the starting limit. */
export const LIMITS: Record<string, number[]> = { limitAtm: [5000, 10000, 25000], limitOnline: [10000, 25000, 50000], limitShop: [10000, 50000, 100000] }

/** What can be asked of the bank. Each can be asked once, so the demo database cannot be filled up. */
export const CHEQUE_BOOKS = ['cheque25', 'cheque50']
export const COMPLAINTS = ['complaintCard', 'complaintPayment', 'complaintApp']

/** The number shown for the request at this place in the list. */
export const reference = (index: number) => `KP-${1001 + index}`

/** The statement as a spreadsheet file. It says on its first line that it is not a bank's. */
export function statementCsv(pack: Pack, lang: Lang, account: Account): string {
  const row = (...cells: (string | number)[]) => cells.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')
  return [row(`${pack.app} - ${pack.ui.prototypeTag[lang]}`), row(pack.ui.dateLabel[lang], pack.ui.detailLabel[lang], pack.ui.amountLabel[lang]),
    ...account.entries.map((e) => row(e.date[lang], e.label[lang], e.amount))].join('\r\n')
}

/** Everything that can change the sample account. */
export type BankAction =
  | { type: 'transfer'; payee: string; amount: number }
  | { type: 'bill'; bill: string }
  | { type: 'deposit'; months: number; amount: number; recurring: boolean }
  | { type: 'switch'; name: string; on: boolean }
  | { type: 'request'; topic: string }
  | { type: 'autopay'; bill: string; on: boolean }
  | { type: 'cardpay'; amount: number }
  | { type: 'redeem'; reward: string }
  | { type: 'limit'; name: string; amount: number }
  | { type: 'block' | 'replace'; card: CardKind }
  | { type: 'loan'; amount: number; months: number; rate: number }
  | { type: 'emi' | 'prepay'; loan: number }

/**
 * Carries out one action, in the browser or on the server. `action` is untrusted: only ids and a number are
 * taken from it, and every name, label, rate and bill amount comes from the pack.
 */
export function applyAction(account: Account, pack: Pack, action: unknown): Refusal | null {
  const { type, payee, amount, bill, months, recurring, name, on, topic, reward, card, rate, loan } = (action ?? {}) as Record<string, unknown>
  const { bank, ui } = pack
  if (type === 'transfer') {
    const to = bank.payees.find((p) => p.id === payee)
    return to && typeof amount === 'number' ? debit(account, amount, to.name, ui.today) : 'badRequest'
  }
  if (type === 'bill') {
    const due = bank.bills.find((b) => b.id === bill)
    return due ? payBill(account, due, ui.today) : 'badRequest'
  }
  if (type === 'deposit') {
    const plan = bank.deposits.find((d) => d.months === months)
    if (!plan || typeof amount !== 'number' || typeof recurring !== 'boolean') return 'badRequest'
    return recurring ? openRecurring(account, amount, plan, ui.recurringEntry, ui.today) : openDeposit(account, amount, plan, ui.depositEntry, ui.today)
  }
  if (type === 'switch' && typeof name === 'string' && Object.values(CARD_SWITCHES).flat().includes(name) && typeof on === 'boolean') {
    if (account.blocked.includes(CARDS.find((c) => CARD_SWITCHES[c].includes(name))!)) return 'blockedText'
    if (on) account.cardSwitches.add(name)
    else account.cardSwitches.delete(name)
    return null
  }
  if (type === 'request' && typeof topic === 'string' && [...CHEQUE_BOOKS, ...COMPLAINTS].includes(topic)) {
    if (account.requests.includes(topic)) return 'alreadyAsked'
    account.requests.push(topic)
    return null
  }
  if (type === 'autopay' && typeof on === 'boolean' && bank.bills.some((b) => b.id === bill)) {
    account.autopay = account.autopay.filter((id) => id !== bill)
    if (on) account.autopay.push(bill as string)
    return null
  }
  if (type === 'cardpay' && typeof amount === 'number') {
    // No more than is owed.
    if (amount > account.creditDue) return 'badAmount'
    const refusal = debit(account, amount, ui.cardPayEntry, ui.today)
    if (!refusal) account.creditDue -= amount
    return refusal
  }
  if (type === 'redeem') {
    const chosen = bank.rewards.find((r) => r.id === reward)
    if (!chosen) return 'badRequest'
    if (account.points < chosen.points) return 'noPoints'
    account.points -= chosen.points
    account.balance += chosen.cash
    account.entries.unshift({ label: ui.rewardEntry, date: ui.today, amount: chosen.cash })
    return null
  }
  if (type === 'limit' && typeof name === 'string' && Object.hasOwn(LIMITS, name) && typeof amount === 'number' && LIMITS[name].includes(amount)) {
    if (account.blocked.includes('debit')) return 'blockedText'
    account.limits[name] = amount
    return null
  }
  if ((type === 'block' || type === 'replace') && CARDS.includes(card as CardKind)) {
    account.blocked = account.blocked.filter((c) => c !== card)
    if (type === 'block') account.blocked.push(card as string)
    return null
  }
  if (type === 'loan') {
    return typeof amount === 'number' && typeof months === 'number' && typeof rate === 'number' ? takeLoan(account, pack, amount, months, rate) : 'badRequest'
  }
  if (type === 'emi' || type === 'prepay') return repay(account, pack, loan, type === 'prepay')
  return 'badRequest'
}

/** The part of the account the server keeps, in a form that can be sent as JSON. */
export const accountState = ({ balance, entries, paidBills, deposits, cardSwitches, requests, autopay, creditDue, points, blocked, limits, loans }: Account) =>
  ({ balance, entries, paidBills: [...paidBills], deposits, cardSwitches: [...cardSwitches], requests: [...requests], autopay: [...autopay], creditDue, points, blocked: [...blocked], limits: { ...limits }, loans: loans.map((l) => ({ ...l })) })
export type AccountState = ReturnType<typeof accountState>

export function takeState(account: Account, state: AccountState) {
  Object.assign(account, state, { paidBills: new Set(state.paidBills), cardSwitches: new Set(state.cardSwitches) })
}
