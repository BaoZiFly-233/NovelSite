export { cn } from 'cn'

/** 1.2万 / 3,456 */
export function formatCount(n: number): string {
  if (n >= 100_000_000) return (n / 100_000_000).toFixed(1).replace(/\.0$/, '') + '亿'
  if (n >= 10_000) return (n / 10_000).toFixed(1).replace(/\.0$/, '') + '万'
  return n.toLocaleString('zh-CN')
}

/** 字数（万字） */
export function formatLength(book: { format?: string; pageCount?: number; wordCount: number }) {
  return book.format === 'comic' ? `${book.pageCount ?? 0} 页` : formatWords(book.wordCount)
}

const wordUnits = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })

export function formatWords(wan: number): string {
  if (!Number.isFinite(wan) || wan < 0) return '0字'
  if (wan < 0.1) return `${Math.round(wan * 10000)}字`
  if (wan >= 10000) return `${wordUnits.format(wan / 10000)}亿字`
  return `${wordUnits.format(wan)}万字`
}

// oxlint-disable-next-line no-control-regex
const SAFE_INTERNAL_HREF = /^\/(?!\/)[^\\\s\u0000-\u001F\u007F]*$/

export function safeInternalHref(href: string | null | undefined, fallback = '/'): string {
  if (!href) return fallback
  const trimmed = href.trim()
  return SAFE_INTERNAL_HREF.test(trimmed) ? trimmed : fallback
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function yesterdayKey(d = new Date()): string {
  const x = new Date(d)
  x.setDate(x.getDate() - 1)
  return todayKey(x)
}

/** 相对时间 */
export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime()
  const diff = Math.max(0, Date.now() - then)
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d === 1) return '昨天'
  if (d < 7) return `${d} 天前`
  const date = new Date(iso)
  const now = new Date()
  if (date.getFullYear() === now.getFullYear()) {
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso)
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  return withTime ? `${base} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : base
}

/** 分钟 -> 1小时20分 */
export function formatMinutes(min: number): string {
  if (min < 60) return `${min} 分钟`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`
}

/** 字符串哈希，用于确定性的伪随机 */
export function hashString(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 可播种的伪随机数发生器 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pick<T>(arr: readonly T[], rnd: () => number = Math.random): T {
  return arr[Math.floor(rnd() * arr.length)] as T
}

export function shuffle<T>(arr: readonly T[], rnd: () => number = Math.random): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    const tmp = a[i] as T
    a[i] = a[j] as T
    a[j] = tmp
  }
  return a
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

export function countWords(text: string): number {
  return text.replace(/\s+/g, '').length
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  }
}

/** 中文数字（章节序号用） */
export function cnNum(n: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
  if (n <= 10) return n === 10 ? '十' : (digits[n] as string)
  if (n < 20) return `十${digits[n - 10]}`
  if (n < 100) {
    const t = Math.floor(n / 10)
    const o = n % 10
    return `${digits[t]}十${o ? digits[o] : ''}`
  }
  return String(n)
}

/**
 * 本地数据与后端快照按 id 合并：本地优先（保留点赞、回复等本地操作），
 * 后端有而本地没有的条目补在后面。后端快照存在时，本地新发的内容也能立刻看到。
 */
export function mergeById<T extends { id: string }>(local: T[], remote: T[] | undefined | null): T[] {
  if (!remote?.length) return local
  const seen = new Set(local.map((x) => x.id))
  return [...local, ...remote.filter((x) => !seen.has(x.id))]
}
