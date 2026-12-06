// The 15 minute idle timer. Only the timing is here, so it can be tested with fake timers.
export const IDLE_MS = 15 * 60 * 1000
/** Set just before an idle logout reloads the page, so the login screen can say why. Holds no personal data. */
export const IDLE_FLAG = 'sathi.idleOut'
/** Sathi dispatches this on the document whenever it hears the user speak. */
export const HEARD = 'sathi:heard'

const ACTIVITY = ['pointerdown', 'keydown', 'touchstart', 'scroll', HEARD]

export const isIdle = (lastActive: number, now: number, limit = IDLE_MS) => now - lastActive >= limit

/** Calls onIdle once when the time since the last activity reaches the limit. Returns a function that stops the watch. */
export function watchIdle(onIdle: () => void, host: EventTarget = document, now: () => number = Date.now, limit = IDLE_MS): () => void {
  let last = now()
  const touch = () => {
    last = now()
  }
  // Checked by the timer and when the tab comes back, because background timers are slowed down.
  const check = () => {
    if (!isIdle(last, now(), limit)) return
    stop()
    onIdle()
  }
  for (const name of ACTIVITY) host.addEventListener(name, touch, { capture: true, passive: true })
  host.addEventListener('visibilitychange', check)
  const timer = setInterval(check, 1000)
  function stop() {
    clearInterval(timer)
    for (const name of ACTIVITY) host.removeEventListener(name, touch, { capture: true })
    host.removeEventListener('visibilitychange', check)
  }
  return stop
}

/** Remembers that the next page load is after an idle logout. Storage may be blocked, so a failure only loses the message. */
export function markIdle() {
  try {
    sessionStorage.setItem(IDLE_FLAG, '1')
  } catch {
    // Without it the login screen shows no idle message.
  }
}

/** True once after an idle logout, then cleared. */
export function takeIdle(): boolean {
  try {
    const was = sessionStorage.getItem(IDLE_FLAG) === '1'
    sessionStorage.removeItem(IDLE_FLAG)
    return was
  } catch {
    return false
  }
}
