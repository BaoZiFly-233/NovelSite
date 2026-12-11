import { createReadStream, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

import { config } from '../config.ts'
import type { AuthUser } from '../types.ts'
import { authenticate, extractBearer } from './auth.ts'
import { pageMeta, type PageInput } from './utils.ts'

export class HttpError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface Context {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  method: string
  params: Record<string, string>
  query: URLSearchParams
  body: unknown
  user: AuthUser | null
  sessionId: string | null
  ip: string
  requestId: string
}

export type Handler = (ctx: Context) => unknown | Promise<unknown>

export interface RouteMeta {
  summary?: string
  auth?: boolean
  admin?: boolean
  tags?: string[]
  /** 是否从 OpenAPI 文档中隐藏 */
  hidden?: boolean
}

interface CompiledRoute {
  method: string
  pattern: string
  regex: RegExp
  keys: string[]
  handler: Handler
  meta: RouteMeta
}

export class Router {
  private routes: CompiledRoute[] = []

  add(method: string, pattern: string, handler: Handler, meta: RouteMeta = {}): this {
    const keys: string[] = []
    const regexSource = pattern
      .replace(/\/$/, '')
      .replace(/[.*+?^${}()|[\]\\]/g, (m) => (m === '*' ? m : `\\${m}`))
      .replace(/:([A-Za-z0-9_]+)/g, (_, key: string) => {
        keys.push(key)
        return '([^/]+)'
      })
      .replace(/\\\*/g, '.*')
    this.routes.push({
      method,
      pattern,
      regex: new RegExp(`^${regexSource || '/'}/?$`),
      keys,
      handler,
      meta,
    })
    return this
  }

  get(pattern: string, handler: Handler, meta?: RouteMeta) {
    return this.add('GET', pattern, handler, meta)
  }

  post(pattern: string, handler: Handler, meta?: RouteMeta) {
    return this.add('POST', pattern, handler, meta)
  }

  patch(pattern: string, handler: Handler, meta?: RouteMeta) {
    return this.add('PATCH', pattern, handler, meta)
  }

  put(pattern: string, handler: Handler, meta?: RouteMeta) {
    return this.add('PUT', pattern, handler, meta)
  }

  delete(pattern: string, handler: Handler, meta?: RouteMeta) {
    return this.add('DELETE', pattern, handler, meta)
  }

  match(method: string, pathname: string) {
    const clean = pathname.replace(/\/+$/, '') || '/'
    const methods = method === 'HEAD' ? ['HEAD', 'GET'] : [method]
    for (const route of this.routes) {
      if (!methods.includes(route.method)) continue
      const m = route.regex.exec(clean)
      if (!m) continue
      const params: Record<string, string> = {}
      route.keys.forEach((key, i) => {
        params[key] = decodeURIComponent(m[i + 1] ?? '')
      })
      return { route, params }
    }
    return null
  }

  get list(): Array<{ method: string; pattern: string; meta: RouteMeta }> {
    return this.routes.map(({ method, pattern, meta }) => ({ method, pattern, meta }))
  }
}

/* ───────────────────────── 响应工具 ───────────────────────── */

export function sendJson(res: ServerResponse, status: number, payload: unknown, headers: Record<string, string> = {}): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...headers,
  })
  res.end(body)
}

/** 直接输出文本 / XML / HTML（用于 SEO 与静态资源） */
export function sendText(
  res: ServerResponse,
  status: number,
  body: string | Buffer,
  contentType: string,
  headers: Record<string, string> = {},
): void {
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': buffer.length,
    ...headers,
  })
  res.end(buffer)
}

export function ok(res: ServerResponse, data: unknown, status = 200, meta?: unknown): void {
  sendJson(res, status, meta === undefined ? { data } : { data, meta })
}

export function paginated<T>(res: ServerResponse, items: T[], page: PageInput, total: number): void {
  sendJson(res, 200, { data: items, meta: pageMeta(page, total) })
}

export function noContent(res: ServerResponse): void {
  res.writeHead(204)
  res.end()
}

export function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, '请求体过大', 'PAYLOAD_TOO_LARGE'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      const raw = Buffer.concat(chunks).toString('utf8')
      const type = String(req.headers['content-type'] ?? '')
      if (type.includes('application/json') || raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
        try {
          resolve(JSON.parse(raw))
        } catch {
          reject(new HttpError(400, 'JSON 格式错误', 'INVALID_JSON'))
        }
        return
      }
      if (type.includes('application/x-www-form-urlencoded')) {
        resolve(Object.fromEntries(new URLSearchParams(raw)))
        return
      }
      resolve(raw)
    })
    req.on('error', reject)
  })
}

export function bodyObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {}
  return body as Record<string, unknown>
}

/* ───────────────────────── 静态文件 ───────────────────────── */

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
}

export function serveStatic(res: ServerResponse, root: string, relative: string): boolean {
  const safe = path.normalize(relative).replace(/^(\.\.[/\\])+/, '')
  const file = path.join(root, safe)
  if (!file.startsWith(path.resolve(root)) || !existsSync(file) || !statSync(file).isFile()) return false
  const stat = statSync(file)
  res.writeHead(200, {
    'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': 'public, max-age=3600',
  })
  createReadStream(file).pipe(res)
  return true
}

/* ───────────────────────── 请求处理 ───────────────────────── */

const rateBuckets = new Map<string, { resetAt: number; count: number }>()

function rateLimited(key: string): boolean {
  const now = Date.now()
  const bucket = rateBuckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { resetAt: now + config.rateLimitWindowMs, count: 1 })
    return false
  }
  bucket.count += 1
  return bucket.count > config.rateLimitMax
}

setInterval(() => {
  const now = Date.now()
  for (const [key, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(key)
  }
}, 60_000).unref()

function corsHeaders(origin: string | undefined): Record<string, string> {
  const allowAll = config.corsOrigins.includes('*')
  const allowed = allowAll || (origin ? config.corsOrigins.includes(origin) : false)
  return {
    'access-control-allow-origin': allowed ? origin ?? '*' : config.corsOrigins[0] ?? '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-request-id',
    'access-control-expose-headers': 'x-request-id,x-ratelimit-remaining',
    vary: 'Origin',
  }
}

function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0]!.trim()
  return req.socket.remoteAddress ?? 'unknown'
}

export interface ServerOptions {
  router: Router
  /** 静态文件处理，返回 true 表示已处理 */
  onStatic?: (ctx: Context) => boolean
  onRequest?: (ctx: Context, status: number, ms: number) => void
}

export function createRequestHandler(options: ServerOptions) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const started = Date.now()
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    const cors = corsHeaders(origin)
    const requestId = String(req.headers['x-request-id'] ?? '') || `req_${Date.now().toString(36)}`
    const ip = clientIp(req)
    const method = (req.method ?? 'GET').toUpperCase()
    let status = 500

    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v)
    res.setHeader('x-request-id', requestId)
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')

    try {
      if (method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        status = 204
        return
      }

      if (rateLimited(`${ip}:${method === 'GET' ? 'read' : 'write'}`)) {
        throw new HttpError(429, '请求过于频繁，请稍后再试', 'RATE_LIMITED')
      }

      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
      const pathname = decodeURIComponent(url.pathname)

      // /api/docs 与 /api/openapi.json 由 index.ts 注册为普通路由
      const matched = options.router.match(method, pathname)
      const body =
        method === 'POST' || method === 'PUT' || method === 'PATCH' ? await readBody(req, config.bodyLimit) : {}

      const bearer = extractBearer(typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined)
      // SSE 无法设置 Authorization，允许用 query token 兜底
      const fallbackToken = url.searchParams.get('token') ?? undefined
      const auth = authenticate(bearer ?? fallbackToken)

      const ctx: Context = {
        req,
        res,
        url,
        method,
        params: matched?.params ?? {},
        query: url.searchParams,
        body,
        user: auth?.user ?? null,
        sessionId: auth?.sessionId ?? null,
        ip,
        requestId,
      }

      if (!matched) {
        if (options.onStatic?.(ctx)) {
          status = res.statusCode
          return
        }
        throw new HttpError(404, `接口不存在：${method} ${pathname}`, 'NOT_FOUND')
      }

      if (matched.route.meta.auth && !ctx.user) {
        throw new HttpError(401, '请先登录', 'UNAUTHORIZED')
      }
      if (matched.route.meta.admin && ctx.user?.role !== 'admin' && ctx.user?.role !== 'editor') {
        throw new HttpError(403, '需要管理员权限', 'FORBIDDEN')
      }

      const result = await matched.route.handler(ctx)
      status = res.statusCode
      if (!res.writableEnded && result !== undefined) {
        ok(res, result)
        status = res.statusCode
      }
    } catch (err) {
      const error = err as Error & { status?: number; code?: string; details?: unknown }
      status = error.status ?? (error instanceof HttpError ? error.status : 500)
      if (!res.writableEnded) {
        sendJson(res, status, {
          error: {
            code: error.code ?? 'INTERNAL_ERROR',
            message: status >= 500 ? '服务器内部错误' : error.message,
            ...(error.details === undefined ? {} : { details: error.details }),
          },
          requestId,
        })
      }
      if (status >= 500) console.error(`[${requestId}]`, err)
    } finally {
      options.onRequest?.(
        {
          req,
          res,
          url: new URL(req.url ?? '/', 'http://localhost'),
          method,
          params: {},
          query: new URLSearchParams(),
          body: {},
          user: null,
          sessionId: null,
          ip,
          requestId,
        },
        status,
        Date.now() - started,
      )
    }
  }
}
