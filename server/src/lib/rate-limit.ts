export class RateLimiter {
  private buckets = new Map<string, { resetAt: number; count: number }>()
  private lastCleanup = 0
  private windowMs: number
  private maxEntries: number

  constructor(windowMs: number, maxEntries: number) {
    this.windowMs = windowMs
    this.maxEntries = maxEntries
  }

  limited(key: string, max: number, now = Date.now()): boolean {
    const bucket = this.buckets.get(key)
    if (bucket && bucket.resetAt > now) {
      bucket.count += 1
      return bucket.count > max
    }
    if (!bucket && this.buckets.size >= this.maxEntries) {
      if (now - this.lastCleanup >= 1000) this.cleanup(now)
      if (this.buckets.size >= this.maxEntries) return true
    }
    this.buckets.set(key, { resetAt: now + this.windowMs, count: 1 })
    return false
  }

  cleanup(now = Date.now()): void {
    this.lastCleanup = now
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key)
    }
  }
}
