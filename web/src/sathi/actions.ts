// Applies one approved change through the page's own controls, exactly as a user would.
import type { Act } from './session.ts'

/**
 * Returns a function that reverses a value change, undefined when there is nothing to reverse,
 * or null when nothing could be done.
 */
export function perform(act: Act): (() => void) | undefined | null {
  const control = document.getElementById(act.fieldId)
  if (!control) return null
  const marker = control.closest('.field') ?? control
  marker.classList.add('sathi-acting')
  setTimeout(() => marker.classList.remove('sathi-acting'), 2500)

  if (act.action === 'next') {
    control.click()
    return undefined
  }
  if (act.action === 'scroll') return undefined
  if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement) || act.value === undefined) return null
  const before = control.value
  const write = (value: string) => {
    // Looked up again because the screen may have been redrawn.
    const now = document.getElementById(act.fieldId) as HTMLInputElement | null
    if (!now) return
    now.value = value
    now.dispatchEvent(new Event('input', { bubbles: true }))
  }
  write(act.value)
  return () => write(before)
}
