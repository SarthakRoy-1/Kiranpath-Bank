// Talks to the sign-in API. Nothing typed is kept in the browser; the session is a cookie scripts cannot read.
export interface User { name: string; email: string; phone: string }

const send = (path: string, body?: unknown) => fetch(`/api/auth/${path}`, {
  signal: AbortSignal.timeout(8000),
  ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
})

/** `server` is false for a copy hosted as plain files, which can have no accounts. */
export async function whoAmI(): Promise<{ server: boolean; user: User | null }> {
  try {
    const response = await send('me')
    if (!response.ok) throw new Error(`sign-in returned ${response.status}`)
    return { server: true, user: (await response.json()).user }
  } catch {
    return { server: false, user: null }
  }
}

/** The signed-in user, or the ui string key saying why not. */
export async function submit(path: 'signup' | 'login', body: object): Promise<{ user: User } | { error: string }> {
  try {
    const response = await send(path, body)
    const result = await response.json()
    return response.ok ? { user: result.user } : { error: result.error }
  } catch {
    return { error: 'authOffline' }
  }
}

/** Sathi forgets the conversation: signed out, locked for being idle, or the session has run out. */
export function forgetSathi(): void {
  try {
    ;(window as { sathi?: { forget?: () => void } }).sathi?.forget?.()
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('sathi-log-')) sessionStorage.removeItem(key)
  } catch {
    // No window or storage blocked: nothing was kept.
  }
}

/** Ends the session on the server. If it cannot be reached, the session still runs out by itself. */
export async function signOut(): Promise<void> {
  forgetSathi()
  try {
    await send('logout', {})
  } catch {
    // The page is reloaded either way.
  }
}
