import { randomBytes, randomUUID } from 'node:crypto'

export function nowIso(): string {
  return new Date().toISOString()
}

export function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600_000).toISOString()
}

export function daysAgo(d: number): string {
  return new Date(Date.now() - d * 86_400_000).toISOString()
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 20)}`
}

export function token(): string {
  return randomBytes(32).toString('base64url')
}

export function dayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function yesterdayKey(d = new Date()): string {
  const x = new Date(d)
  x.setDate(x.getDate() - 1)
  return dayKey(x)
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

export function countWords(text: string): number {
  return text.replace(/\s+/g, '').length
}

export { splitParagraphs } from '../../../shared/contracts/illustrations.ts'

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** XML / 属性值转义（同时移除 XML 1.0 非法控制字符） */
export function escapeXml(value: string): string {
  // oxlint-disable-next-line no-control-regex
  return escapeHtml(value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''))
}

export function excerpt(text: string, n = 80): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > n ? `${clean.slice(0, n)}…` : clean
}

/** URL 查询参数里的分页 */
export interface PageInput {
  page: number
  pageSize: number
  offset: number
}

export function readPage(search: URLSearchParams, defaultSize = 20): PageInput {
  const rawPage = Number(search.get('page') ?? 1)
  const rawSize = Number(search.get('pageSize') ?? search.get('limit') ?? defaultSize)
  const page = clamp(Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1, 1, 100_000)
  const pageSize = clamp(Number.isFinite(rawSize) && rawSize >= 1 ? Math.trunc(rawSize) : defaultSize, 1, 100)
  return { page, pageSize, offset: (page - 1) * pageSize }
}

export function pageMeta(page: PageInput, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / page.pageSize))
  return {
    page: page.page,
    pageSize: page.pageSize,
    total,
    totalPages,
    hasMore: page.page < totalPages,
  }
}

export function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

export function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase())
  return false
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

/** 把 SQLite 的列名（snake_case）转成 API 常用的 camelCase */
const cameraCache = new Map<string, string>()
function camel(key: string): string {
  const cached = cameraCache.get(key)
  if (cached) return cached
  const out = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
  cameraCache.set(key, out)
  return out
}

export function camelRow<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) out[camel(k)] = v
  return out
}

export function camelRows(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return rows.map(camelRow)
}

/** 安全解析 JSON 数组 */
export function jsonArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string')
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  }
  return []
}
