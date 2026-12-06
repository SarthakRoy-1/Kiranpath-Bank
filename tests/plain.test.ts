import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Lang, Pack } from '../web/src/journey.ts'
import { fieldError } from '../web/src/journey.ts'
import { plain } from '../web/src/sathi/plain.ts'
import { createSession } from '../web/src/sathi/session.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const loan = pack.screens.find((s) => s.id === 'loan')!
const ORDER = ['name', 'business', 'monthly_income', 'existing_emi', 'loan_amount', 'purpose', 'tenure']
const DONE: Record<string, string> = { name: 'A', business: 'B', monthly_income: '20000', existing_emi: '0', loan_amount: '30000', purpose: 'C', tenure: '12' }

/** What gets written when `text` answers the question about `asked`. */
function heard(lang: Lang, asked: string, text: string) {
  const session = createSession(pack)
  const ctx = { screen: loan, lang, values: Object.fromEntries(ORDER.slice(0, ORDER.indexOf(asked)).map((k) => [k, DONE[k]])) }
  session.choose('do', ctx)
  return Object.fromEntries((session.hear(text, ctx).acts ?? []).map((a) => [a.fieldId, a.value]))
}

describe('the way people really talk', () => {
  it.each([
    ['en', 'name', 'umm my name is uh Sunita', 'Sunita'],
    ['en', 'name', 'my my name is Sunita Das', 'Sunita Das'],
    ['en', 'name', 'well sir actually people call me Sunita', 'Sunita'],
    ['en', 'name', 'haan so I am Sunita from Patna', 'Sunita'],
    ['en', 'business', 'actually I do like a small tailoring work at home only', 'tailoring work'],
    ['en', 'monthly_income', 'umm I earn about like fifteen fifteen thousand in a month', '15000'],
    ['en', 'monthly_income', 'it was ten thousand no no twelve thousand', '12000'],
    ['en', 'loan_amount', 'actually sir I was thinking maybe around uh twenty thousand would be good', '20000'],
    ['en', 'purpose', 'so basically you see my old machine is broken so I want to buy a new sewing machine', 'buy a new sewing machine'],
    ['en', 'tenure', 'I think I can pay it back in uh six months maybe', '6'],
    ['hi', 'name', 'अरे वो मेरा नाम ना सुनीता है', 'सुनीता'],
    ['hi', 'business', 'जी मैं घर पर ही सिलाई का काम करती हूँ', 'सिलाई का काम'],
    ['hi', 'monthly_income', 'वो महीने में लगभग पंद्रह पंद्रह हज़ार हो जाता है', '15000'],
    ['hi', 'loan_amount', 'मतलब हमको बीस हज़ार के आसपास चाहिए था', '20000'],
    ['hi', 'purpose', 'वो क्या है कि पुरानी मशीन ख़राब हो गई तो नई सिलाई मशीन लेनी है', 'नई सिलाई मशीन'],
    ['en', 'name', 'I am I am ta-ta-Tara', 'Tara'],
    ['en', 'name', 'Sunita, no no, Anita', 'Anita'],
    ['en', 'name', 'hello sir myself Ramesh Kumar', 'Ramesh Kumar'],
    ['en', 'name', 'Ramesh Kumar is my name', 'Ramesh Kumar'],
    ['en', 'business', 'I work as a tailor from home', 'tailor'],
    ['en', 'business', 'so I sell vegetables near the station', 'sell vegetables'],
    ['en', 'business', 'it is a tea stall, sorry, a sweet shop', 'sweet shop'],
    ['en', 'business', 'I run my own small beauty parlour', 'beauty parlour'],
    ['en', 'purpose', 'I want to I want to open a shop', 'open a shop'],
    ['en', 'purpose', 'actually it is for my daughter school fees', 'my daughter school fees'],
    ['en', 'purpose', 'mmm for buying cloth material please', 'buying cloth material'],
    ['en', 'monthly_income', 's-s-seventeen thousand or rather eighteen thousand', '18000'],
    ['en', 'monthly_income', 'fifteen thousand, no wait, sixteen thousand', '16000'],
    ['hi', 'name', 'सुनीता मेरा नाम है', 'सुनीता'],
    ['hi', 'name', 'जी सुनीता ना ना अनीता', 'अनीता'],
    ['hi', 'business', 'यानी मेरी चाय की दुकान है', 'चाय की दुकान'],
    ['hi', 'monthly_income', '२०००० रुपये', '20000'],
  ] as const)('%s %s: "%s"', (lang, asked, text, value) => {
    expect(heard(lang, asked, text)[asked]).toBe(value)
  })

  it('takes several details from one long, hesitant statement', () => {
    expect(heard('en', 'name', 'my name is Sunita Das and umm I do tailoring and every month I get around fifteen thousand and I am not paying any loan now'))
      .toMatchObject({ name: 'Sunita Das', monthly_income: '15000' })
  })

  it('asks again rather than guess between two amounts', () => {
    expect(heard('en', 'monthly_income', 'sometimes ten sometimes fifteen thousand')).toEqual({})
  })

  it.each([["I don't know"], ['wait a minute'], ['umm'], ['अरे']])('still writes nothing for "%s"', (text) => {
    expect(heard('en', 'name', text)).toEqual({})
  })

  it('leaves ordinary short answers alone', () => {
    expect(plain('Sunita Das', 'name')).toBe('Sunita Das')
    expect(plain('tailoring shop', 'business')).toBe('tailoring shop')
    expect(plain('twenty thousand', 'loan_amount')).toBe('twenty thousand')
    expect(plain('कोई नहीं', 'existing_emi')).toBe('कोई नहीं')
  })
})

describe('each box takes only its own kind of answer', () => {
  it.each([
    ['name', 'twenty thousand'], ['name', '12345'], ['name', 'Sunita 2'], ['business', '20000'], ['business', 'fifteen thousand rupees'], ['purpose', '30000'],
    ['monthly_income', 'Sunita'], ['loan_amount', 'tailoring work'], ['tenure', 'sewing machine'],
  ])('%s does not take "%s"', (asked, text) => {
    expect(heard('en', asked, text)[asked]).toBeUndefined()
  })

  it.each([['business', '24 hour medical shop'], ['purpose', 'pay 20000 school fees']])('%s keeps words that include a number: "%s"', (asked, text) => {
    const field = loan.fields.find((f) => f.id === asked)!
    expect(fieldError(field, text)).toBeNull()
  })

  it('checks typed text too, in every script', () => {
    const name = loan.fields.find((f) => f.id === 'name')!
    for (const good of ['Sunita Das', 'सुनीता देवी', "D'Souza", 'A. K. Roy']) expect(fieldError(name, good)).toBeNull()
    for (const bad of ['123', 'Sunita2', '@@@']) expect(fieldError(name, bad)).toBe('invalid')
  })
})
