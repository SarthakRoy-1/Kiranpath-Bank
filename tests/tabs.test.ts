import { expect, it } from 'vitest'
import { tabFrom } from '../web/src/bank.ts'

it.each([
  ['', 'home', ''], ['#', 'home', ''], ['#loans', 'loans', ''], ['#score', 'score', ''], ['#profile', 'profile', ''], ['#settings', 'settings', ''], ['#cards', 'cards', ''], ['#pay/rina', 'pay', 'rina'], ['#toString', 'home', ''],
  ['#help', 'help', ''], ['#help/safety', 'help', 'safety'], ['#nonsense', 'home', ''],
])('reads the page from "%s"', (hash, tab, section) => {
  expect(tabFrom(hash)).toEqual({ tab, section })
})
