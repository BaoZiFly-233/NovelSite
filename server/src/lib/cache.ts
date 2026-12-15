/** 轻量 TTL 缓存，用于首页、榜单、章节等读多写少的聚合接口。 */
interface Entry<T> {
  value: T
  expiresAt: number
}

interface GroupStats {
  hits: number
  misses: number
  expirations: number
  invalidations: number
  invalidationReasons: Record<string, number>
}

const TRACKED_GROUPS = ['home', 'rankings', 'chapter'] as const
export const PUBLIC_AGGREGATE_TTL_MS = 60_000
export const CHAPTER_RESPONSE_TTL_MS = 120_000

function emptyGroup(): GroupStats {
  return { hits: 0, misses: 0, expirations: 0, invalidations: 0, invalidationReasons: {} }
}

function groupFor(key: string): string {
  const separator = key.indexOf(':')
  const root = separator > 0 ? key.slice(0, separator) : key
  return root === 'book' ? 'book' : root
}

export class TtlCache {
  private store = new Map<string, Entry<unknown>>()
  private hits = 0
  private misses = 0
  private groups = new Map<string, GroupStats>()

  private defaultTtlMs: number

  constructor(defaultTtlMs = 15_000) {
    this.defaultTtlMs = defaultTtlMs
    for (const group of TRACKED_GROUPS) this.groups.set(group, emptyGroup())
  }

  private group(key: string): GroupStats {
    const name = groupFor(key)
    let stats = this.groups.get(name)
    if (!stats) {
      stats = emptyGroup()
      this.groups.set(name, stats)
    }
    return stats
  }

  private noteInvalidation(key: string, reason: string): void {
    const stats = this.group(key)
    stats.invalidations += 1
    stats.invalidationReasons[reason] = (stats.invalidationReasons[reason] ?? 0) + 1
  }

  private noteExpiration(key: string): void {
    const stats = this.group(key)
    stats.expirations += 1
    stats.invalidationReasons['ttl-expired'] = (stats.invalidationReasons['ttl-expired'] ?? 0) + 1
  }

  get<T>(key: string): T | undefined {
    const hit = this.store.get(key)
    if (!hit) {
      this.misses += 1
      this.group(key).misses += 1
      return undefined
    }
    if (hit.expiresAt <= Date.now()) {
      this.store.delete(key)
      this.noteExpiration(key)
      this.misses += 1
      this.group(key).misses += 1
      return undefined
    }
    this.hits += 1
    this.group(key).hits += 1
    this.store.delete(key)
    this.store.set(key, hit)
    return hit.value as T
  }

  set<T>(key: string, value: T, ttlMs = this.defaultTtlMs): T {
    this.store.delete(key)
    if (this.store.size >= 500) {
      for (const [storedKey, entry] of this.store) {
        if (entry.expiresAt <= Date.now()) {
          this.store.delete(storedKey)
          this.noteExpiration(storedKey)
        }
      }
      if (this.store.size >= 500) {
        const oldest = this.store.keys().next().value!
        this.store.delete(oldest)
        this.noteInvalidation(oldest, 'evicted-capacity')
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs })
    return value
  }

  getOrSet<T>(key: string, factory: () => T, ttlMs?: number): T {
    const cached = this.get<T>(key)
    if (cached !== undefined) return cached
    return this.set(key, factory(), ttlMs)
  }

  invalidate(prefix?: string, reason = 'manual'): void {
    if (!prefix) {
      for (const key of this.store.keys()) this.noteInvalidation(key, reason)
      this.store.clear()
      return
    }
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key)
        this.noteInvalidation(key, reason)
      }
    }
  }

  stats() {
    const groups: Record<string, {
      hits: number
      misses: number
      hitRate: number
      expirations: number
      invalidations: number
      invalidationReasons: Record<string, number>
    }> = {}
    for (const [name, group] of this.groups) {
      const total = group.hits + group.misses
      groups[name] = {
        hits: group.hits,
        misses: group.misses,
        hitRate: total === 0 ? 0 : Math.round((group.hits / total) * 1000) / 10,
        expirations: group.expirations,
        invalidations: group.invalidations,
        invalidationReasons: { ...group.invalidationReasons },
      }
    }
    return {
      size: this.store.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.hits + this.misses === 0 ? 0 : Math.round((this.hits / (this.hits + this.misses)) * 1000) / 10,
      groups,
    }
  }
}

export const cache = new TtlCache(15_000)
