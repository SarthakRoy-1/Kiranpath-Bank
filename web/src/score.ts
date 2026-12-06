// A made-up credit score for the prototype. Nothing is fetched; the pack turns it into an interest rate.
export const SCORE_MIN = 300
/** The lowest sample score handed out: the meter only shows good to excellent. */
export const SCORE_FLOOR = 650
export const SCORE_MAX = 900
export const SCORE_KEY = 'kiranpath.sampleScore'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The score kept on this browser, or a new random one. Storage may be blocked, so every use is guarded. */
export function sampleScore(storage: () => Store, random: () => number = Math.random): number {
  try {
    const saved = Number(storage().getItem(SCORE_KEY))
    if (Number.isInteger(saved) && saved >= SCORE_FLOOR && saved <= SCORE_MAX) return saved
  } catch {
    // Reading is blocked: a new score is made and kept by the caller for this visit.
  }
  const score = SCORE_FLOOR + Math.floor(random() * (SCORE_MAX - SCORE_FLOOR + 1))
  try {
    storage().setItem(SCORE_KEY, String(score))
  } catch {
    // Writing is blocked: the score lasts until the page is reloaded.
  }
  return score
}

/** The ui string key for the band the score falls in. */
export const scoreBand = (score: number) =>
  score >= 750 ? 'scoreExcellent' : 'scoreGood'
