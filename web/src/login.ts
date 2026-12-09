// Sign in and create account. A copy with no server offers only the sample button. Sathi is not on these screens.
import { submit } from './authClient.ts'
import type { User } from './authClient.ts'
import { MAX_PASSWORD, normalizeEmail, passwordChecks, passwordScore, signupError } from './authRules.ts'
import type { Lang, Pack } from './journey.ts'
import { el } from './dom.ts'
import { icon } from './icons.ts'
import { logo } from './site.ts'

const STRENGTH = ['strengthNone', 'strengthWeak', 'strengthFair', 'strengthGood', 'strengthStrong']

let joining = false
/** What was typed in the sign-in box when no account was found; opens the sign-up form with it filled in. */
let typed = ''

/** The terms of the demo, opened from the sign-up form. */
function showTerms(t: Translate) {
  const box = el('dialog', { className: 'legal' })
  const close = el('button', { type: 'button', className: 'button', textContent: t('closeButton') })
  close.onclick = () => box.close()
  box.append(el('h2', { textContent: t('termsTitle') }), el('ol', {}, ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => el('li', { textContent: t(`terms${n}`) }))), close)
  box.onclose = () => box.remove()
  document.body.append(box)
  box.showModal()
}

type Translate = (key: string) => string

function box(id: string, label: string, props: Partial<HTMLInputElement>): { field: HTMLElement; input: HTMLInputElement } {
  const input = el('input', { id, required: true, ...props })
  return { field: el('div', { className: 'field' }, el('label', { htmlFor: id, textContent: label }), input), input }
}

/** A password box with a button that shows what was typed. */
function secret(t: Translate, id: string, label: string, autocomplete: 'current-password' | 'new-password') {
  const made = box(id, label, { type: 'password', autocomplete, maxLength: MAX_PASSWORD })
  const show = el('button', { type: 'button', className: 'link show', textContent: t('showPassword') })
  show.onclick = () => {
    const hidden = made.input.type === 'password'
    made.input.type = hidden ? 'text' : 'password'
    show.textContent = t(hidden ? 'hidePassword' : 'showPassword')
  }
  made.field.append(show)
  return made
}

function form(t: Translate, action: string, send: () => Promise<{ user: User } | { error: string }>, check: () => string | null,
  done: (user: User) => void, ...fields: HTMLElement[]): HTMLFormElement {
  const error = el('p', { id: 'auth-error', className: 'error' })
  error.setAttribute('role', 'alert')
  const button = el('button', { type: 'submit', className: 'button', textContent: t(action) })
  const node = el('form', { noValidate: true }, ...fields, error, button)
  node.onsubmit = async (event) => {
    event.preventDefault()
    const wrong = check()
    if (wrong) return void (error.textContent = t(wrong))
    error.textContent = ''
    button.disabled = true
    const result = await send()
    button.disabled = false
    if ('error' in result) return void (error.textContent = t(result.error))
    node.reset()
    done(result.user)
  }
  return node
}

function signInForm(t: Translate, done: (user: User) => void, noAccount: (typed: string) => void) {
  const who = box('login-id', t('identifierLabel'), { type: 'text', autocomplete: 'username', maxLength: 254 })
  const password = secret(t, 'login-password', t('passwordLabel'), 'current-password')
  return form(t, 'signInButton',
    async () => {
      const result = await submit('login', { identifier: who.input.value, password: password.input.value })
      // Nobody signed up with this email or number: the sign-up form opens with it filled in (never the password).
      if ('error' in result && result.error === 'noAccount') noAccount(who.input.value.trim())
      return result
    },
    () => (who.input.value.trim() && password.input.value ? null : 'loginFill'), done, who.field, password.field)
}

function signUpForm(t: Translate, done: (user: User) => void, typed = '') {
  const name = box('join-name', t('nameLabel'), { type: 'text', autocomplete: 'name', maxLength: 60 })
  const email = box('join-email', t('emailLabel'), { type: 'email', autocomplete: 'email', maxLength: 254 })
  const confirmEmail = box('join-email2', t('confirmEmailLabel'), { type: 'email', autocomplete: 'off', maxLength: 254 })
  const phone = box('join-phone', t('mobileLabel'), { type: 'tel', autocomplete: 'tel-national', maxLength: 16 })
  const password = secret(t, 'join-password', t('passwordLabel'), 'new-password')
  const confirmPassword = secret(t, 'join-password2', t('confirmPasswordLabel'), 'new-password')
  const consent = el('input', { type: 'checkbox', id: 'join-consent' })
  if (typed.includes('@')) email.input.value = typed
  else if (/^\+?[\d\s-]{10,16}$/.test(typed)) phone.input.value = typed

  const readTerms = el('button', { type: 'button', id: 'read-terms', className: 'link', textContent: t('termsLink') })
  readTerms.onclick = () => showTerms(t)

  const bars = [1, 2, 3, 4].map(() => el('i', {}))
  const meter = el('div', { className: 'strength' }, ...bars)
  meter.setAttribute('aria-hidden', 'true')
  const level = el('p', { className: 'hint' })
  level.setAttribute('aria-live', 'polite')
  const rules = Object.keys(passwordChecks('')).map((key) => el('li', {}, el('span', { className: 'off' }, icon('unchecked')), el('span', { className: 'on' }, icon('done')), el('span', { textContent: t(key) })))
  const emailMatch = el('p', { className: 'hint' })
  const passwordMatch = el('p', { className: 'hint' })
  const values = () => ({
    name: name.input.value, email: email.input.value, confirmEmail: confirmEmail.input.value, phone: phone.input.value,
    password: password.input.value, confirmPassword: confirmPassword.input.value, consent: consent.checked,
  })

  /** Redraws the meter, the checklist and the two "matches" lines as the user types. */
  const watch = () => {
    const typed = password.input.value
    const personal = [email.input.value.trim(), phone.input.value.replace(/\D/g, ''), ...name.input.value.split(' ')]
    const score = passwordScore(typed, personal)
    meter.dataset.score = String(score)
    bars.forEach((bar, i) => bar.classList.toggle('on', i < score))
    level.textContent = `${t('strengthLabel')}: ${t(STRENGTH[score])}`
    Object.values(passwordChecks(typed, personal)).forEach((met, i) => rules[i].classList.toggle('met', met))
    const match = (line: HTMLElement, again: string, same: boolean) => {
      line.textContent = again ? t(same ? 'matches' : 'noMatchYet') : ''
      line.classList.toggle('error', Boolean(again) && !same)
    }
    match(emailMatch, confirmEmail.input.value, normalizeEmail(confirmEmail.input.value) === normalizeEmail(email.input.value) && normalizeEmail(email.input.value) !== null)
    match(passwordMatch, confirmPassword.input.value, confirmPassword.input.value === typed)
  }

  password.field.append(meter, level, el('ul', { className: 'rules' }, ...rules))
  confirmEmail.field.append(emailMatch)
  confirmPassword.field.append(passwordMatch)
  const node = form(t, 'signUpButton', () => submit('signup', values()), () => signupError(values()), done,
    name.field, email.field, confirmEmail.field, phone.field, password.field, confirmPassword.field,
    el('div', { className: 'field' }, readTerms, el('div', { className: 'check' }, consent, el('label', { htmlFor: consent.id, textContent: t('consentLabel') }))))
  node.addEventListener('input', watch)
  watch()
  return node
}

export function loginScreen(pack: Pack, lang: Lang, options: { server: boolean; idle: boolean }, onDone: (user: User | null) => void): HTMLElement {
  const t = (key: string) => pack.ui[key]?.[lang] ?? pack.ui.authOffline[lang]
  const card = el('div', { className: 'card login' })
  const draw = () => {
    const notice = el('p', { className: 'hint', textContent: options.idle ? t('idleLoggedOut') : '' })
    notice.setAttribute('role', 'status')
    if (!options.server) {
      const enter = el('button', { type: 'button', id: 'sign-in', className: 'button', textContent: t('loginButton') })
      enter.onclick = () => onDone(null)
      card.replaceChildren(logo(), el('h1', { tabIndex: -1, textContent: t('loginTitle') }), notice, enter,
        el('p', { className: 'hint', textContent: t('loginNote') }))
      return
    }
    const other = el('button', { type: 'button', id: 'auth-switch', className: 'link', textContent: t(joining ? 'haveAccount' : 'noAccount') })
    other.onclick = () => {
      joining = !joining
      typed = ''
      draw()
      card.querySelector('input')?.focus()
    }
    card.replaceChildren(logo(), el('h1', { tabIndex: -1, textContent: t(joining ? 'signUpTitle' : 'signInTitle') }), notice,
      el('p', { className: 'hint', textContent: t('authNote') }), typed ? el('p', { className: 'hint', textContent: t('noAccountFound'), role: 'status' }) : '',
      joining ? signUpForm(t, onDone, typed) : signInForm(t, onDone, (said) => { joining = true; typed = said; draw(); card.querySelector('input')?.focus() }), other)
  }
  draw()
  // Shown beside the form where the screen is wide enough.
  const side = el('aside', { className: 'login-side' }, logo(), el('p', { className: 'login-brand', textContent: pack.app }),
    el('p', { textContent: t('tagline') }),
    el('ul', {}, ...[['voiceTitle', 'voiceText'], ['adDepositTitle', 'adDepositText'], ['adSafetyTitle', 'adSafetyText']]
      .map(([title, text]) => el('li', {}, el('strong', { textContent: t(title) }), el('span', { textContent: t(text) })))))
  return el('div', { className: 'page' }, side, card)
}
