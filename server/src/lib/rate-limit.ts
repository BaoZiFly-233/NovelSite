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
    return this.consume(key, max, now).limited
  }

  consume(key: string, max: number, now = Date.now()) {
    const bucket = this.buckets.get(key)
    if (bucket && bucket.resetAt > now) {
      bucket.count += 1
      return { limited: bucket.count > max, remaining: Math.max(0, max - bucket.count), retrySeconds: Math.ceil((bucket.resetAt - now) / 1000) }
    }
    if (!bucket && this.buckets.size >= this.maxEntries) {
      if (now - this.lastCleanup >= 1000) this.cleanup(now)
      if (this.buckets.size >= this.maxEntries) return { limited: true, remaining: 0, retrySeconds: 1 }
    }
    this.buckets.set(key, { resetAt: now + this.windowMs, count: 1 })
    return { limited: false, remaining: Math.max(0, max - 1), retrySeconds: 0 }
  }

  cleanup(now = Date.now()): void {
    this.lastCleanup = now
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key)
    }
  }
}
