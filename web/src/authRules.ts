// The sign-up rules, used by the page for the live meter and by the server, which has the last word.
export const MIN_PASSWORD = 10
export const MAX_PASSWORD = 128

/** Words found in the passwords people guess first. */
const COMMON = ['password', 'passw0rd', '123456', 'qwerty', 'welcome', 'admin', 'letmein', 'iloveyou', 'abc123', 'kiranpath', 'india123']

export interface SignupForm {
  name: string
  email: string
  confirmEmail: string
  phone: string
  password: string
  confirmPassword: string
  consent: boolean
}

export const normalizeEmail = (typed: string): string | null => {
  const email = typed.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null
}

/** An Indian mobile number as ten digits, or null. */
export const normalizePhone = (typed: string): string | null => {
  const digits = typed.replace(/[\s-]/g, '').replace(/^(\+91|0)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}

/** What a good password must have. `personal` holds details that must not appear in it. */
export function passwordChecks(password: string, personal: string[] = []) {
  const lower = password.toLowerCase()
  const own = personal.map((p) => p.toLowerCase().split('@')[0].replace(/\s/g, '')).filter((p) => p.length >= 4)
  return {
    ruleLength: password.length >= MIN_PASSWORD && password.length <= MAX_PASSWORD,
    ruleUpper: /[A-Z]/.test(password),
    ruleLower: /[a-z]/.test(password),
    ruleDigit: /\d/.test(password),
    ruleSymbol: /[^A-Za-z0-9\s]/.test(password),
    ruleGuess: password.length > 0 && ![...COMMON, ...own].some((word) => lower.includes(word)),
  }
}

/** 0 for nothing typed, up to 4. Only a password that meets every rule reaches 3 or 4. */
export function passwordScore(password: string, personal: string[] = []): number {
  if (!password) return 0
  const met = Object.values(passwordChecks(password, personal)).filter(Boolean).length
  if (met === 6) return password.length >= 14 ? 4 : 3
  return met >= 4 ? 2 : 1
}

export type SignupError = 'nameInvalid' | 'emailInvalid' | 'emailMismatch' | 'phoneInvalid' | 'passwordWeak' | 'passwordMismatch' | 'consentNeeded'

/** The ui string key for the first thing wrong, or null. `input` is untrusted. */
export function signupError(input: unknown): SignupError | null {
  const form = (input ?? {}) as Record<string, unknown>
  const text = (key: string) => (typeof form[key] === 'string' ? (form[key] as string) : '')
  if (!/^\p{L}[\p{L}\p{M} .'-]{1,59}$/u.test(text('name').trim())) return 'nameInvalid'
  const email = normalizeEmail(text('email'))
  if (!email) return 'emailInvalid'
  if (normalizeEmail(text('confirmEmail')) !== email) return 'emailMismatch'
  const phone = normalizePhone(text('phone'))
  if (!phone) return 'phoneInvalid'
  const checks = passwordChecks(text('password'), [email, phone, ...text('name').split(' ')])
  if (!Object.values(checks).every(Boolean)) return 'passwordWeak'
  if (text('confirmPassword') !== text('password')) return 'passwordMismatch'
  return form.consent === true ? null : 'consentNeeded'
}
