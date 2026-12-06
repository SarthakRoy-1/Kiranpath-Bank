// The journey pack contract shared by the bank screens and the Sathi widget.
import type { IconName } from './icons.ts'
export const LANGS = ['hi', 'en'] as const
export type Lang = (typeof LANGS)[number]
export type Text = Record<Lang, string>

export const ACTIONS = ['fill', 'select', 'scroll', 'next'] as const
const TYPES = ['text', 'number', 'select', 'checkbox', 'upload', 'button', 'info'] as const
export const KFS_KEYS = ['emi', 'interestRate', 'apr', 'processingFee', 'gst', 'amountReceived', 'totalPayable'] as const

export type Phrases = Record<Lang, string[]>
export const COMMANDS = ['step', 'fees', 'help', 'question', 'doMode', 'guideMode', 'undo', 'change', 'cancel', 'unsure', 'pause', 'spell', 'again', 'wait', 'explain'] as const
export const BANK_TOPICS = ['secret', 'apply', 'calculator', 'myLoan', 'rates', 'creditCard', 'card', 'cardBlock', 'cardControls', 'limit', 'rewards', 'recurring', 'deposit', 'bills', 'services', 'complaint', 'send', 'statement', 'balance', 'score', 'alerts', 'profile', 'settings', 'home', 'doing', 'loanWord'] as const

export interface Field {
  id: string
  selector: string
  type: (typeof TYPES)[number]
  protected: boolean
  actions: (typeof ACTIONS)[number][]
  label: Text
  explain: Text
  /** The question Sathi asks for this box, and how it says the answer back. */
  ask?: Text
  said?: Text
  options?: { value: string; label: Text; phrases?: Phrases }[]
  /** Words that come just before a spoken value, e.g. "my name is". */
  capture?: Phrases
  /** Whole replies that mean 0 when this field is asked. A field with these takes a number only when asked or named. */
  zero?: Phrases
  /** Words that mean 0 wherever they are said. */
  none?: Phrases
  phrases: Phrases
  min?: number
  max?: number
  pattern?: string
  value?: string
}

export interface Screen {
  id: string
  title: Text
  explain: Text
  fields: Field[]
}

export interface Offer {
  amount: number
  tenureMonths: number
  kfs: Record<(typeof KFS_KEYS)[number], number>
}

/** The lender's fixed pricing and lending limit. Every loan figure comes from these numbers. */
export interface Terms {
  /** Yearly rate by credit score, highest score first. The matching one becomes `interestRate`. */
  rates: { minScore: number; interestRate: number }[]
  /** Yearly interest rate in percent, charged monthly on the balance. */
  interestRate: number
  feePercent: number
  gstPercent: number
  /** The largest share of monthly income, in percent, that the instalment may take. */
  incomeShare: number
  minAmount: number
  maxAmount: number
  /** Loans shown on the home page. */
  examples: { amount: number; tenureMonths: number }[]
}

export const BILL_GROUPS = ['utility', 'telecom', 'home', 'finance', 'education', 'other'] as const
export type BillGroup = (typeof BILL_GROUPS)[number]

/** Made-up account details shown around the loan application. */
export interface Bank {
  holder: Text
  account: string
  mobile: string
  card: string
  balance: number
  transactions: { label: Text; date: Text; amount: number }[]
  deposits: { months: number; rate: number }[]
  payees: { id: string; name: Text }[]
  bills: { id: string; group: BillGroup; icon: IconName; name: Text; due: Text; amount: number }[]
  /** The made-up credit card, what its points can become, and the bank's own advertisements. */
  credit: { number: string; limit: number; due: number; dueDate: Text; points: number; transactions: { label: Text; date: Text; amount: number }[] }
  rewards: { id: string; points: number; cash: number }[]
  offers: { icon: IconName; title: Text; text: Text; href: string }[]
  /** Made-up, already masked profile details. */
  customerId: string
  email: string
  birth: string
  aadhaar: string
  pan: string
  alerts: { title: Text; body: Text }[]
}

export interface Pack {
  bank: Bank
  app: string
  helpline: string
  languages: Text
  ui: Record<string, Text>
  commands: Record<(typeof COMMANDS)[number], Phrases>
  /** What Sathi listens for on the bank pages, by topic. */
  bankVoice: Record<(typeof BANK_TOPICS)[number], Phrases>
  screens: Screen[]
  terms: Terms
}

/** Returns a list of problems; an empty list means the pack is safe to use. */
export function validatePack(pack: Pack): string[] {
  const errors: string[] = []
  const text = (value: Text | undefined, where: string) => {
    for (const lang of LANGS) if (!value?.[lang]?.trim()) errors.push(`${where}: missing ${lang} text`)
  }
  const phrases = (value: Phrases | undefined, where: string) => {
    for (const lang of LANGS) if (!value?.[lang]?.some((p) => p.trim())) errors.push(`${where}: missing ${lang} phrases`)
  }
  if (!pack?.screens?.length || !pack.terms || !pack.ui) return ['pack needs ui, screens and terms']

  for (const [key, value] of Object.entries(pack.ui)) text(value, `ui.${key}`)
  for (const key of COMMANDS) phrases(pack.commands?.[key], `commands.${key}`)
  for (const key of BANK_TOPICS) phrases(pack.bankVoice?.[key], `bankVoice.${key}`)
  const ids = new Set<string>()
  for (const screen of pack.screens) {
    text(screen.title, `${screen.id}.title`)
    text(screen.explain, `${screen.id}.explain`)
    if (screen.fields.filter((f) => f.type === 'button').length !== 1) errors.push(`${screen.id}: needs exactly one button`)
    for (const field of screen.fields) {
      if (ids.has(field.id)) errors.push(`${field.id}: duplicate id`)
      ids.add(field.id)
      if (field.selector !== `#${field.id}`) errors.push(`${field.id}: selector must be #${field.id}`)
      if (!TYPES.includes(field.type)) errors.push(`${field.id}: unknown type`)
      if (field.actions.some((a) => !ACTIONS.includes(a))) errors.push(`${field.id}: unknown action`)
      if (field.protected !== false && field.actions.length) errors.push(`${field.id}: protected fields cannot have actions`)
      text(field.label, `${field.id}.label`)
      text(field.explain, `${field.id}.explain`)
      phrases(field.phrases, field.id)
      if (field.type === 'select' && !field.options?.length) errors.push(`${field.id}: needs options`)
      for (const option of field.options ?? []) text(option.label, `${field.id}.${option.value}`)
    }
  }

  text(pack.bank?.holder, 'bank.holder')
  for (const [i, entry] of (pack.bank?.transactions ?? []).entries()) {
    text(entry.label, `bank.transactions.${i}.label`)
    text(entry.date, `bank.transactions.${i}.date`)
  }

  for (const [i, payee] of (pack.bank?.payees ?? []).entries()) text(payee.name, `bank.payees.${i}`)
  for (const [i, bill] of (pack.bank?.bills ?? []).entries()) {
    text(bill.name, `bank.bills.${i}.name`)
    text(bill.due, `bank.bills.${i}.due`)
    if (!BILL_GROUPS.includes(bill.group)) errors.push(`bank.bills.${i}.group is unknown`)
  }
  for (const [i, alert] of (pack.bank?.alerts ?? []).entries()) {
    text(alert.title, `bank.alerts.${i}.title`)
    text(alert.body, `bank.alerts.${i}.body`)
  }

  const { examples, rates, ...numbers } = pack.terms
  if (!rates?.length || rates.some((r) => !(r.interestRate > 0)) || rates.at(-1)!.minScore !== 0
    || rates.some((r, i) => i > 0 && r.minScore >= rates[i - 1].minScore)) errors.push('terms.rates: need rates from the highest score down to 0')
  for (const [key, value] of Object.entries(numbers)) if (!(value > 0)) errors.push(`terms.${key}: must be above zero`)
  if (!tenures(pack).length) errors.push('tenure: needs month options')
  for (const { amount, tenureMonths } of examples ?? [])
    if (!findOffer(pack, String(amount), String(tenureMonths))) errors.push(`example ${amount} over ${tenureMonths} months is not offered`)
  return errors
}

/** The yearly interest rate a credit score earns. */
export const rateFor = (terms: Terms, score: number) => terms.rates.find((r) => score >= r.minScore)!.interestRate

const tenures = (pack: Pack) =>
  pack.screens.flatMap((s) => s.fields).find((f) => f.id === 'tenure')?.options?.map((o) => Number(o.value)) ?? []

/** The monthly instalment before rounding. */
const instalment = (amount: number, months: number, rate: number) => (amount * rate) / (1 - (1 + rate) ** -months)

/** The key facts for any allowed amount and period, or undefined when either is not offered. */
export function findOffer(pack: Pack, amount: string, tenure: string): Offer | undefined {
  const { interestRate, feePercent, gstPercent, minAmount, maxAmount } = pack.terms
  const principal = Number(amount)
  const months = Number(tenure)
  if (!Number.isInteger(principal) || principal < minAmount || principal > maxAmount || !tenures(pack).includes(months)) return undefined
  const emi = Math.round(instalment(principal, months, interestRate / 1200))
  const processingFee = Math.round((principal * feePercent) / 100)
  const gst = Math.round((processingFee * gstPercent) / 100)
  const amountReceived = principal - processingFee - gst
  // The APR is the monthly rate that repays what is actually received, found by halving the range.
  let low = 0
  let high = 1
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2
    if (instalment(amountReceived, months, mid) > emi) high = mid
    else low = mid
  }
  const apr = Math.round(low * 12000) / 10
  return { amount: principal, tenureMonths: months, kfs: { emi, interestRate, apr, processingFee, gst, amountReceived, totalPayable: emi * months } }
}

/** A demo loan that has been taken. The rate and instalment are kept as they were on that day. */
export interface Loan {
  id: number
  amount: number
  months: number
  rate: number
  emi: number
  /** Instalments paid so far. */
  paid: number
  closed: boolean
}

/** Month by month on the reducing balance. The last instalment clears whatever rounding has left. */
export function schedule({ amount, months, rate, emi }: Loan) {
  let left = amount
  return Array.from({ length: months }, (_, i) => {
    const interest = Math.round((left * rate) / 1200)
    const principal = i === months - 1 ? left : Math.min(left, emi - interest)
    left -= principal
    return { pay: principal + interest, interest, principal, left }
  })
}

/** The principal still owed. */
export const outstanding = (loan: Loan) => (loan.closed ? 0 : loan.paid ? schedule(loan)[loan.paid - 1].left : loan.amount)

/** The most that may be lent on this income over these months, after current EMIs, in whole hundreds. */
export function maxLoan(pack: Pack, income: number, months: number, existing = 0): number {
  const { interestRate, incomeShare, maxAmount } = pack.terms
  const rate = interestRate / 1200
  const room = Math.max(0, (income * incomeShare) / 100 - existing)
  return Math.min(maxAmount, Math.floor(room / instalment(1, months, rate) / 100) * 100)
}

export interface Limit {
  /** The box to change. */
  fieldId: 'loan_amount' | 'tenure' | 'monthly_income' | 'existing_emi'
  key: 'overLimit' | 'overLimitMonths' | 'underMinimum' | 'incomeTooLow' | 'noRoom'
  /** The amount named in the message. */
  amount: number
  months: number
}

/** The chosen period, or the longest one while none is chosen. */
export const limitMonths = (pack: Pack, values: Record<string, string>) =>
  tenures(pack).includes(Number(values.tenure)) ? Number(values.tenure) : Math.max(...tenures(pack))

/** Why the loan asked for cannot be given on this income, or null. Boxes still empty are not judged. */
export function loanLimit(pack: Pack, values: Record<string, string>): Limit | null {
  const income = Number(values.monthly_income)
  const amount = Number(values.loan_amount)
  const months = limitMonths(pack, values)
  const longest = Math.max(...tenures(pack))
  const { minAmount } = pack.terms
  const existing = Number(values.existing_emi) || 0
  const most = (over: number) => maxLoan(pack, income, over, existing)
  if (income > 0 && most(longest) < minAmount)
    return maxLoan(pack, income, longest) < minAmount
      ? { fieldId: 'monthly_income', key: 'incomeTooLow', amount: minAmount, months: longest }
      : { fieldId: 'existing_emi', key: 'noRoom', amount: minAmount, months: longest }
  if (!(amount > 0)) return null
  if (amount < minAmount) return { fieldId: 'loan_amount', key: 'underMinimum', amount: minAmount, months }
  if (amount > pack.terms.maxAmount) return { fieldId: 'loan_amount', key: 'overLimit', amount: income > 0 ? most(months) : pack.terms.maxAmount, months }
  if (!(income > 0) || amount <= most(months)) return null
  // A longer period may allow it; then the period is the thing to change.
  return amount <= most(longest)
    ? { fieldId: 'tenure', key: 'overLimitMonths', amount: most(months), months }
    : { fieldId: 'loan_amount', key: 'overLimit', amount: most(longest), months: longest }
}

export const limitText = (pack: Pack, limit: Limit, lang: Lang, money: (amount: number) => string) =>
  pack.ui[limit.key][lang].replace('{max}', money(limit.amount)).replace('{months}', String(limit.months))

/** Returns the ui string key describing why a value is not acceptable, or null. */
export function fieldError(field: Field, value: string): 'required' | 'invalid' | null {
  if (field.type === 'button' || field.type === 'info') return null
  const v = value.trim()
  if (!v) return 'required'
  if (field.type === 'checkbox') return v === 'yes' ? null : 'required'
  if (field.type === 'select') return field.options?.some((o) => o.value === v) ? null : 'invalid'
  if (field.type === 'number') {
    const n = Number(v)
    return Number.isInteger(n) && n >= (field.min ?? 0) && n <= (field.max ?? Infinity) ? null : 'invalid'
  }
  if (field.pattern && !new RegExp(`^(?:${field.pattern})$`, 'u').test(v)) return 'invalid'
  return v.length > 80 ? 'invalid' : null
}
