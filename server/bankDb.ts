// The demo bank's database: one made-up account for each customer, kept in SQLite. No real money.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { accountState, applyAction, openAccount, takeState } from '../web/src/account.ts'
import type { AccountState, Refusal } from '../web/src/account.ts'
import type { Pack } from '../web/src/journey.ts'

export function openBank(path: string, pack: Pack) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS states (user_id INTEGER PRIMARY KEY, state TEXT NOT NULL)')

  /** A customer with nothing stored yet starts from the made-up sample. */
  function load(user: number) {
    const account = openAccount(pack.bank)
    const row = db.prepare('SELECT state FROM states WHERE user_id = ?').get(user) as { state: string } | undefined
    if (row) takeState(account, JSON.parse(row.state) as AccountState)
    return account
  }

  return {
    db,
    read: (user: number) => accountState(load(user)),
    act(user: number, action: unknown): { refusal: Refusal | null; state: AccountState } {
      const account = load(user)
      const refusal = applyAction(account, pack, action)
      // One statement, so a change is saved whole or not at all.
      if (!refusal) {
        db.prepare('INSERT INTO states (user_id, state) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET state = excluded.state')
          .run(user, JSON.stringify(accountState(account)))
      }
      return { refusal, state: accountState(load(user)) }
    },
    close: () => db.close(),
  }
}
export type BankDb = ReturnType<typeof openBank>
