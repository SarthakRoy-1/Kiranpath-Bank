// The only gate between what a "brain" suggests and what happens on the page.
import { fieldError } from '../journey.ts'
import type { Field, Screen } from '../journey.ts'

export type Mode = 'do' | 'guide' | null
export type Action = Field['actions'][number]

export type Verdict =
  | { kind: 'say' }
  | { kind: 'highlight'; field: Field }
  | { kind: 'confirm'; field: Field; action: Action; value?: string }

// Listed here as well as in the journey pack, so an edited pack cannot unlock them.
const NEVER = new Set(['aadhaar', 'aadhaar_file', 'statement_file', 'otp', 'mandate_consent', 'mandate_approve', 'kfs_consent', 'esign'])

export const isProtected = (field: Field) => field.protected !== false || field.type === 'checkbox' || NEVER.has(field.id)

/** `intent` is untrusted: it may come from a language model or from page text. */
export function guard(screen: Screen, intent: unknown, mode: Mode): Verdict {
  const { fieldId, action, value } = (intent ?? {}) as Record<string, unknown>
  const field = screen.fields.find((f) => f.id === fieldId)
  if (!field) return { kind: 'say' }

  const highlight: Verdict = { kind: 'highlight', field }
  if (mode !== 'do' || isProtected(field)) return highlight
  if (typeof action !== 'string' || !field.actions.includes(action as Action)) return highlight
  if (action === 'fill' || action === 'select') {
    if (typeof value !== 'string' || fieldError(field, value) !== null) return highlight
    return { kind: 'confirm', field, action, value: value.trim() }
  }
  return { kind: 'confirm', field, action: action as Action }
}
