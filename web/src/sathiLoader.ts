// Loads Sathi's script, once, and only for a signed-in customer: the server gives its page token to nobody else.
// Logging out or locking reloads the page, which removes Sathi. Without Sathi (or a server) nothing happens.
import { signOut } from './authClient.ts'

let loaded = false

/** `ready` is called once Sathi has connected, which can be after the page was drawn: a settings page drawn before then is drawn again. */
export async function loadSathi(who?: { name: string; email: string } | null, ready?: () => void): Promise<void> {
  if (loaded) return
  loaded = true
  try {
    const response = await fetch('/api/sathi-token', { signal: AbortSignal.timeout(8000) })
    if (!response.ok) return
    const { url, token } = await response.json()
    if (typeof url !== 'string' || typeof token !== 'string' || !token) return
    const script = document.createElement('script')
    script.src = `${url}/sathi.js`
    script.dataset.token = token
    script.dataset.tokenUrl = '/api/sathi-token'
    // So Sathi can greet this customer by name and show the walkthrough once. Only the name and the masked sign-in id are given.
    if (who?.name) Object.assign(script.dataset, { name: who.name, user: who.email })
    // Sathi did not recognise the voice: sign out, so the bank's own screen asks for the password. Sathi never sees it.
    Object.assign(window, { sathiVerify: () => { void signOut().then(() => location.reload()); return true } })
    document.body.append(script)
    let tries = 0
    const wait = setInterval(() => {
      if ((window as { sathi?: { prefs?: unknown } }).sathi?.prefs) (clearInterval(wait), ready?.())
      else if (++tries > 60) clearInterval(wait)
    }, 500)
  } catch {
    // The bank works without Sathi.
  }
}
