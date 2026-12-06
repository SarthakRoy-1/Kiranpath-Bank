// Cheque books and complaints. Requests are kept with the demo account; nobody receives them.
import { CHEQUE_BOOKS, COMPLAINTS, reference } from './account.ts'
import { button, words } from './bankUi.ts'
import type { BankPage } from './bankUi.ts'
import { el } from './dom.ts'
import { card, terms } from './site.ts'

export function services(page: BankPage): Node[] {
  const t = words(page)
  const { account } = page
  const error = el('p', { className: 'error' })
  error.setAttribute('role', 'alert')
  const ask = (topic: string) => {
    const done = account.requests.includes(topic)
    const node = button(done ? `${t(topic)} · ${t('askedLabel')}` : t(topic), async () => {
      node.disabled = true
      const refusal = await page.store.act({ type: 'request', topic })
      if (!refusal) return page.redraw()
      node.disabled = false
      error.textContent = t(refusal)
    }, 'button secondary')
    node.disabled = done
    return node
  }
  const cheque = card(t('chequeTitle'), ...CHEQUE_BOOKS.map(ask))
  const complaint = card(t('complaintTitle'), ...COMPLAINTS.map(ask))
  cheque.dataset.sathi = 'cheque'
  complaint.dataset.sathi = 'complaint'
  return [
    cheque,
    complaint,
    error,
    card(t('yourRequests'), account.requests.length
      ? terms(account.requests.map((topic, i) => [t(topic), reference(i)]))
      : el('p', { className: 'hint', textContent: t('noRequests') }),
    el('p', { className: 'hint', textContent: t('requestNote') })),
  ]
}
