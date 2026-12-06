// Sathi on the bank pages: it opens pages and reads figures, and never moves money or changes a card.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyAction, openAccount } from '../web/src/account.ts'
import type { Lang, Pack } from '../web/src/journey.ts'
import { bankAsk } from '../web/src/sathi/bankVoice.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const account = openAccount(pack.bank)
const ask = (text: string, lang: Lang = 'en', mine = account) => bankAsk(pack, lang, mine, 769, text)

describe('opening pages', () => {
  it.each<[Lang, string, string]>([
    ['en', 'show my balance', 'accounts'], ['hi', 'मेरा बैलेंस बताओ', 'accounts'],
    ['en', 'show my statement', 'accounts'], ['en', 'open bills', 'bills'], ['hi', 'बिल दिखाओ', 'bills'],
    ['en', 'show my electricity bill', 'bills/power'], ['en', 'open my cards', 'cards'], ['en', 'credit card bill', 'cards/credit'],
    ['en', 'my reward points', 'cards/rewards'], ['en', 'fixed deposit', 'deposits'], ['en', 'recurring deposit', 'deposits/rd'],
    ['en', 'my loans', 'loans/mine'], ['hi', 'मेरी किस्त कितनी है', 'loans/mine'], ['en', 'loan calculator', 'loans/calculator'],
    ['en', 'what is the interest rate', 'loans'], ['en', 'send money to Meena', 'pay/meena'], ['en', 'my credit score', 'score'],
    ['en', 'I want a cheque book', 'services'], ['en', 'show notifications', 'alerts'], ['en', 'open my profile', 'profile'],
    ['en', 'settings', 'settings'], ['en', 'talk to the bank', 'help'], ['en', 'go home', ''],
  ])('%s "%s" opens %s', (lang, text, page) => {
    expect(ask(text, lang)?.open).toBe(page)
  })

  it('leaves yes, no and the loan application to the conversation', () => {
    for (const text of ['yes', 'no', 'हाँ', 'start', 'what do I do now', 'do it for me']) expect(ask(text)).toBeNull()
  })

  it('goes back to the start for a new loan', () => {
    for (const [text, lang] of [['I want to apply for a loan', 'en'], ['मुझे लोन चाहिए', 'hi'], ['loan', 'en'], ['बिज़नेस लोन', 'hi']] as const) {
      expect(ask(text, lang)).toMatchObject({ open: '', apply: true })
    }
  })
})

describe('figures', () => {
  it('reads what the account holds', () => {
    expect(ask('what is my balance')!.say).toContain('eighteen thousand four hundred fifty rupees')
    expect(ask('credit card due')!.say).toContain('four thousand three hundred fifty rupees')
    expect(ask('my credit score')!.say).toContain('769')
  })

  it('says there is no loan, then reads the one taken', () => {
    const mine = openAccount(pack.bank)
    expect(ask('my loan', 'en', mine)!.say).toBe(pack.ui.bvNoLoan.en)
    const rate = pack.terms.rates[0].interestRate
    expect(applyAction(mine, pack, { type: 'loan', amount: 30000, months: 12, rate })).toBeNull()
    expect(ask('my loan', 'en', mine)!.say).toContain('rupees')
  })
})

describe('money and cards', () => {
  it.each<[string, string]>([
    ['pay my electricity bill', 'bill'], ['pay the credit card bill', 'cardpay'], ['block my card', 'block'],
    ['send money to Meena', 'send'], ['order a cheque book', 'cheque'], ['redeem my reward points', 'redeem'],
    ['lock my card', 'controls'], ['open a fixed deposit', 'deposit'],
  ])('"%s" only points at the button', (text, spot) => {
    const before = JSON.stringify(account, (_, v) => (v instanceof Set ? [...v] : v))
    const reply = ask(text)!
    expect(reply).toMatchObject({ spot, mine: true })
    expect(reply.say).toContain(pack.ui.bvYourPress.en)
    expect(JSON.stringify(account, (_, v) => (v instanceof Set ? [...v] : v))).toBe(before)
  })

  it('says a paid bill is paid and does not point at it', () => {
    const mine = openAccount(pack.bank)
    applyAction(mine, pack, { type: 'bill', bill: 'power' })
    const reply = ask('pay my electricity bill', 'en', mine)!
    expect(reply.say).toContain(pack.ui.bvPaid.en)
    expect(reply.mine).toBeFalsy()
  })

  it('never takes an OTP, PIN or password', () => {
    for (const [text, lang] of [['my OTP is 123456', 'en'], ['change my PIN', 'en'], ['मेरा पासवर्ड', 'hi']] as const) {
      expect(ask(text, lang)).toMatchObject({ secret: true, say: pack.ui.bvSecret[lang] })
      expect(ask(text, lang)!.open).toBeUndefined()
    }
  })
})
