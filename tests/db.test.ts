import { describe, expect, it, vi } from 'vitest'
import { once, openDb } from '../server/db.ts'

// Turso is never called: its client is replaced by a recorder.
const turso = vi.hoisted(() => ({
  options: [] as unknown[],
  calls: [] as unknown[],
}))
vi.mock('@libsql/client/web', () => ({
  createClient: (options: unknown) => {
    turso.options.push(options)
    return {
      execute: async (statement: unknown) => {
        turso.calls.push(['execute', statement])
        return { columns: ['n', 'blob'], rows: [[1, new Uint8Array([7, 8]).buffer]], rowsAffected: 3 }
      },
      batch: async (list: unknown, mode: unknown) => void turso.calls.push(['batch', list, mode]),
      close: () => {},
    }
  },
}))

describe('local database (node:sqlite)', () => {
  it('runs SQL with arguments, returns plain rows and counts changes', async () => {
    const db = await openDb({}, ':memory:')
    await db.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, data BLOB)')
    expect((await db.execute('INSERT INTO t (name, data) VALUES (?, ?)', ['a', new Uint8Array([1, 2])])).changes).toBe(1)
    const { rows } = await db.execute('SELECT * FROM t WHERE name = ?', ['a'])
    expect(rows).toEqual([{ id: 1, name: 'a', data: new Uint8Array([1, 2]) }])
    expect((await db.execute('UPDATE t SET name = ? WHERE name = ?', ['b', 'nobody'])).changes).toBe(0)
    db.close()
  })

  it('keeps a batch whole: if one statement fails, none of it stays', async () => {
    const db = await openDb({}, ':memory:')
    await db.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
    await expect(db.batch([
      { sql: 'INSERT INTO t (name) VALUES (?)', args: ['x'] },
      { sql: 'INSERT INTO t (name) VALUES (?)', args: ['x'] },
    ])).rejects.toThrow(/UNIQUE/)
    expect((await db.execute('SELECT * FROM t')).rows).toEqual([])
    await db.batch([{ sql: 'INSERT INTO t (name) VALUES (?)', args: ['y'] }])
    expect((await db.execute('SELECT name FROM t')).rows).toEqual([{ name: 'y' }])
  })
})

describe('Turso', () => {
  it('is used, over the web client, only when TURSO_DATABASE_URL is set', async () => {
    const db = await openDb({ TURSO_DATABASE_URL: ' libsql://demo.example.turso.io ', TURSO_AUTH_TOKEN: 'token' }, '/nowhere/bank.db')
    expect(turso.options).toEqual([{ url: 'libsql://demo.example.turso.io', authToken: 'token' }])

    // Rows become plain objects and bytes a Uint8Array, as from the local file.
    expect(await db.execute('SELECT 1', ['a'])).toEqual({ rows: [{ n: 1, blob: new Uint8Array([7, 8]) }], changes: 3 })
    await db.batch([{ sql: 'DELETE FROM t' }])
    expect(turso.calls).toEqual([
      ['execute', { sql: 'SELECT 1', args: ['a'] }],
      ['batch', [{ sql: 'DELETE FROM t', args: [] }], 'write'],
    ])
  })
})

describe('once', () => {
  it('runs once, and again after a failure', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue('ok')
    const start = once(fn)
    await expect(start()).rejects.toThrow('down')
    expect(await start()).toBe('ok')
    expect(await start()).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
