import type { Phrases } from '../journey.ts'
import { normalize } from './text.ts'

/** Length of the longest phrase (in any language) found as whole words in normalised text, or 0. */
export function score(said: string, phrases: Phrases): number {
  const padded = ` ${said} `
  return Math.max(0, ...Object.values(phrases).flat().map(normalize).filter((p) => p && padded.includes(` ${p} `)).map((p) => p.length))
}
