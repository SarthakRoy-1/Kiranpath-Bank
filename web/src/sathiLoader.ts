// Loads Sathi's script, once, and only for a signed-in customer: the server gives its page token to nobody else.
// Logging out or locking reloads the page, which removes Sathi. Without Sathi (or a server) nothing happens.
let loaded = false

export async function loadSathi(): Promise<void> {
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
    document.body.append(script)
  } catch {
    // The bank works without Sathi.
  }
}
