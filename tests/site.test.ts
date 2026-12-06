import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tabFrom, TAB_TITLES } from '../web/src/bank.ts'

const pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))
const { pages, readables, buttons, protect } = pack.site

// Sathi's own validator checks the pack when it is uploaded; these keep the bank's pages and the pack in step.
describe('site section for Sathi', () => {
  it('lists only pages the bank really has', () => {
    for (const page of pages) {
      const { tab, section } = tabFrom(page.path)
      expect(Object.keys(TAB_TITLES), page.id).toContain(tab)
      // An unknown name opens home, so a typo would show the wrong page.
      expect(page.path.slice(1).split('/')[0] === tab || page.path === '#home', page.id).toBe(true)
      expect(section === '' || /^[a-z]+$/.test(section)).toBe(true)
    }
    expect(new Set(pages.map((p: { id: string }) => p.id)).size).toBe(pages.length)
  })

  it('points every figure and button at a listed page and a plain #id', () => {
    const ids = new Set(pages.map((p: { id: string }) => p.id))
    for (const item of [...readables, ...buttons]) {
      expect(ids.has(item.page), item.selector).toBe(true)
      expect(item.selector).toMatch(/^#[A-Za-z_][\w-]*$/)
      expect(item.label.hi && item.label.en).toBeTruthy()
    }
  })

  it('never lists a protected step of the application as something to press', () => {
    const protectedIds = pack.screens.flatMap((s: { fields: { id: string; protected: boolean }[] }) => s.fields).filter((f: { protected: boolean }) => f.protected).map((f: { id: string }) => `#${f.id}`)
    for (const item of [...readables, ...buttons]) expect(protectedIds).not.toContain(item.selector)
    expect(protect).toContain('#otp')
  })
})
