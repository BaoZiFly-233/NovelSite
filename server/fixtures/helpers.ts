export function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600_000).toISOString()
}

export function daysAgo(d: number): string {
  return new Date(Date.now() - d * 86400_000).toISOString()
}

export function countWords(text: string): number {
  return text.replace(/\s+/g, '').length
}

export function hashString(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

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
