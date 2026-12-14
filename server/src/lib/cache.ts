/** 轻量 TTL 缓存，用于首页、榜单等读多写少的聚合接口。 */
interface Entry<T> {
  value: T
  expiresAt: number
}

export class TtlCache {
  private store = new Map<string, Entry<unknown>>()
  private hits = 0
  private misses = 0

  private defaultTtlMs: number

  constructor(defaultTtlMs = 15_000) {
    this.defaultTtlMs = defaultTtlMs
  }

  get<T>(key: string): T | undefined {
    const hit = this.store.get(key)
    if (!hit) {
      this.misses += 1
      return undefined
    }
    if (hit.expiresAt <= Date.now()) {
      this.store.delete(key)
      this.misses += 1
      return undefined
    }
    this.hits += 1
    this.store.delete(key)
    this.store.set(key, hit)
    return hit.value as T
  }

  set<T>(key: string, value: T, ttlMs = this.defaultTtlMs): T {
    this.store.delete(key)
    if (this.store.size >= 500) {
      for (const [storedKey, entry] of this.store) if (entry.expiresAt <= Date.now()) this.store.delete(storedKey)
      if (this.store.size >= 500) this.store.delete(this.store.keys().next().value!)
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs })
    return value
  }

  getOrSet<T>(key: string, factory: () => T, ttlMs?: number): T {
    const cached = this.get<T>(key)
    if (cached !== undefined) return cached
    return this.set(key, factory(), ttlMs)
  }

  invalidate(prefix?: string): void {
    if (!prefix) {
      this.store.clear()
      return
    }
    for (const key of this.store.keys()) if (key.startsWith(prefix)) this.store.delete(key)
  }

  stats() {
    return {
      size: this.store.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.hits + this.misses === 0 ? 0 : Math.round((this.hits / (this.hits + this.misses)) * 1000) / 10,
    }
  }
}

export const cache = new TtlCache(15_000)
