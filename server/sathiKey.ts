// Where the bank keeps the key it got from Sathi: one row in the database, so it survives a host with no files (Vercel).
// The key is read only by the connector. No route, page or log ever carries it.
import { once } from './db.ts'
import type { Db } from './db.ts'
import type { KeyStore } from './sathiConnector.ts'

export function dbKeyStore(db: Db): KeyStore {
  const ready = once(() => db.execute('CREATE TABLE IF NOT EXISTS sathi_key (id INTEGER PRIMARY KEY CHECK (id = 1), site_id INTEGER NOT NULL, key TEXT NOT NULL)'))
  return {
    async load() {
      await ready()
      const row = (await db.execute('SELECT site_id, key FROM sathi_key WHERE id = 1')).rows[0]
      return row && Number.isInteger(row.site_id) && typeof row.key === 'string' && row.key ? { siteId: row.site_id as number, key: row.key } : null
    },
    async save({ siteId, key }) {
      await ready()
      await db.execute('INSERT INTO sathi_key (id, site_id, key) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET site_id = excluded.site_id, key = excluded.key', [siteId, key])
    },
  }
}
