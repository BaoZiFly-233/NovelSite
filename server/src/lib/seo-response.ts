import { createHash } from 'node:crypto'
import { cache } from './cache.ts'
import type { Context } from './http.ts'

const pending = new Map<string, Promise<Buffer>>()

export async function seoResponse(ctx: Context, key: string, contentType: string, factory: () => string | Buffer | Promise<Buffer>): Promise<void> {
  const cacheKey = `seo:response:${key}`
  let result = cache.get<{ body: Buffer; etag: string }>(cacheKey)
  if (!result) {
    let request = pending.get(cacheKey)
    if (!request) {
      request = Promise.resolve().then(factory).then((value) => Buffer.isBuffer(value) ? value : Buffer.from(value))
      pending.set(cacheKey, request)
    }
    try {
      const body = await request
      result = cache.set(cacheKey, { body, etag: `"${createHash('sha256').update(body).digest('base64url')}"` }, 600_000)
    } finally { pending.delete(cacheKey) }
  }
  ctx.res.setHeader('cache-control', 'public, max-age=0, s-maxage=600, must-revalidate')
  ctx.res.setHeader('etag', result.etag)
  ctx.res.setHeader('content-type', contentType)
  ctx.res.setHeader('x-content-type-options', 'nosniff')
  if (contentType.startsWith('image/svg')) ctx.res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
  const tags = String(ctx.req.headers['if-none-match'] ?? '').split(',').map((tag) => tag.trim().replace(/^W\//, ''))
  if (tags.includes('*') || tags.includes(result.etag)) {
    ctx.res.writeHead(304)
    ctx.res.end()
    return
  }
  ctx.res.writeHead(200, { 'content-length': result.body.length })
  ctx.res.end(result.body)
}
