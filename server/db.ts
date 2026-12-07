// One small database adapter with the same SQLite SQL on both sides: Turso over HTTP when TURSO_DATABASE_URL is set
// (pure JavaScript, works on Vercel), otherwise a local SQLite file through Node's built-in node:sqlite.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export type Value = string | number | null | Uint8Array
export type Row = Record<string, unknown>
export interface Statement { sql: string; args?: Value[] }
export interface Db {
  execute(sql: string, args?: Value[]): Promise<{ rows: Row[]; changes: number }>
  /** Runs the statements as one transaction: all of them or none. */
  batch(statements: Statement[]): Promise<void>
  close(): void
}

async function openLocal(path: string): Promise<Db> {
  // Imported here, so a host that has no file system (Vercel) never loads it.
  const { DatabaseSync } = await import('node:sqlite')
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  const run = ({ sql, args = [] }: Statement) => {
    const statement = db.prepare(sql)
    if (/^\s*select\b/i.test(sql)) return { rows: statement.all(...args).map((row) => ({ ...row })), changes: 0 }
    return { rows: [], changes: Number(statement.run(...args).changes) }
  }
  return {
    execute: async (sql, args) => run({ sql, args }),
    async batch(statements) {
      db.exec('BEGIN')
      try {
        statements.forEach(run)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: () => db.close(),
  }
}

async function openRemote(url: string, authToken?: string): Promise<Db> {
  const { createClient } = await import('@libsql/client/web')
  const client = createClient({ url, authToken: authToken || undefined })
  // Bytes come back as an ArrayBuffer; callers get a Uint8Array, as from the local file.
  const bytes = (value: unknown) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value)
  return {
    async execute(sql, args = []) {
      const result = await client.execute({ sql, args })
      return { rows: result.rows.map((row) => Object.fromEntries(result.columns.map((name, i) => [name, bytes(row[i])]))), changes: result.rowsAffected }
    },
    async batch(statements) {
      await client.batch(statements.map(({ sql, args = [] }) => ({ sql, args })), 'write')
    },
    close: () => client.close(),
  }
}

export function openDb(env: { TURSO_DATABASE_URL?: string; TURSO_AUTH_TOKEN?: string }, path: string): Promise<Db> {
  const url = env.TURSO_DATABASE_URL?.trim()
  return url ? openRemote(url, env.TURSO_AUTH_TOKEN?.trim()) : openLocal(path)
}

/** Runs fn once and remembers the answer; a failure is forgotten so the next call tries again. */
export function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let done: Promise<T> | undefined
  return () => (done ??= fn().catch((error) => {
    done = undefined
    throw error
  }))
}
