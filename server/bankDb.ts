// The demo bank's database: one made-up account for each customer, kept in SQLite or Turso. No real money.
import { accountState, applyAction, openAccount, takeState } from '../web/src/account.ts'
import type { AccountState, Refusal } from '../web/src/account.ts'
import type { Pack } from '../web/src/journey.ts'
import { once } from './db.ts'
import type { Db } from './db.ts'

/** Another request changed the same account in between; the action is tried again on the new state. */
const TRIES = 6

export function openBank(db: Db, pack: Pack) {
  const ready = once(() => db.execute('CREATE TABLE IF NOT EXISTS states (user_id INTEGER PRIMARY KEY, state TEXT NOT NULL)'))

  /** A customer with nothing stored yet starts from the made-up sample. */
  async function load(user: number) {
    await ready()
    const account = openAccount(pack.bank)
    const { rows } = await db.execute('SELECT state FROM states WHERE user_id = ?', [user])
    const stored = rows[0] ? String(rows[0].state) : null
    if (stored) takeState(account, JSON.parse(stored) as AccountState)
    return { account, stored }
  }

  return {
    read: async (user: number) => accountState((await load(user)).account),
    async act(user: number, action: unknown): Promise<{ refusal: Refusal | null; state: AccountState }> {
      for (let i = 0; i < TRIES; i++) {
        const { account, stored } = await load(user)
        const before = accountState(account)
        const refusal = applyAction(account, pack, action)
        if (refusal) return { refusal, state: before }
        const state = accountState(account)
        // One statement that only succeeds if the stored copy is still the one we read, so a change is saved whole or not at all, and never over another's.
        const { changes } = stored === null
          ? await db.execute('INSERT INTO states (user_id, state) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING', [user, JSON.stringify(state)])
          : await db.execute('UPDATE states SET state = ? WHERE user_id = ? AND state = ?', [JSON.stringify(state), user, stored])
        if (changes) return { refusal: null, state }
      }
      throw new Error('AccountBusy')
    },
  }
}
export type BankDb = ReturnType<typeof openBank>
