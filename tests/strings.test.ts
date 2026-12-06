import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const root = new URL('../web/', import.meta.url)
const pack = JSON.parse(readFileSync(new URL('public/journey.json', root), 'utf8'))
const code = readdirSync(new URL('src/', root), { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.ts'))
  .map((f) => readFileSync(new URL(`src/${f.replaceAll(String.fromCharCode(92), "/")}`, root), 'utf8'))
  .join('\n')

// A missing string only shows up when its screen is drawn, so every key named in the code is checked here.
it('has every string the screens ask for', () => {
  const direct = [...code.matchAll(/(?:[^a-zA-Z.]t[(]'|ui[.])([a-zA-Z]+)/g)].map((m) => m[1])
  const listed = [...code.matchAll(/'((?:point(?!er)|doc|faq|ask)[A-Za-z]+)'/g)].map((m) => m[1])
  const used = new Set([...direct, ...listed])
  expect(used.size).toBeGreaterThan(30)
  expect([...used].filter((key) => !pack.ui[key])).toEqual([])
})
