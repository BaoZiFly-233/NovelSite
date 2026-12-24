import { createHash } from 'node:crypto'

import { cache } from './cache.ts'
import { logger } from './logger.ts'
import type { Context } from './http.ts'
import { appendVary, ok } from './http.ts'

function round(value: number): number {
  return Math.round(value * 100) / 100
}

export function cachedResponse<T>(
  ctx: Context,
  key: string,
  factory: () => T,
  personalize?: (value: T) => T,
  options: { ttlMs?: number; vary?: string[] } = {},
): void {
  appendVary(ctx.res, 'Cookie', 'Authorization', ...(options.vary ?? []))
  const cached = cache.get<{ data: T; etag: string }>(key)
  let shared = cached
  if (!shared) {
    const factoryStarted = performance.now()
    const data = factory()
    const factoryMs = performance.now() - factoryStarted
    const serializeStarted = performance.now()
    const etag = `"${createHash('sha256').update(JSON.stringify({ data })).digest('base64url')}"`
    const serializeMs = performance.now() - serializeStarted
    shared = cache.set(key, { data, etag }, options.ttlMs)
    logger.debug('cache.miss', {
      cacheKey: key,
      cacheHit: false,
      factoryMs: round(factoryMs),
      serializeMs: round(serializeMs),
      ttlMs: options.ttlMs ?? 15_000,
    })
  }
  if (ctx.user) {
    ctx.res.setHeader('cache-control', 'private, no-store')
    ok(ctx.res, personalize ? personalize(shared.data) : shared.data)
    return
  }
  ctx.res.setHeader('cache-control', 'public, max-age=0, must-revalidate')
  ctx.res.setHeader('etag', shared.etag)
  const incoming = String(ctx.req.headers['if-none-match'] ?? '').split(',').map((tag) => tag.trim().replace(/^W\//, ''))
  if (incoming.includes('*') || incoming.includes(shared.etag)) {
    ctx.res.writeHead(304)
    ctx.res.end()
    return
  }
  ok(ctx.res, shared.data)
}
