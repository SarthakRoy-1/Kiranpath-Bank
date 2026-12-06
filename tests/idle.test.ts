import { afterEach, describe, expect, it, vi } from 'vitest'
import { IDLE_MS, watchIdle } from '../web/src/idle.ts'

describe('idle sign-out', () => {
  afterEach(() => vi.useRealTimers())

  it('signs out once after 15 minutes, and touch or keys keep it in', () => {
    vi.useFakeTimers()
    const host = new EventTarget()
    const onIdle = vi.fn()
    watchIdle(onIdle, host)
    for (const name of ['pointerdown', 'keydown']) {
      vi.advanceTimersByTime(IDLE_MS - 1000)
      host.dispatchEvent(new Event(name))
    }
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(IDLE_MS * 2)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })
})
