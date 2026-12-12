import { createHash } from 'node:crypto'

import { cache } from './cache.ts'
import type { Context } from './http.ts'
import { ok } from './http.ts'

export function cachedResponse<T>(ctx: Context, key: string, factory: () => T, personalize?: (value: T) => T): void {
  const shared = cache.getOrSet(key, () => {
    const data = factory()
    const etag = `"${createHash('sha256').update(JSON.stringify({ data })).digest('base64url')}"`
    return { data, etag }
  })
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
