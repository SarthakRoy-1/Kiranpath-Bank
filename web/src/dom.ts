// Text goes in through properties and text nodes only, never innerHTML.
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

/** Dispatched on the document when the user has used a sample for a step only they may do. */
export const STEP_DONE = 'sathi:step-done'
