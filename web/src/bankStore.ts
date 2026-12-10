// Where the bank pages keep the account: the server's database, or this page's memory when there is no server.
import { forgetSathi } from './authClient.ts'
import { applyAction, openAccount, takeState } from './account.ts'
import type { Account, BankAction, Refusal } from './account.ts'
import type { Pack } from './journey.ts'

export interface Store {
  account: Account
  /** True when changes are kept in the database and survive a reload. */
  saved: boolean
  act(action: BankAction): Promise<Refusal | 'bankOffline' | null>
}

const call = (init?: RequestInit) => fetch('/api/bank', { ...init, signal: AbortSignal.timeout(8000) })

export async function openStore(pack: Pack): Promise<Store> {
  const account = openAccount(pack.bank)
  try {
    const response = await call()
    if (!response.ok) throw new Error(`bank returned ${response.status}`)
    takeState(account, await response.json())
  } catch {
    // A copy hosted as plain files has no server. The footer then says that nothing is saved.
    return { account, saved: false, act: async (action) => applyAction(account, pack, action) }
  }
  return {
    account,
    saved: true,
    async act(action) {
      try {
        const response = await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
        // The session has run out: start again from the sign-in.
        if (response.status === 401) forgetSathi(), location.reload()
        if (!response.ok) return 'bankOffline'
        const { refusal, state } = await response.json()
        takeState(account, state)
        return refusal
      } catch {
        return 'bankOffline'
      }
    },
  }
}
