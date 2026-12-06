import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LANGS } from '../web/src/journey.ts'
import type { Pack } from '../web/src/journey.ts'
import { sampleScore, SCORE_KEY, scoreBand } from '../web/src/score.ts'
import { understand } from '../web/src/sathi/brain.ts'

const pack: Pack = JSON.parse(readFileSync(new URL('../web/public/journey.json', import.meta.url), 'utf8'))

function memory(saved?: string) {
  const data = new Map<string, string>(saved === undefined ? [] : [[SCORE_KEY, saved]])
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
  return { data, storage: () => store }
}

describe('sample credit score', () => {
  it('is made once, kept, and stores nothing else', () => {
    const { data, storage } = memory()
    const first = sampleScore(storage, () => 0.5)
    expect(sampleScore(storage, () => 0.9)).toBe(first)
    expect([...data]).toEqual([[SCORE_KEY, String(first)]])
  })

  it('is always good to excellent', () => {
    expect(sampleScore(memory().storage, () => 0)).toBe(650)
    expect(sampleScore(memory().storage, () => 0.999999)).toBe(900)
  })

  it.each(['', 'abc', '371', '649', '901', '700.5'])('replaces a bad saved value "%s"', (saved) => {
    expect(sampleScore(memory(saved).storage, () => 0)).toBe(650)
  })

  it('still gives a score when storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    expect(sampleScore(blocked, () => 0)).toBe(650)
    expect(sampleScore(() => ({ getItem: () => null, setItem: blocked }), () => 0)).toBe(650)
  })

  it.each([[650, 'scoreGood'], [749, 'scoreGood'], [750, 'scoreExcellent'], [900, 'scoreExcellent']] as const)(
    'names the band for %i',
    (score, band) => {
      expect(scoreBand(score)).toBe(band)
      for (const lang of LANGS) expect(pack.ui[band][lang]).toBeTruthy()
    },
  )

  it.each(['what is my cibil score', 'how can I improve my credit score'])('gets no advice from Sathi: "%s"', (text) => {
    expect(understand(pack, pack.screens.find((s) => s.id === 'loan')!, 'en', {}, text)).toBeNull()
  })
})
