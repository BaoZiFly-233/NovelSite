import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { config } from '../config.ts'
import { SCHEMA } from './schema.ts'

mkdirSync(path.dirname(config.dbFile), { recursive: true })

export const db = new DatabaseSync(config.dbFile)

db.exec(SCHEMA)

/** 轻量向前迁移：只补列，不破坏现有数据。 */
function ensureColumn(table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

ensureColumn('users', 'avatar_url', 'TEXT')

export type Row = Record<string, unknown>

/** 查询多行 */
export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[]
}

/** 查询单行 */
export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as never[])) as T | undefined
}

/** 写入，返回受影响行数与自增 id */
export function run(sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...(params as never[]))
}

/** 事务：回调内抛错自动回滚 */
export function transaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      /* 忽略回滚失败 */
    }
    throw err
  }
}

export function count(sql: string, ...params: unknown[]): number {
  const row = get<{ n: number }>(sql, ...params)
  return Number(row?.n ?? 0)
}

export function json<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function setMeta(key: string, value: string): void {
  run(
    'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  )
}

export function getMeta(key: string): string | undefined {
  return get<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value
}
