// The conversation: which mode, what was asked, and what is waiting for a "yes". No page access here.
import { fieldError, findOffer, KFS_KEYS, limitText, loanLimit } from '../journey.ts'
import type { Field, Lang, Limit, Offer, Pack, Screen } from '../journey.ts'
import { feesIntent, understand } from './brain.ts'
import { captureAll } from './statement.ts'
import { saysZero } from './capture.ts'
import { parseReply } from './confirm.ts'
import { plain } from './plain.ts'
import { spelled } from './spell.ts'
import { guard, isProtected } from './guard.ts'
import type { Action, Mode, Verdict } from './guard.ts'
import { score } from './match.ts'
import { parseAmount, toWords } from './numbers.ts'
import { normalize } from './text.ts'

export interface Context {
  screen: Screen | undefined
  lang: Lang
  values: Record<string, string>
  /** The sample credit score shown on the page. */
  score?: number
}

/**
 * A change for the page. Ordinary form answers are written as they are given; a button is only ever
 * pressed by `answer(true)`.
 */
export interface Act {
  fieldId: string
  action: Action
  value?: string
  /** Puts a box back as it was when the form is cancelled. */
  restore?: boolean
}

export interface Out {
  say: string
  highlight?: string
  /** A box to put the arrow on without scrolling to it. */
  point?: string
  acts?: Act[]
  /** Said after `say`, one part at a time, each with its own box lit up. */
  readback?: { fieldId?: string; text: string }[]
  /** A part of a bank page to light up, by its data-sathi name; `mine` marks a button only the user may press. */
  spot?: string
  mine?: boolean
  /** True when nothing was understood, so the widget can offer buttons. */
  failed?: boolean
}

type Pending = Extract<Verdict, { kind: 'confirm' }> & { screenId: string }

/** Where the final check of the form has got to: all correct? change or cancel? which one? */
type Stage = 'review' | 'change' | 'which' | null

/** "Don't cancel", "रद्द मत करना": the cancel word is there, the wish is the opposite. Read from normalised words. */
const KEEP = /(?:don t|dont|do not|never) (?:\S+ )?(?:cancel|delete|stop|discard|clear|remove)|(?:रद्द|कैंसल|बंद) (?:मत|नहीं|न|ना)(?: |$)|(?:मत|ना) (?:करो |करना |कीजिए )?(?:रद्द|कैंसल)/u
const NO_CHANGE = /nothing|no changes?(?: |$)|no need|कुछ (?:भी )?नहीं बदल|बदलना नहीं|बदलाव नहीं/u
/** Words in a box's phrases that people also use about everything else, so they do not name the box. */
const LOOSE = new Set(['want', 'need', 'चाहिए', 'लोन'].map(normalize))

export function createSession(pack: Pack) {
  let mode: Mode = null
  /** The button the next "yes" presses. */
  let pending: Pending | null = null
  /** Boxes filled but not yet confirmed: what each held before, by field id. */
  let filled: Record<string, string> = {}
  let filledScreen: string | undefined
  let stage: Stage = null
  /** True after the form is cancelled, until the user starts again. */
  let stopped = false
  /** True once the whole form has been read back; later checks read only what was changed. */
  let reviewed = false
  const edited = new Set<string>()
  const forgetCheck = () => {
    reviewed = false
    edited.clear()
  }
  let expected: string | undefined
  /** The text box the user is spelling out. */
  let spelling: string | undefined
  /** The text box answered last, which "the spelling is wrong" means. */
  let lastText: string | undefined
  let checking = false
  let misses = 0

  const t = (key: string, ctx: Context, words: Record<string, string> = {}) =>
    pack.ui[key][ctx.lang].replace(/\{(\w+)\}/g, (_, name) => words[name] ?? '')

  function shown(field: Field, value: string, ctx: Context): string {
    const option = field.options?.find((o) => o.value === value)
    if (option) return option.label[ctx.lang]
    return field.type === 'number' ? `${toWords(Number(value), ctx.lang)} ${t('rupees', ctx)}` : value
  }

  /** Asks before pressing a button. Values go through `fill` instead. */
  function propose(intent: Act, ctx: Context): Out | null {
    const verdict = guard(ctx.screen!, intent, mode)
    if (verdict.kind !== 'confirm') return null
    pending = { ...verdict, screenId: ctx.screen!.id }
    return { say: t('confirmPress', ctx, { field: verdict.field.label[ctx.lang] }), highlight: verdict.field.id }
  }

  const stop = (ctx: Context) => (ctx.lang === 'en' ? '.' : '।')
  /** An answer said back as a sentence. */
  const line = (field: Field, value: string, ctx: Context) =>
    field.said?.[ctx.lang].replace('{value}', () => shown(field, value, ctx))
      ?? `${field.label[ctx.lang]}: ${shown(field, value, ctx)}${stop(ctx)}`
  /** The question for a box, put the way a person would ask it. */
  const question = (field: Field, ctx: Context) => field.ask?.[ctx.lang] ?? t('ask', ctx, { field: field.label[ctx.lang] })

  const refusal = (limit: Limit, ctx: Context) =>
    limitText(pack, limit, ctx.lang, (amount) => `${toWords(amount, ctx.lang)} ${t('rupees', ctx)}`)

  /** Writes answers the guard allows into their boxes at once, or returns null if it refuses them all. */
  function fill(changes: Act[], ctx: Context): Out | null {
    let acts = changes.flatMap((change): Act[] => {
      const verdict = guard(ctx.screen!, change, mode)
      if (verdict.kind !== 'confirm' || verdict.value === undefined) return []
      const { field, action, value } = verdict
      return [{ fieldId: field.id, action, value }]
    })
    if (!acts.length) return null
    // An answer the lender cannot accept on this income is not written.
    const limit = loanLimit(pack, { ...ctx.values, ...Object.fromEntries(acts.map((a) => [a.fieldId, a.value!])) })
    // Current EMIs are a fact about the borrower, so they are written even when they leave no room.
    const refused = limit && limit.key !== 'noRoom' && acts.some((a) => a.fieldId === limit.fieldId)
    if (refused) acts = acts.filter((a) => a.fieldId !== limit.fieldId)
    if (refused && !acts.length) {
      const asked = askValue(ctx.screen!.fields.find((f) => f.id === limit.fieldId)!, ctx)
      return after(refusal(limit, ctx), asked)
    }
    for (const act of acts) filled[act.fieldId] ??= ctx.values[act.fieldId] ?? ''
    lastText = acts.filter((a) => ctx.screen!.fields.some((f) => f.id === a.fieldId && f.type === 'text')).pop()?.fieldId ?? lastText
    if (reviewed) for (const act of acts) edited.add(act.fieldId)
    filledScreen = ctx.screen!.id
    pending = null
    stage = null
    stopped = false
    expected = undefined
    return { say: refused ? refusal(limit, ctx) : '', highlight: acts[0].fieldId, acts }
  }

  /** Reads the answers back and asks whether they are right: all of them first, afterwards only the changed ones. */
  function review(ctx: Context): Out {
    stage = 'review'
    pending = null
    expected = undefined
    // Already read and nothing changed since: only the question is put again.
    if (reviewed && !edited.size) return { say: t('reviewConfirm', ctx) }
    const changed = reviewed
    const items = ctx.screen!.fields.filter((f) => f.id in filled && ctx.values[f.id] && (!changed || edited.has(f.id)))
    reviewed = true
    edited.clear()
    const answers = items.map((f) => ({ fieldId: f.id, text: line(f, ctx.values[f.id], ctx) }))
    return { say: t(changed ? 'changedIntro' : 'reviewIntro', ctx), readback: [...answers, { text: t(changed ? 'changedConfirm' : 'reviewConfirm', ctx) }] }
  }

  function askChange(ctx: Context): Out {
    stage = 'change'
    return { say: t('changeOrCancel', ctx) }
  }

  function askWhich(ctx: Context): Out {
    stage = 'which'
    const names = ctx.screen!.fields.filter((f) => f.id in filled).map((f) => f.label[ctx.lang])
    return { say: `${t('whichChange', ctx)} ${names.join(', ')}` }
  }

  /** Nothing is changed; the question of the final check stays open. */
  function hold(ctx: Context): Out {
    const open = stage === 'which' ? askWhich(ctx).say : t(stage === 'change' ? 'changeOrCancel' : 'reviewConfirm', ctx)
    return { say: `${t('takeTime', ctx)} ${open}` }
  }

  function askValue(field: Field, ctx: Context): Out {
    stage = null
    pending = null
    expected = field.id
    // Names are what a recogniser most often misspells.
    const hint = field.id === 'name' ? ` ${t('spellHint', ctx)}` : ''
    return { say: `${t('sure', ctx)} ${question(field, ctx)}${hint}`, highlight: field.id }
  }

  function askSpelling(field: Field, ctx: Context): Out {
    stage = null
    pending = null
    expected = field.id
    spelling = field.id
    return { say: t('spellAsk', ctx, { field: field.label[ctx.lang] }), highlight: field.id }
  }

  /** Puts back every box filled since the last confirmation. Nothing is pressed. */
  function cancel(ctx: Context): Out {
    const acts: Act[] = filledScreen === ctx.screen?.id
      ? Object.entries(filled).map(([fieldId, value]) => ({ fieldId, action: 'fill', value, restore: true }))
      : []
    filled = {}
    forgetCheck()
    spelling = undefined
    pending = null
    stage = null
    expected = undefined
    stopped = true
    return { say: t('formCancelled', ctx), acts }
  }

  /** The user says the form is right. */
  function confirmForm(ctx: Context): Out {
    forgetCheck()
    filled = {}
    stage = null
    expected = undefined
    return { say: t('confirmed', ctx), acts: [] }
  }

  /** What to say about the next unfinished thing on this screen. */
  function prompt(ctx: Context): Out {
    if (stopped) return { say: t('restartHint', ctx) }
    const screen = ctx.screen!
    const empty = screen.fields.find((f) => f.type !== 'info' && f.type !== 'button' && fieldError(f, ctx.values[f.id] ?? '') !== null)
    // A lower income can make an earlier amount too high, so the limit is checked again here.
    const limit = loanLimit(pack, ctx.values)
    const over = limit && screen.fields.find((f) => f.id === limit.fieldId)
    // No amount would be accepted, so nothing more is asked. A bare "no" must not then rewrite the EMI.
    if (limit?.key === 'noRoom' && over && mode === 'do') {
      stage = null
      pending = null
      expected = undefined
      return { say: refusal(limit, ctx), highlight: over.id }
    }
    if (!empty && over && mode === 'do') return after(refusal(limit, ctx), askValue(over, ctx))
    const field = empty ?? screen.fields.find((f) => f.type === 'button')!
    const highlight = field.id
    const answerable = !isProtected(field) && field.actions.some((a) => a === 'fill' || a === 'select')
    // The filled answers are checked once, before anything else happens.
    if (mode === 'do' && !answerable && Object.keys(filled).length) return review(ctx)
    if (mode !== 'do') return { say: field.explain[ctx.lang], highlight }
    if (isProtected(field)) return { say: `${t('yourStep', ctx)} ${field.explain[ctx.lang]}`, highlight }
    if (field.type === 'button') return propose({ fieldId: field.id, action: 'next' }, ctx)!
    expected = field.id
    return { say: question(field, ctx), highlight }
  }

  const after = (lead: string, out: Out): Out => ({ ...out, say: `${lead} ${out.say}` })

  function readTerms(ctx: Context): string {
    const offer = findOffer(pack, ctx.values.loan_amount, ctx.values.tenure)
    if (!offer) return t('feesFirst', ctx)
    const end = ctx.lang === 'en' ? '. ' : '। '
    return KFS_KEYS.map((key) => {
      const value = key === 'apr' || key === 'interestRate' ? `${offer.kfs[key]}%` : `${toWords(offer.kfs[key], ctx.lang)} ${t('rupees', ctx)}`
      return `${t(key, ctx)}: ${value}`
    }).join(end) + end.trim()
  }

  /** Reads the result one figure at a time, each lit on the page as it is said; the step in hand comes last. */
  function readOffer(offer: Offer, step: Out, ctx: Context): Out {
    const { interestRate, emi, totalPayable } = offer.kfs
    const money = (amount: number) => toWords(amount, ctx.lang)
    const part = (id: string, key: string, value: string) => ({ fieldId: `offer-${id}`, text: t(key, ctx, { value }) })
    return {
      say: t('offerReady', ctx),
      highlight: 'offer-score',
      readback: [
        part('score', 'offerScore', String(ctx.score ?? '')),
        part('rate', 'offerRate', String(interestRate)),
        part('amount', 'offerAmount', money(offer.amount)),
        part('months', 'offerMonths', money(offer.tenureMonths)),
        part('emi', 'offerEmi', money(emi)),
        part('total', 'offerTotal', money(totalPayable)),
        { text: step.say },
      ],
      point: step.highlight,
    }
  }

  /** Called when the screen or language changes. */
  function enter(ctx: Context): Out {
    pending = null
    stage = null
    stopped = false
    expected = undefined
    spelling = undefined
    checking = false
    misses = 0
    // A check in progress survives a language change, and is read in full again; it never moves to another screen.
    forgetCheck()
    if (filledScreen !== ctx.screen?.id) filled = {}
    if (!ctx.screen) return { say: t('doneText', ctx) }
    if (!mode) return { say: t('modeQuestion', ctx) }
    if (ctx.screen.id === 'kfs' && findOffer(pack, ctx.values.loan_amount, ctx.values.tenure)) {
      checking = true
      return { say: `${readTerms(ctx)} ${t('checkEmi', ctx)}` }
    }
    const out = after(ctx.screen.explain[ctx.lang], prompt(ctx))
    const offer = ctx.screen.id === 'ekyc' && findOffer(pack, ctx.values.loan_amount, ctx.values.tenure)
    if (!offer) return out
    return readOffer(offer, out, ctx)
  }

  function choose(next: Exclude<Mode, null>, ctx: Context): Out {
    mode = next
    spelling = undefined
    if (next === 'guide') {
      filled = {}
      forgetCheck()
    }
    const out = enter(ctx)
    return after(t(next === 'do' ? 'modeDo' : 'modeGuide', ctx), out)
  }

  /** The reply to "yes or no?". Anything but a clear yes presses nothing. */
  function answer(yes: boolean, ctx: Context): Out {
    if (stage === 'review' && filledScreen === ctx.screen?.id) return yes ? confirmForm(ctx) : askChange(ctx)
    const waiting = pending
    pending = null
    if (!waiting) return { say: t('cancelled', ctx) }
    const { field, action } = waiting
    const act: Act = { fieldId: field.id, action }
    // Checked again: the screen or mode may have changed since the question was asked.
    const allowed = waiting.screenId === ctx.screen?.id && guard(ctx.screen, act, mode).kind === 'confirm'
    if (!yes || !allowed) return { say: t('cancelled', ctx), highlight: field.id }
    expected = undefined
    return { say: t('done', ctx), highlight: field.id, acts: [act] }
  }

  function hear(text: string, ctx: Context): Out {
    const screen = ctx.screen
    if (!screen) return { say: t('doneText', ctx) }
    const said = normalize(text)
    const wantsDo = score(said, pack.commands.doMode)
    const wantsGuide = score(said, pack.commands.guideMode)

    const reply = parseReply(text)
    // "I don't know" or "wait" is not an answer, so nothing is taken from it.
    const stalling = score(said, pack.commands.unsure) > 0 || score(said, pack.commands.pause) === said.length
    const heard = (asked?: string) => (stalling ? [] : captureAll(screen, plain(text, asked), asked))
    /** The filled box these words name best. */
    const named = () => screen.fields
      .filter((f) => f.id in filled)
      .map((field) => ({ field, points: score(said, Object.fromEntries(Object.entries(field.phrases).map(([k, list]) => [k, list.filter((p: string) => !LOOSE.has(normalize(p)))])) as typeof field.phrases) }))
      .filter((m) => m.points)
      .sort((a, b) => b.points - a.points)[0]?.field
    const has = (key: keyof Pack['commands']) => score(said, pack.commands[key]) > 0
    const questionMark = /\?\s*$/.test(text)

    if (mode === 'do' && (stage || Object.keys(filled).length) && has('cancel')) {
      if (!KEEP.test(said)) return cancel(ctx)
      if (stage) return hold(ctx)
    }

    if (spelling) {
      const field = screen.fields.find((f) => f.id === spelling)!
      if (wantsGuide) return choose('guide', ctx)
      // A bare yes or no leaves the box as it is.
      if (reply !== 'unclear') {
        spelling = undefined
        expected = undefined
        return prompt(ctx)
      }
      const word = spelled(text)
      const out = word && fieldError(field, word) === null ? fill([{ fieldId: field.id, action: 'fill', value: word }], ctx) : null
      if (!out) return { say: t('spellAgain', ctx), highlight: field.id }
      spelling = undefined
      return out
    }

    // "The spelling is wrong": the box named, else the one being corrected, else the one just answered.
    if (mode === 'do' && score(said, pack.commands.spell)) {
      const texts = screen.fields.filter((f) => f.type === 'text')
      const of = (id?: string) => texts.find((f) => f.id === id)
      const field = texts.find((f) => score(said, f.phrases))
        ?? (ctx.values[expected ?? ''] ? of(expected) : undefined)
        ?? of(lastText) ?? of(expected) ?? texts.find((f) => ctx.values[f.id])
      if (field) return askSpelling(field, ctx)
    }

    if (pending) {
      if (reply === 'yes') return answer(true, ctx)
      if (wantsGuide) return choose('guide', ctx)
      // A question about the button is answered, and the button goes on waiting. Nothing is pressed.
      const doubt = has('explain') || has('fees') || questionMark || (reply !== 'no' && has('question'))
      if (doubt && !heard().length) {
        const about = has('fees') ? feesIntent(pack, ctx.lang, ctx.values).say : pending.field.explain[ctx.lang]
        return { say: `${about} ${t('confirmPress', ctx, { field: pending.field.label[ctx.lang] })}`, highlight: pending.field.id }
      }
      // "My income is 20000" is a new answer, not a yes: it is filled and the button waits.
      return fill(heard(), ctx) ?? answer(false, ctx)
    }

    if (stage) {
      if (wantsGuide) return choose('guide', ctx)
      if (stage === 'review' && reply === 'yes') return confirmForm(ctx)
      const fixed = fill(heard(), ctx)
      if (fixed) return fixed
      const field = named()
      if (field) return askValue(field, ctx)
      // Fees and the helpline are answered further down.
      if (!has('fees') && !has('help')) {
        const change = has('change') && !NO_CHANGE.test(said)
        if (has('again') && !change) {
          if (stage === 'which') return askWhich(ctx)
          forgetCheck()
          return review(ctx)
        }
        if (has('wait') && !change) return hold(ctx)
        if (change) return askWhich(ctx)
        if (questionMark || has('question')) return hold(ctx)
        if (stage === 'change' && reply === 'no') return review(ctx)
        if ((stage === 'change' && reply === 'yes') || stage === 'which') return askWhich(ctx)
        return askChange(ctx)
      }
    }
    if (wantsGuide > wantsDo) return choose('guide', ctx)
    if (wantsDo) return choose('do', ctx)
    // No clear choice means guiding, so a misheard answer never makes the app act.
    if (!mode) {
      mode = 'guide'
      const reply = hear(text, ctx)
      return after(t('modeGuide', ctx), reply.failed ? prompt(ctx) : reply)
    }

    // A bare yes or no is never somebody's answer: the question is asked again.
    // The one exception is a question where "no" plainly means zero (current EMIs).
    const asked = screen.fields.find((f) => f.id === expected)
    // "Continue" agrees, but it also names a button, which is then what the user means.
    const naming = screen.fields.some((f) => f.type === 'button' && score(said, f.phrases))
    if (mode === 'do' && ((reply === 'yes' && !naming) || (reply === 'no' && !said.includes(' ') && !(asked && saysZero(asked, text))))) {
      if (asked) return asked.id in filled ? askValue(asked, ctx) : prompt(ctx)
      if (stopped || Object.keys(filled).length) return prompt(ctx)
    }

    // Judged without fillers: the "क्या" in "वो क्या है कि…" asks nothing.
    const isQuestion = /\?\s*$/.test(text) || score(normalize(plain(text)), pack.commands.question) > 0
    if (checking) {
      // "Say it again" or "let me think" puts the terms and the question again.
      if ((has('again') || has('wait')) && !has('fees')) return { say: `${readTerms(ctx)} ${t('checkEmi', ctx)}` }
      const amount = parseAmount(text)
      // No instalment is under 100: a smaller number is a word such as "बता दो".
      if (amount !== null && amount >= 100) {
        checking = false
        const emi = findOffer(pack, ctx.values.loan_amount, ctx.values.tenure)!.kfs.emi
        const verdict = amount === emi ? t('checkRight', ctx) : t('checkWrong', ctx, { value: toWords(emi, ctx.lang) })
        return after(verdict, prompt(ctx))
      }
    }

    const asks = Math.max(score(said, pack.commands.help), score(said, pack.commands.fees), score(said, pack.commands.step))
    // While words are being asked for, "my daughter's school fees" is an answer: a command is then most of what was said.
    const command = asks > 0 && (asked?.type !== 'text' || asks * 2 >= said.length)
    if (!isQuestion && !command) {
      const changes = heard(expected)
      if (changes.length) {
        misses = 0
        const field = screen.fields.find((f) => f.id === changes[0].fieldId)!
        return fill(changes, ctx) ?? { say: field.explain[ctx.lang], highlight: field.id }
      }
      // Naming a filled box asks for its new answer.
      const again = !expected && named()
      if (again) return askValue(again, ctx)
    }

    const intent = understand(pack, screen, ctx.lang, ctx.values, text)
    if (!intent) {
      // "Where do I click?" is answered with the step in hand.
      const here = has('explain') || has('again')
        ? screen.fields.find((f) => f.id === expected) ?? screen.fields.find((f) => f.type !== 'info' && fieldError(f, ctx.values[f.id] ?? '') !== null)
        : undefined
      if (here) return { say: here.explain[ctx.lang], highlight: here.id }
      // Not taken: the question being asked is put again.
      const open = screen.fields.find((f) => f.id === expected)
      const sorry = t(++misses < 2 ? 'repeat' : 'noMatch', ctx)
      return { say: open && mode === 'do' ? `${sorry} ${question(open, ctx)}` : sorry, highlight: open?.id, failed: misses >= 2 }
    }
    misses = 0
    const field = screen.fields.find((f) => f.id === intent.fieldId)
    if (field && !isQuestion && !command && mode === 'do') {
      if (isProtected(field)) return { say: `${t('yourStep', ctx)} ${field.explain[ctx.lang]}`, highlight: field.id }
      if (field.type === 'button' && !Object.keys(filled).length) return propose({ fieldId: field.id, action: 'next' }, ctx)!
      return prompt(ctx)
    }
    return { say: intent.say, highlight: intent.fieldId }
  }

  return {
    enter,
    choose,
    answer,
    hear,
    prompt,
    readTerms,
    cancel,
    change: askWhich,
    /** Forgets a waiting button, so a later "yes" cannot press it. */
    drop() {
      pending = null
    },
    get mode() {
      return mode
    },
    /** Which buttons answer the question in hand, if any. */
    get asking(): 'yesno' | 'change' | null {
      if (pending || stage === 'review') return 'yesno'
      return stage === 'change' ? 'change' : null
    },
    get waiting() {
      return pending !== null || stage !== null
    },
  }
}
