import { bodyObject, HttpError, type Context } from './http.ts'
import { readPage, type PageInput } from './utils.ts'
import type { AuthUser } from '../types.ts'

export function user(ctx: Context): AuthUser {
  if (!ctx.user) throw new HttpError(401, '请先登录', 'UNAUTHORIZED')
  return ctx.user
}

export function creator(ctx: Context): AuthUser {
  const current = user(ctx)
  if (current.role !== 'author' && current.role !== 'admin') throw new HttpError(403, '请先通过作者身份审核', 'AUTHOR_REQUIRED')
  return current
}

export function body(ctx: Context): Record<string, unknown> {
  return bodyObject(ctx.body)
}

export function searchQuery(ctx: Context, errorCode: 'INVALID_NOTE_QUERY' | 'INVALID_HISTORY_QUERY' | 'INVALID_NOTICE_QUERY' | 'INVALID_BOOKMARK_QUERY') {
  if (ctx.req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, '请用 JSON 提交搜索词', 'INVALID_CONTENT_TYPE')
  }
  const q = body(ctx).q
  if (typeof q !== 'string') throw new HttpError(400, '搜索词应为文本', errorCode)
  return q
}

export function param(ctx: Context, key: string): string {
  const value = ctx.params[key]
  if (!value) throw new HttpError(400, `缺少参数 ${key}`, 'MISSING_PARAM')
  return value
}

export function query(ctx: Context, key: string): string | undefined {
  const value = ctx.query.get(key)
  return value === null || value === '' ? undefined : value
}

export function queryInt(ctx: Context, key: string, fallback?: number): number | undefined {
  const raw = ctx.query.get(key)
  if (raw === null || raw === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) ? Math.trunc(n) : fallback
}

export function queryBool(ctx: Context, key: string): boolean {
  const raw = ctx.query.get(key)
  return raw === '1' || raw === 'true' || raw === 'yes'
}

export function page(ctx: Context, defaultSize = 20): PageInput {
  return readPage(ctx.query, defaultSize)
}

export function required(value: unknown, message: string): string {
  const str = String(value ?? '').trim()
  if (!str) throw new HttpError(400, message, 'MISSING_FIELD')
  return str
}

export function numberField(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

export function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return []
}

export function tagsFromQuery(ctx: Context, key = 'tag'): string[] {
  const tags = ctx.query.getAll(key)
  const csv = ctx.query.get(`${key}s`)
  if (csv) tags.push(...csv.split(','))
  const values = [...new Set(tags.map(tag => tag.trim()).filter(Boolean))]
  if (values.length > (key === 'tag' ? 8 : 32)) throw new HttpError(400, key === 'tag' ? '最多组合 8 个标签' : '最多排除 32 个标签', 'TOO_MANY_TAGS')
  return values
}
