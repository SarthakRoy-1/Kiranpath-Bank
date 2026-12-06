import './styles.css'
import { fieldError, findOffer, KFS_KEYS, limitMonths, limitText, loanLimit, maxLoan, rateFor, validatePack } from './journey.ts'
import type { Field, Lang, Pack } from './journey.ts'
import { el, STEP_DONE } from './dom.ts'
import { asciiDigits } from './sathi/numbers.ts'
import { mountSathi } from './sathi/widget.ts'
import { welcome } from './welcome.ts'
import { loanSummary, progress, safetyCard, scoreCard, siteFooter, topBar } from './site.ts'
import { bankHeader, bankPage, tabFrom, TAB_TITLES } from './bank.ts'
import type { BankPage } from './bank.ts'
import { openStore } from './bankStore.ts'
import type { Store } from './bankStore.ts'
import { sampleScore } from './score.ts'
import { loginScreen } from './login.ts'
import { signOut, whoAmI } from './authClient.ts'
import type { User } from './authClient.ts'
import { markIdle, takeIdle, watchIdle } from './idle.ts'

const app = document.querySelector<HTMLElement>('#app')!
const header = document.querySelector<HTMLElement>('#site-header')!
const footer = document.querySelector<HTMLElement>('#site-footer')!

// A made-up credit score, kept in the browser so it stays the same after a reload.
const score = sampleScore(() => localStorage)

// Everything the user enters stays in memory only.
let values: Record<string, string> = {}
let step = 0
let lang: Lang = 'en'
let pack: Pack
let store: Store
let sathi: ReturnType<typeof mountSathi> | undefined
/** The sample score's meter animates once per application. */
let scoreShown = false
/** Set while the signed loan is being recorded, so a second press cannot record it twice. */
let signing = false
/** Why the demo loan could not be recorded, as a ui key. */
let loanRefusal: string | null = null
/** Nothing behind the sign-in is drawn until it is passed. */
let signedIn = false
/** Whether there is a server with accounts, and who is signed in. */
let server = false
let user: User | null = null
/** What follows the sign-in: the walkthrough, or the pointer to Sathi. */
let afterSignIn = () => sathi?.invite()
const idleOut = takeIdle()

const t = (key: string) => pack.ui[key][lang]
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

function setValue(id: string, value: string) {
  // Changing the loan terms withdraws any consent already given for the old terms.
  if ((id === 'loan_amount' || id === 'tenure') && values[id] !== value) {
    delete values.mandate_consent
    delete values.kfs_consent
  }
  values[id] = value
  showSummary()
  showLimit()
}

/** Under the amount box: the most this income allows, or why the loan asked for is too much. */
function showLimit() {
  const slot = document.getElementById('loan_amount-limit')
  if (!slot) return
  const limit = loanLimit(pack, values)
  const income = Number(values.monthly_income)
  const months = limitMonths(pack, values)
  const existing = Number(values.existing_emi) || 0
  const most = income > 0 ? maxLoan(pack, income, months, existing) : 0
  const hint = t(existing > 0 ? 'maxHintEmi' : 'maxHint').replace('{max}', rupees.format(most)).replace('{months}', String(months))
  slot.textContent = limit ? limitText(pack, limit, lang, rupees.format) : most >= pack.terms.minAmount ? hint : ''
  slot.classList.toggle('error', limit !== null)
}

/** The loan card under the form follows the choices as they are made. */
function showSummary() {
  const summary = loanSummary(pack, lang, values)
  document.getElementById('summary-slot')?.replaceChildren(...(summary ? [summary] : []))
}

function go(next: number) {
  step = next
  render()
  window.scrollTo(0, 0)
  app.querySelector('h1')?.focus({ preventScroll: true })
}

async function submit() {
  const fields = pack.screens[step].fields
  let firstBad: HTMLElement | null = null
  for (const field of fields) {
    const key = fieldError(field, values[field.id] ?? '')
    const message = document.getElementById(`${field.id}-error`)
    if (!message) continue
    message.textContent = key ? t(key) : ''
    const control = document.getElementById(field.id)!
    control.setAttribute('aria-invalid', String(Boolean(key)))
    if (key) firstBad ??= control
  }
  const limit = loanLimit(pack, values)
  const place = limit && document.getElementById(`${limit.fieldId}-error`)
  if (place) {
    place.textContent = limitText(pack, limit, lang, rupees.format)
    firstBad ??= document.getElementById(limit.fieldId)
  }
  // A choice list is focused through its first button.
  if (firstBad) (firstBad.tagName === 'SELECT' ? (firstBad.nextElementSibling!.firstElementChild as HTMLElement) : firstBad).focus()
  else {
    // The last screen's button is the user's own e-sign, which Sathi can never press.
    if (step === pack.screens.length - 1) {
      if (signing) return
      signing = true
      loanRefusal = await store.act({ type: 'loan', amount: Number(values.loan_amount), months: Number(values.tenure), rate: pack.terms.interestRate })
      signing = false
    }
    go(step + 1)
  }
}

function control(field: Field): HTMLElement {
  const label = field.label[lang]
  const error = el('p', { id: `${field.id}-error`, className: 'error' })
  error.setAttribute('role', 'alert')

  if (field.type === 'button') return el('button', { id: field.id, type: 'submit', className: 'button', textContent: label })

  if (field.type === 'upload') return uploadControl(field, error)

  if (field.type === 'info') {
    return el('div', { className: 'field', id: field.id }, el('span', { textContent: label }), el('strong', { textContent: field.value ?? '' }))
  }

  let input: HTMLInputElement | HTMLSelectElement
  if (field.type === 'select') {
    const select = document.createElement('select')
    select.append(new Option(t('choose'), ''))
    for (const option of field.options!) select.append(new Option(option.label[lang], option.value))
    select.value = values[field.id] ?? ''
    input = select
  } else {
    const box = document.createElement('input')
    if (field.type === 'checkbox') {
      box.type = 'checkbox'
      box.checked = values[field.id] === 'yes'
    } else {
      Object.assign(box, { type: 'text', value: values[field.id] ?? '', autocomplete: 'off', maxLength: 80 })
      if (field.type === 'number' || field.id === 'otp') box.inputMode = 'numeric'
    }
    input = box
  }
  input.id = field.id
  input.setAttribute('aria-describedby', error.id)
  input.oninput = () => {
    // "20,000" typed with commas, or in Hindi digits, is still twenty thousand.
    if (field.type === 'number') input.value = asciiDigits(input.value).replace(/[^\d]/g, '')
    // A name has no numbers in it.
    if (field.id === 'name') input.value = input.value.replace(/\p{N}/gu, '')
    setValue(field.id, input instanceof HTMLInputElement && input.type === 'checkbox' ? (input.checked ? 'yes' : '') : input.value)
    // An old "required" message must not stay under a field that was just changed.
    error.textContent = ''
    input.removeAttribute('aria-invalid')
  }

  if (field.type === 'select') return choiceChips(field, input as HTMLSelectElement, error)

  const caption = el('label', { htmlFor: field.id, textContent: label })
  // No real OTP can be typed: the user taps for a made-up one.
  if (field.id === 'otp') (input as HTMLInputElement).readOnly = true
  const demoOtp = () => sampleButton(t('otpDemo'), () => {
    input.value = '123456'
    input.dispatchEvent(new Event('input'))
  })
  const note = field.id === 'otp' ? [demoOtp(), el('p', { className: 'hint', textContent: t('otpNote') })]
    : field.id === 'loan_amount' ? [el('p', { id: 'loan_amount-limit', className: 'hint' })] : []
  return field.type === 'checkbox'
    ? el('div', { className: 'field' }, el('div', { className: 'check' }, input, caption), error)
    : el('div', { className: 'field' }, caption, input, ...note, error)
}

/** A button only the user presses, filling a step with a made-up sample. */
function sampleButton(label: string, use: () => void): HTMLButtonElement {
  const button = el('button', { type: 'button', className: 'button secondary', textContent: label })
  button.onclick = () => {
    use()
    document.dispatchEvent(new Event(STEP_DONE))
  }
  return button
}

/** No document is asked for or read: the prototype only notes that its sample was chosen. */
function uploadControl(field: Field, error: HTMLElement): HTMLElement {
  const text = () => (values[field.id] ? t('sampleAdded') : field.label[lang])
  const button = sampleButton(text(), () => {
    setValue(field.id, 'attached')
    button.textContent = text()
    error.textContent = ''
  })
  button.id = field.id
  button.setAttribute('aria-describedby', error.id)
  return el('div', { className: 'field' }, button, el('p', { className: 'hint', textContent: t('sampleNote') }), error)
}

/** Tap targets for a choice. The hidden select stays the value that Sathi and the form read and write. */
function choiceChips(field: Field, select: HTMLSelectElement, error: HTMLElement): HTMLElement {
  select.hidden = true
  const name = el('span', { id: `${field.id}-label`, className: 'label', textContent: field.label[lang] })
  const chips = field.options!.map((option) => {
    const chip = el('button', { type: 'button', className: 'chip', textContent: option.label[lang] })
    chip.dataset.value = option.value
    chip.onclick = () => {
      select.value = option.value
      select.dispatchEvent(new Event('input'))
    }
    return chip
  })
  const mark = () => chips.forEach((chip) => chip.setAttribute('aria-pressed', String(chip.dataset.value === select.value)))
  mark()
  select.addEventListener('input', mark)
  const group = el('div', { className: 'chips' }, ...chips)
  group.setAttribute('role', 'group')
  group.setAttribute('aria-labelledby', name.id)
  group.setAttribute('aria-describedby', error.id)
  return el('div', { className: 'field' }, name, select, group, error)
}

function kfsTable(): HTMLElement {
  const offer = findOffer(pack, values.loan_amount, values.tenure)!
  const rows = KFS_KEYS.map((key) => {
    const shown = key === 'interestRate' || key === 'apr' ? `${offer.kfs[key]}%` : rupees.format(offer.kfs[key])
    return el('tr', {}, el('th', { scope: 'row', textContent: t(key) }), el('td', { textContent: shown }))
  })
  return el('table', { id: 'kfs_table' }, el('tbody', {}, ...rows))
}

function setLang(next: Lang) {
  lang = next
  render()
}

/** Shown at the top of every page. */
const prototypeTag = () => el('p', { className: 'prototype-tag', textContent: t('prototypeTag') })

function render() {
  document.documentElement.lang = lang
  document.body.classList.toggle('auth', !signedIn)
  if (!signedIn) {
    header.replaceChildren(prototypeTag())
    footer.replaceChildren(...siteFooter(pack, lang, server))
    app.replaceChildren(loginScreen(pack, lang, { server, idle: idleOut }, signIn))
    return
  }
  const screen = pack.screens[step]
  // The bank's pages are reachable before the application starts.
  const { tab, section } = step === 0 ? tabFrom(location.hash) : { tab: 'home' as const, section: '' }
  const back = step > 0 && screen ? () => go(step - 1) : null
  footer.replaceChildren(...siteFooter(pack, lang, store.saved))
  const heading = el('h1', { tabIndex: -1, textContent: !screen ? t('doneTitle') : step === 0 ? t('heroAmount').replace('{amount}', rupees.format(pack.terms.maxAmount)) : screen.title[lang] })
  // The bank pages have a bottom bar.
  document.body.classList.toggle('home', step === 0)
  if (step !== 0) {
    header.replaceChildren(prototypeTag(), topBar(pack, lang, back, (next) => {
      setLang(next)
      document.getElementById('lang')?.focus()
    }))
  }

  if (!screen) {
    const leave = (hash: string) => () => {
      scoreShown = false
      values = {}
      history.replaceState(null, '', location.pathname + location.search + hash)
      go(0)
    }
    const again = el('button', { type: 'button', className: 'button secondary', textContent: t('restart') })
    again.onclick = leave('')
    const see = el('button', { type: 'button', className: 'button', textContent: t('seeLoan') })
    see.onclick = leave('#loans/mine')
    app.replaceChildren(el('div', { className: 'page' }, el('div', { className: 'card finished' }, el('img', { src: '/3d/party.png', alt: '', width: 120, height: 120 }), heading, el('p', { textContent: t('doneText') }), el('p', { textContent: t(loanRefusal ?? 'loanListed') }), ...(loanRefusal ? [] : [see]), again)))
    sathi?.refresh()
    return
  }

  const form = el('form', { noValidate: true }, ...(screen.id === 'kfs' ? [kfsTable()] : []), ...screen.fields.map(control))
  form.onsubmit = (event) => {
    event.preventDefault()
    void submit()
  }
  const intro = el('p', { className: 'intro', textContent: screen.explain[lang] })

  if (step === 0) {
    if (tab !== 'home') heading.textContent = t(TAB_TITLES[tab])
    const askSathi = () => sathi?.applyLoan()
    const page: BankPage = { pack, lang, tab, section, heading, start: form, score, account: store.account, store, user, name: values.name || user?.name || '', askSathi, redraw: render, setLang }
    app.replaceChildren(...bankPage(page))
    // After the page, because some pages put the title in the header.
    header.replaceChildren(prototypeTag(), bankHeader(page))
  } else {
    // No figures while the details are being filled in; the last screen has the full table.
    const summary = screen.id === 'loan' || screen.id === 'kfs' ? [] : [el('div', { id: 'summary-slot' })]
    // The step after the loan details opens with the result: the score, the rate it earns and the instalment.
    const animate = screen.id === 'ekyc' && !scoreShown
    if (animate) scoreShown = true
    const result = screen.id === 'ekyc' ? [scoreCard(pack, lang, score, animate), ...summary] : []
    const main = el('div', { className: 'card' }, heading, intro, form)
    app.replaceChildren(el('div', { className: 'page' }, progress(pack, lang, step), ...result, main, ...(result.length ? [] : summary), safetyCard(pack, lang)))
    showSummary()
    showLimit()
  }
  sathi?.refresh()
}

/** Sathi is added only now, so it is never on the sign-in screen. */
async function signIn(who: User | null) {
  user = who
  store = await openStore(pack)
  signedIn = true
  // A new page starts at its top, at once.
  const showPage = () => {
    if (step !== 0) return
    render()
    window.scrollTo(0, 0)
    document.querySelector('h1')?.focus({ preventScroll: true })
    const { section } = tabFrom(location.hash)
    if (section) document.getElementById(section)?.scrollIntoView({ block: 'nearest' })
  }
  window.onhashchange = showPage
  /** The page is drawn before Sathi speaks about it, so it can light up a part of it. */
  const open = (page: string) => {
    history.pushState(null, '', page ? `#${page}` : location.pathname + location.search)
    showPage()
  }
  const bank = () => (step === 0 ? { account: store.account, away: tabFrom(location.hash).tab !== 'home' } : null)
  sathi = mountSathi({ pack, setLang, bank, open, screen: () => pack.screens[step], lang: () => lang, values: () => values, score: () => score })
  render()
  window.scrollTo(0, 0)
  watchIdle(async () => {
    markIdle()
    await signOut()
    history.replaceState(null, '', location.pathname)
    location.reload()
  })
  afterSignIn()
}

try {
  const response = await fetch('/journey.json')
  if (!response.ok) throw new Error(`journey.json returned ${response.status}`)
  pack = await response.json()
  const errors = validatePack(pack)
  if (errors.length) throw new Error(errors.join('; '))
  // Every figure on the screens and from Sathi is worked out at this borrower's rate.
  pack.terms.interestRate = rateFor(pack.terms, score)
  const session = await whoAmI()
  server = session.server
  // Still signed in from before a reload.
  if (session.user) await signIn(session.user)
  else render()
  welcome(pack, setLang, (next) => {
    if (signedIn) next()
    else afterSignIn = next
  }, () => sathi?.invite())
} catch (error) {
  console.error(error)
  app.replaceChildren(el('p', { className: 'error page', textContent: 'The loan journey could not be loaded. Please reload the page.' }))
}
