// The Sathi button, its floating voice toolbar and the dimmed layer behind it. It reads the host page only through `Host` and field ids.
import './widget.css'
import { LANGS } from '../journey.ts'
import type { Lang, Pack, Screen } from '../journey.ts'
import { el, STEP_DONE } from '../dom.ts'
import { icon } from '../icons.ts'
import { helpIntent, stepIntent } from './brain.ts'
import type { Intent } from './brain.ts'
import { perform } from './actions.ts'
import { score } from './match.ts'
import { isProtected } from './guard.ts'
import { createSession } from './session.ts'
import { bankAsk } from './bankVoice.ts'
import type { Account } from '../account.ts'
import type { Act, Context, Out } from './session.ts'
import { normalize } from './text.ts'
import { canListen, listen, speak, stopSpeaking } from './speech.ts'
import { makeDraggable } from './fab.ts'

export interface Host {
  pack: Pack
  screen(): Screen | undefined
  lang(): Lang
  values(): Record<string, string>
  score(): number
  setLang(lang: Lang): void
  /** The bank, while no application is open: the account, and whether a page other than home is shown. */
  bank(): { account: Account; away: boolean } | null
  /** Opens a bank page by what follows "#" in its address; empty is home. */
  open(page: string): void
}

type State = 'ready' | 'listening' | 'speaking' | 'paused'

export function mountSathi(host: Host): { refresh(): void; invite(): void; applyLoan(): void } {
  const t = (key: string) => host.pack.ui[key][host.lang()]
  let open = false
  let micOn = false
  let state: State = 'ready'
  let turn = 0 // Changes whenever pending speech or listening must be ignored.
  let undo: (() => void) | undefined
  let undoScreen: string | undefined
  const session = createSession(host.pack)
  let silences = 0
  /** The last thing asked, so it can be asked again. */
  let asked: Out = { say: '' }
  /** What Sathi was still saying when it was cut off, so it can carry on from there. */
  let left: Out | undefined
  /** The screen and language Sathi was closed on. */
  let closedOn = ''
  let minimized = false
  let shownFor = ''
  /** True once the user has asked about a new loan from the bank. Until then Sathi is the bank's helper. */
  let loan = false
  let shownScreen: string | undefined
  let cancelListening = () => {}

  const fab = el('button', { type: 'button', id: 'sathi-button', className: 'sathi-fab' })
  const status = el('strong', { id: 'sathi-state' })
  const close = el('button', { type: 'button', className: 'sathi-round sathi-close' }, icon('close'))
  const name = el('span', { className: 'sathi-name' })
  const languages = el('div', { id: 'sathi-languages', className: 'sathi-languages', hidden: true })
  const translate = el('button', { type: 'button', className: 'sathi-round' }, icon('languages'))
  translate.setAttribute('aria-controls', languages.id)
  /** Moving bars: red while Sathi talks, green while it listens. */
  const bars = () => {
    const node = el('span', { className: 'sathi-wave' }, ...Array.from({ length: 5 }, () => el('i')))
    node.setAttribute('aria-hidden', 'true')
    return node
  }
  const wave = bars()
  const heard = el('p', { className: 'sathi-heard' })
  const caption = el('p', { id: 'sathi-caption', className: 'sathi-caption' })
  caption.setAttribute('aria-live', 'polite')
  const note = el('p', { id: 'sathi-note', className: 'sathi-note' })
  note.setAttribute('role', 'status')
  const fallback = el('div', { id: 'sathi-fallback', className: 'sathi-fallback', hidden: true })
  const modes = el('div', { id: 'sathi-modes', className: 'sathi-choices', hidden: true })
  const confirm = el('div', { id: 'sathi-confirm', className: 'sathi-choices', hidden: true })
  const edit = el('div', { id: 'sathi-edit', className: 'sathi-choices', hidden: true })
  const undoButton = el('button', { type: 'button', id: 'sathi-undo', className: 'sathi-small', hidden: true })
  /** What Sathi has done, step by step, newest last. */
  const trail = el('ol', { className: 'sathi-trail', hidden: true })
  const shrink = el('button', { type: 'button', className: 'sathi-shrink' }, icon('minus'))
  const pill = el('button', { type: 'button', id: 'sathi-pill', className: 'sathi-pill', hidden: true })
  const mic = el('button', { type: 'button', id: 'sathi-mic', className: 'sathi-mic' }, icon('mic'))
  const input = el('input', { type: 'text', id: 'sathi-input', autocomplete: 'off', maxLength: 200 })
  const send = el('button', { type: 'submit', className: 'sathi-send' }, icon('send'))
  const form = el('form', {}, input, send)
  const privacy = el('p', { className: 'sathi-privacy' })
  const panel = el('section', { id: 'sathi-panel', className: 'sathi-panel', hidden: true },
    el('div', { className: 'sathi-bubble' },
      el('div', { className: 'sathi-head' }, el('div', { className: 'sathi-title' }, name, status), wave, shrink),
      trail, heard, caption, modes, confirm, edit, undoButton, note, fallback, privacy),
    languages,
    el('div', { className: 'sathi-bar' }, el('div', { className: 'sathi-field' }, form, mic), translate, close))
  panel.setAttribute('aria-label', 'Sathi')
  // Dims the page and takes stray taps, so nothing behind Sathi is pressed by accident.
  const scrim = el('div', { id: 'sathi-scrim', className: 'sathi-scrim', hidden: true })
  /** An arrow saying where to start, shown after the walkthrough until Sathi is first used. */
  const invite = el('button', { type: 'button', id: 'sathi-invite', className: 'sathi-invite', hidden: true })
  document.body.append(scrim, panel, pill, fab, invite)

  function placeInvite() {
    const at = fab.getBoundingClientRect()
    invite.style.right = `${Math.max(innerWidth - at.right, 8)}px`
    invite.style.bottom = `${innerHeight - at.top + 8}px`
  }

  const onOtp = () => document.activeElement?.id === 'otp'
  /** True on a bank page other than home, where there is nothing for Sathi to press. */
  const away = () => host.bank()?.away === true
  /** In the bank with no loan being talked about. */
  const helping = () => Boolean(host.bank()) && (away() || !loan)

  function setState(next: State) {
    state = next
    status.textContent = t(next)
    mic.setAttribute('aria-pressed', String(micOn))
    panel.dataset.state = pill.dataset.state = next
  }

  const block = (id: string) => {
    const control = document.getElementById(id)
    return control?.closest('.field') ?? control
  }

  /**
   * Everything under the dimmed layer ignores taps. Lifted above it: only a step that is the user's to press,
   * and on the OTP and upload screens the user's box and its button, so that step can be finished alone.
   */
  function allow() {
    document.querySelectorAll('.sathi-yours').forEach((node) => node.classList.remove('sathi-yours'))
    // While Sathi is folded away the page is the user's to use; buttons still need a spoken yes.
    // The bank stays usable: the buttons there are the user's.
    scrim.hidden = !open || minimized || helping()
    if (scrim.hidden) return
    const fields = host.screen()?.fields ?? []
    const pointed = document.querySelector('.sathi-highlight')
    const alone = fields.some((f) => f.id === 'otp' || (f.type === 'upload' && isProtected(f)))
    for (const field of fields) {
      const target = block(field.id)
      const mine = target === pointed && (session.mode === 'guide' || isProtected(field))
      if (mine || (alone && field.type !== 'info')) target?.classList.add('sathi-yours')
    }
  }

  function clearHighlight() {
    document.querySelector('.sathi-highlight')?.classList.remove('sathi-highlight')
    document.querySelector('.sathi-point')?.classList.remove('sathi-point')
  }

  /** An arrow on the control only the user may press, brought into view if asked. */
  function point(id: string, show: boolean) {
    const field = host.screen()?.fields.find((f) => f.id === id)
    const target = block(id)
    if (!field || !target || !isProtected(field) || field.type === 'info') return
    const control = (target.querySelector('.check, button') ?? target) as HTMLElement
    control.dataset.point = t('youTap')
    control.classList.add('sathi-point')
    if (show) scroll(control)
  }

  // A new screen jumps to its top after Sathi is told of it, so the scroll waits one frame.
  const scroll = (to: Element) => requestAnimationFrame(() =>
    to.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))

  function highlight(id: string) {
    const target = block(id)
    if (!target) return
    clearHighlight()
    target.classList.add('sathi-highlight')
    scroll(target)
  }

  /** Lights up part of a bank page, with the arrow if the button there is the user's. */
  function spot(name: string, mine = false) {
    const target = document.querySelector<HTMLElement>(`[data-sathi="${name}"]`)
    if (!target) return
    target.classList.add('sathi-highlight')
    // On home the page is dimmed, so the part pointed at is lifted above it.
    target.classList.add('sathi-yours')
    if (mine) {
      const control = target.querySelector<HTMLElement>('button, input') ?? target
      control.dataset.point = t('youTap')
      control.classList.add('sathi-point')
    }
    scroll(target)
  }

  function interrupt() {
    turn++
    cancelListening()
    stopSpeaking()
  }

  /** True while this screen needs a document that only the user can add. */
  const awaitingFile = () => session.mode !== null
    && (host.screen()?.fields ?? []).some((f) => f.type === 'upload' && !host.values()[f.id])

  /** Stays quiet, with the mic closed, until the document is there. */
  function waitForFile() {
    note.textContent = t('waitUpload')
    setState('paused')
  }

  /** Carries on from where Sathi was cut off, or puts the last question again. */
  function resume() {
    const out = left ?? asked
    if (out.say) void say(out, true)
    else hear()
  }

  function hear() {
    if (!open || !micOn) return setState('ready')
    if (onOtp()) return setState('paused')
    const mine = ++turn
    let answered = false
    // "Listening" is shown only once the mic is open, so early words are not lost.
    setState('ready')
    cancelListening = listen(
      host.lang(),
      (text) => {
        if (mine !== turn) return
        answered = true
        silences = 0
        handle(text)
      },
      (error) => {
        if (mine !== turn || answered) return
        if (error && error !== 'no-speech' && error !== 'aborted') {
          micOn = false
          note.textContent = t(error === 'not-allowed' ? 'micDenied' : 'micUnavailable')
          return setState('ready')
        }
        if (awaitingFile()) return waitForFile()
        // Nothing was heard: wait a little, then ask again, and after that leave it to the buttons.
        if (session.asking === 'yesno') note.textContent = t('sayYesNo')
        if (++silences >= 6) {
          micOn = false
          note.textContent = t('tapMic')
          fallback.hidden = session.waiting
          return setState('ready')
        }
        if (silences % 2 === 0 && asked.say) return void say({ ...asked, say: `${t('didNotHear')} ${asked.say}` }, true)
        setTimeout(() => mine === turn && hear(), 150)
      },
      () => mine === turn && setState('listening'),
    )
  }

  const context = (): Context => ({ screen: host.screen(), lang: host.lang(), values: host.values(), score: host.score() })

  /** Shows the buttons that match where the conversation is. */
  function showChoices() {
    modes.hidden = session.mode !== null || helping()
    confirm.hidden = session.asking !== 'yesno'
    edit.hidden = session.asking !== 'change'
    undoButton.hidden = !undo
  }

  async function say(out: Out, again = false) {
    // The mic is off while Sathi speaks, so it never hears itself.
    interrupt()
    const mine = turn
    if (!again) asked = { say: out.readback?.at(-1)?.text ?? out.say, highlight: out.readback ? undefined : out.highlight, point: out.point }
    left = out
    clearHighlight()
    if (out.highlight) highlight(out.highlight)
    const own = out.highlight ?? out.point
    if (own) point(own, Boolean(out.highlight))
    allow()
    if (out.spot) spot(out.spot, out.mine)
    if (out.failed) fallback.hidden = false
    showChoices()
    caption.textContent = out.say
    setState('speaking')
    let spoken = await speak(out.say, host.lang())
    const parts = out.readback ?? []
    for (const [i, part] of parts.entries()) {
      // Closing Sathi, pressing the mic or leaving the screen stops the reading.
      if (mine !== turn) return
      left = { say: part.text, highlight: part.fieldId, readback: parts.slice(i + 1), point: out.point }
      clearHighlight()
      if (part.fieldId) highlight(part.fieldId)
      // The page moves to the user's own step as Sathi starts telling them about it.
      else if (out.point) point(out.point, true)
      allow()
      caption.textContent = part.text
      // The pause keeps each box visible on a device with no voice.
      spoken = (await Promise.all([speak(part.text, host.lang()), new Promise((done) => setTimeout(done, 1200))]))[0]
    }
    if (mine !== turn) return
    left = undefined
    // The page stayed on what was being read out; now it moves to the user's step.
    if (out.point) point(out.point, true)
    if (!spoken) note.textContent = t('noVoice')
    if (awaitingFile()) waitForFile()
    else hear()
  }

  function respond(out: Out) {
    if (!out.failed) fallback.hidden = true
    if (!out.acts) return void say(out)
    interrupt()
    const screenId = host.screen()?.id
    const reversals: (() => void)[] = []
    undo = undefined
    showChoices()
    for (const act of out.acts) {
      const reverse = perform(act)
      if (reverse === null) return void say({ say: t('cancelled') })
      log(act)
      // A cancel cannot be undone, so its steps are not remembered.
      if (reverse && !act.restore) {
        reversals.push(reverse)
        // One undo takes back everything filled so far, newest first.
        undo = () => [...reversals].reverse().forEach((r) => r())
      }
    }
    // A new screen announces itself through refresh().
    if (host.screen()?.id !== screenId) return showChoices()
    const next = session.prompt(context())
    void say({ ...next, say: `${out.say} ${next.say}`.trim() })
  }

  /** Adds one finished action to the list in the window. */
  function log(act: Act) {
    const field = host.screen()?.fields.find((f) => f.id === act.fieldId)
      ?? host.pack.screens.flatMap((s) => s.fields).find((f) => f.id === act.fieldId)
    if (!field) return
    const verb = act.restore ? 'trailRestored' : act.action === 'next' ? 'trailPressed' : 'trailFilled'
    trail.append(el('li', {}, icon('check'), el('span', { textContent: t(verb).replace('{field}', () => field.label[host.lang()]) })))
    while (trail.children.length > 3) trail.firstElementChild!.remove()
    trail.hidden = false
  }

  /** Folds Sathi into a small pill, or opens it again. The conversation carries on either way. */
  function setMinimized(next: boolean) {
    minimized = next
    panel.hidden = next
    pill.hidden = !next
    document.body.classList.toggle('sathi-open', !next)
    allow()
    if (next) pill.focus()
    else shrink.focus()
  }

  function handle(text: string) {
    const screen = host.screen()
    if (!screen) return
    note.textContent = ''
    const bank = host.bank()
    const asked = bank && bankAsk(host.pack, host.lang(), bank.account, host.score(), text)
    // Digits are hidden on the identity screen, and with a secret, in case someone reads out an OTP.
    heard.textContent = `${t('heard')}: ${screen.id === 'ekyc' || (asked && asked.secret) ? text.replace(/\p{N}/gu, '•') : text}`
    if (undo && score(normalize(text), host.pack.commands.undo)) return undoLast()
    if (asked) {
      session.drop()
      loan = asked.apply === true
      if (asked.open !== undefined) host.open(asked.open)
      undo = undefined
      fallback.hidden = true
      // A new loan starts from home with the usual question.
      return void say(asked.apply ? session.enter(context()) : { say: asked.say, spot: asked.spot, mine: asked.mine })
    }
    // The loan conversation only works from home, where its button is, and only once a loan is asked for.
    const said = normalize(text)
    const { doMode, guideMode } = host.pack.commands
    if (bank && !bank.away && [doMode, guideMode, ...screen.fields.map((f) => f.phrases)].some((phrases) => score(said, phrases))) loan = true
    if (helping()) return void say({ say: t('bvHint') })
    respond(session.hear(text, context()))
  }

  function undoLast() {
    const reverse = undo
    undo = undefined
    reverse?.()
    const next = session.prompt(context())
    void say({ ...next, say: `${t('undone')} ${next.say}` })
  }

  function relabel() {
    fab.replaceChildren(icon('mic'), el('span', { textContent: t('sathiName') }))
    fab.setAttribute('aria-label', t('sathiOpen'))
    close.setAttribute('aria-label', t('sathiClose'))
    mic.setAttribute('aria-label', t('mic'))
    mic.hidden = !canListen()
    translate.setAttribute('aria-label', t('language'))
    translate.setAttribute('aria-expanded', String(!languages.hidden))
    name.textContent = `${t('sathiName')} · ${t('sathiRole')}`
    input.placeholder = t('typeLabel')
    input.setAttribute('aria-label', t('typeLabel'))
    send.setAttribute('aria-label', t('send'))
    languages.replaceChildren(...LANGS.map((code) => {
      const button = el('button', { type: 'button', textContent: host.pack.languages[code] })
      button.setAttribute('aria-pressed', String(code === host.lang()))
      button.onclick = () => {
        languages.hidden = true
        host.setLang(code)
      }
      return button
    }))
    privacy.textContent = t('privacy')
    shrink.setAttribute('aria-label', t('minimize'))
    invite.replaceChildren(el('span', { textContent: t('tapToStart') }), icon('back'))
    pill.replaceChildren(icon('mic'), bars(), el('span', { textContent: t('sathiName') }))
    pill.setAttribute('aria-label', t('expand'))
    undoButton.textContent = t('undo')
    const buttons = (list: [string, () => void][]) =>
      list.map(([key, run]) => {
        const button = el('button', { type: 'button', className: 'sathi-small', textContent: t(key) })
        button.onclick = run
        return button
      })
    const modeChoices: [string, () => void][] = [
      ['doIt', () => respond(session.choose('do', context()))],
      ['showMe', () => respond(session.choose('guide', context()))],
    ]
    modes.replaceChildren(...buttons(modeChoices))
    confirm.replaceChildren(...buttons([
      ['yes', () => respond(session.answer(true, context()))],
      ['no', () => respond(session.answer(false, context()))],
    ]))
    edit.replaceChildren(...buttons([
      ['changeButton', () => respond(session.change(context()))],
      ['cancelButton', () => respond(session.cancel(context()))],
    ]))
    const help = (make: () => Out) => () => {
      fallback.hidden = true
      void say(make())
    }
    const intent = (make: () => Intent) => help(() => {
      const { say: text, fieldId } = make()
      return { say: text, highlight: fieldId }
    })
    fallback.replaceChildren(...buttons([
      ...modeChoices,
      ['askStep', intent(() => stepIntent(host.pack, host.screen()!, host.lang(), host.values()))],
      ['askFees', help(() => ({ say: session.readTerms(context()) }))],
      ['askBank', intent(() => helpIntent(host.pack, host.lang()))],
    ]))
    status.textContent = t(state)
  }

  function setOpen(next: boolean) {
    interrupt()
    invite.hidden = true
    const here = `${host.screen()?.id}:${host.lang()}`
    if (!next) closedOn = here
    minimized = false
    pill.hidden = true
    trail.replaceChildren()
    trail.hidden = true
    open = next
    if (!open) loan = false
    micOn = next && canListen()
    silences = 0
    undo = undefined
    panel.hidden = !open
    fab.hidden = open
    document.body.classList.toggle('sathi-open', open)
    heard.textContent = caption.textContent = note.textContent = input.value = ''
    fallback.hidden = languages.hidden = true
    state = 'ready'
    relabel()
    if (!open) clearHighlight()
    allow()
    if (!open) return
    close.focus()
    if (!canListen()) note.textContent = t('micUnavailable')
    if (helping()) return void say({ say: `${t('greeting')} ${t('bvHint')}` })
    // Opened again on the same step, the conversation carries on instead of starting over.
    if (session.mode !== null && closedOn === here) return void say(left ?? session.prompt(context()))
    const out = session.enter(context())
    void say({ ...out, say: `${t('greeting')} ${out.say}` })
  }

  makeDraggable(fab, () => setOpen(true))
  shrink.onclick = () => setMinimized(true)
  pill.onclick = () => setMinimized(false)
  translate.onclick = () => {
    languages.hidden = !languages.hidden
    translate.setAttribute('aria-expanded', String(!languages.hidden))
  }
  close.onclick = () => {
    setOpen(false)
    fab.focus()
  }
  undoButton.onclick = undoLast
  mic.onclick = () => {
    // While waiting for a document the mic stays available for a question.
    const waiting = state === 'paused' && micOn && awaitingFile()
    interrupt()
    micOn = waiting || !micOn
    silences = 0
    note.textContent = ''
    if (waiting) return hear()
    if (micOn) return resume()
    note.textContent = t('tapMic')
    setState('ready')
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const text = input.value.trim()
    input.value = ''
    if (text) handle(text)
  }

  // After a step only the user may do (a sample, a consent tick), Sathi moves on, which also frees the next button.
  const moveOn = () => {
    if (!open || away()) return
    note.textContent = ''
    silences = 0
    void say(session.prompt(context()))
  }
  document.addEventListener(STEP_DONE, moveOn)
  document.addEventListener('change', (event) => (event.target as HTMLInputElement).type === 'checkbox' && moveOn())

  // Never listen while the user is entering the OTP.
  document.addEventListener('focusin', () => {
    if (!open || !onOtp()) return
    interrupt()
    caption.textContent = t('otpWarning')
    setState('paused')
    void speak(t('otpWarning'), host.lang())
  })
  document.addEventListener('focusout', (event) => {
    if (open && (event.target as HTMLElement).id === 'otp') setTimeout(() => state === 'paused' && hear())
  })

  fab.addEventListener('pointerdown', () => (invite.hidden = true))
  invite.onclick = () => setOpen(true)
  addEventListener('resize', () => !invite.hidden && placeInvite())
  // The bank's pages share one screen, so refresh() does not see these moves; the bubble would cover them.
  addEventListener('hashchange', () => (invite.hidden = true))

  return {
    /** The home page's "apply by speaking" button. */
    applyLoan() {
      loan = true
      // Starts afresh rather than finishing what was being said last time.
      closedOn = ''
      if (!open) return setOpen(true)
      if (minimized) setMinimized(false)
      allow()
      void say(session.enter(context()))
    },
    invite() {
      if (open) return
      invite.hidden = false
      placeInvite()
    },
    refresh() {
      const screen = host.screen()
      const key = `${screen?.id}:${host.lang()}`
      if (key === shownFor) return
      shownFor = key
      invite.hidden = true
      // Back in the bank from an application, the loan is no longer the subject.
      if (shownScreen !== undefined && shownScreen !== screen?.id && host.bank()) loan = false
      shownScreen = screen?.id
      relabel()
      allow()
      if (!open) return
      heard.textContent = note.textContent = ''
      fallback.hidden = true
      // Undo only reaches back within the same screen.
      if (screen?.id !== undoScreen) undo = undefined
      undoScreen = screen?.id
      void say(helping() ? { say: t('bvHint') } : session.enter(context()))
    },
  }
}
