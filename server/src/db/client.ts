import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'

import { config } from '../config.ts'
import { EDITORIAL_TABLE, SCHEMA } from './schema.ts'
import { cache } from '../lib/cache.ts'
import { logger } from '../lib/logger.ts'
import { incr } from '../lib/metrics.ts'

mkdirSync(path.dirname(config.dbFile), { recursive: true })

export const db = new DatabaseSync(config.dbFile)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
  PRAGMA cache_size = -64000;
  PRAGMA temp_store = MEMORY;
  PRAGMA mmap_size = 268435456;
`)
const submissions = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='editorial_submissions'").get()
if (submissions && !String(submissions.sql).includes("'outline'")) {
  db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;')
  try {
    db.exec(EDITORIAL_TABLE.replace('IF NOT EXISTS editorial_submissions', 'editorial_submissions_next'))
    const columns = 'id,author_id,book_id,kind,request_id,fingerprint,status,mode,scheduled_at,published_chapter_id,first_reviewer,owner_id,expires,version,note,created_at,updated_at'
    db.exec(`INSERT INTO editorial_submissions_next(${columns}) SELECT ${columns} FROM editorial_submissions;
      DROP TABLE editorial_submissions;
      ALTER TABLE editorial_submissions_next RENAME TO editorial_submissions;`)
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('审核记录关联异常，已取消升级')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  } finally { db.exec('PRAGMA foreign_keys=ON') }
}
db.exec(SCHEMA)

/** 轻量向前迁移：只补列，不破坏现有数据。 */
function ensureColumn(table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

ensureColumn('users', 'avatar_url', 'TEXT')
ensureColumn('chapters', 'volume', "TEXT NOT NULL DEFAULT ''")
ensureColumn('books', 'format', "TEXT NOT NULL DEFAULT 'novel'")
ensureColumn('books', 'page_count', 'INTEGER NOT NULL DEFAULT 0')
ensureColumn('chapters', 'page_count', 'INTEGER NOT NULL DEFAULT 0')
ensureColumn('booklist_items', 'recommendation', "TEXT NOT NULL DEFAULT ''")
ensureColumn('support_tickets', 'screenshot_key', 'TEXT')
ensureColumn('support_extra_images', 'image_key', "TEXT NOT NULL DEFAULT ''")
ensureColumn('tieba_review_proofs', 'image_key', "TEXT NOT NULL DEFAULT ''")
ensureColumn('editorial_events', 'checks', "TEXT NOT NULL DEFAULT '[]'")
for (const kind of ['review','creation','support','management']) ensureColumn('notification_prefs', kind + '_enabled', 'INTEGER NOT NULL DEFAULT 1')
ensureColumn('notification_prefs', 'retention_days', 'INTEGER NOT NULL DEFAULT 0')
if (!db.prepare("SELECT 1 FROM meta WHERE key='notice_order_version'").get()) {
  db.exec(`BEGIN IMMEDIATE;
    INSERT OR IGNORE INTO notice_order(notice_id) SELECT id FROM notifications ORDER BY rowid;
    INSERT OR IGNORE INTO meta(key,value) VALUES('notice_order_version','1');
    COMMIT;`)
}
for (const table of ['drafts', 'draft_versions', 'chapter_versions', 'chapter_revisions', 'creator_manuscripts']) {
  ensureColumn(table, 'illustrations', "TEXT NOT NULL DEFAULT '[]'")
}

if (!db.prepare("SELECT 1 FROM meta WHERE key = 'books_fts_version'").get()) {
  db.exec(`
    BEGIN IMMEDIATE;
    DELETE FROM books_fts;
    INSERT INTO books_fts(rowid, title, author, synopsis, category, tags)
      SELECT b.rowid, b.title, b.author, b.synopsis, b.category,
        COALESCE((SELECT group_concat(tag, ' ') FROM book_tags WHERE book_id = b.id), '') FROM books b;
    INSERT INTO meta(key, value) VALUES('books_fts_version', '1');
    COMMIT;
  `)
}

export type Row = Record<string, unknown>

const statements = new Map<string, StatementSync>()
const statementLimit = 500

function prepare(sql: string): StatementSync {
  const cached = statements.get(sql)
  if (cached) {
    statements.delete(sql)
    statements.set(sql, cached)
    return cached
  }
  const statement = db.prepare(sql)
  if (statements.size >= statementLimit) {
    statements.delete(statements.keys().next().value!)
  }
  statements.set(sql, statement)
  return statement
}

function measure<T>(sql: string, execute: () => T): T {
  incr('dbQueries')
  if (sql.includes('FROM users WHERE id IN')) incr('dbBatchUsers')
  else if (sql.includes('FROM catalog_tags WHERE book_id IN')) incr('dbBatchTags')
  const started = performance.now()
  try { return execute() } catch (error) {
    if (String(error).includes('SQLITE_BUSY') || String(error).includes('database is locked')) incr('sqliteBusy')
    throw error
  } finally {
    const ms = performance.now() - started
    if (ms > 20) {
      incr('slowSql')
      logger.warn('db.slow-query', { ms: Math.round(ms * 100) / 100, sql: sql.replace(/'(?:''|[^'])*'/g, '?').replace(/\b\d+(?:\.\d+)?\b/g, '?').replace(/\s+/g, ' ').slice(0, 500) })
    }
  }
}

export function closeDatabase(): void {
  statements.clear()
  if (db.isOpen) db.close()
}

/** 查询多行 */
export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return measure(sql, () => prepare(sql).all(...(params as never[])) as T[])
}

/** 查询单行 */
export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return measure(sql, () => prepare(sql).get(...(params as never[])) as T | undefined)
}

function write(sql: string, ...params: unknown[]) {
  return measure(sql, () => prepare(sql).run(...(params as never[])))
}

/** 写入，返回受影响行数与自增 id；正文/互动等常规写入立即失效相关公共缓存。 */
export function run(sql: string, ...params: unknown[]) {
  const result = write(sql, ...params)
  if (Number(result.changes) > 0) {
    const table = /^\s*(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/i.exec(sql)?.[1]?.toLowerCase()
    const reason = `write:${table ?? 'unknown'}`
    if (table === 'reading_guides' || table === 'guide_characters') cache.invalidate('book:', reason)
    if (table && ['books', 'book_tags', 'chapters', 'users', 'reviews', 'comments', 'shelf_items', 'promos', 'announcements', 'booklists', 'booklist_items'].includes(table)) {
      cache.invalidate('home:', reason)
      cache.invalidate('site:', reason)
      cache.invalidate('seo:', reason)
      if (['books', 'book_tags', 'users', 'reviews'].includes(table)) cache.invalidate('rankings:', reason)
      if (['books', 'book_tags', 'chapters', 'users', 'reviews', 'comments', 'shelf_items'].includes(table)) cache.invalidate('book:', reason)
      if (table === 'books' || table === 'book_tags') cache.invalidate('categories:', reason)
    }
    if (table && ['books', 'book_tags', 'chapters', 'paragraphs', 'users', 'comments', 'chapter_ratings', 'chapter_rating_votes', 'chapter_art', 'danmaku'].includes(table)) {
      cache.invalidate('chapter:', reason)
    }
  }
  return result
}

/** 可延迟失效的低精度写入（例如浏览量批量刷盘），不逐条触发公共缓存失效。 */
export function runDeferred(sql: string, ...params: unknown[]) {
  return write(sql, ...params)
}

const committed: Array<() => void> = []
let depth = 0

export function afterCommit(action: () => void) {
  if (depth) committed.push(action)
  else action()
}

export function transaction<T>(fn: () => T): T {
  const marker = `unit_${depth}`
  const pending = committed.length
  const nested = depth > 0
  db.exec(nested ? `SAVEPOINT ${marker}` : 'BEGIN IMMEDIATE')
  depth++
  let result: T
  try {
    result = fn()
    db.exec(nested ? `RELEASE ${marker}` : 'COMMIT')
  } catch (err) {
    committed.length = pending
    try {
      db.exec(nested ? `ROLLBACK TO ${marker}; RELEASE ${marker}` : 'ROLLBACK')
    } catch {
      /* 忽略回滚失败 */
    }
    throw err
  } finally {
    depth--
  }
  if (!nested) for (const action of committed.splice(0)) {
    try { action() } catch { logger.error('db.after-commit.failed') }
  }
  return result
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
