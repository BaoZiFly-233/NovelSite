import { createReadStream, statSync } from 'node:fs'
import path from 'node:path'
import { isIP } from 'node:net'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

import { config } from '../config.ts'
import type { AuthUser } from '../types.ts'
import { authenticate, extractBearer } from './auth.ts'
import { pageMeta, type PageInput } from './utils.ts'
import { RateLimiter } from './rate-limit.ts'
import { browserSession, cookieToken, trustedWriteSource } from './session.ts'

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
        try {
          params[key] = decodeURIComponent(m[i + 1] ?? '')
        } catch {
          throw new HttpError(400, '请求路径编码无效', 'INVALID_URL')
        }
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
  if (String(req.headers['content-type'] ?? '').startsWith('multipart/form-data')) return readMultipart(req, limit)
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

async function readMultipart(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  let size = 0
  const body = (Readable.toWeb(req) as ReadableStream<Uint8Array>).pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength
      if (size > limit) throw new HttpError(413, '请求体过大', 'PAYLOAD_TOO_LARGE')
      controller.enqueue(chunk)
    },
  }))
  try {
    const request = new Request('http://localhost/uploads', { method: 'POST', headers: { 'content-type': String(req.headers['content-type']) }, body, duplex: 'half' } as RequestInit)
    const form = await request.formData()
    const fields = Object.fromEntries(form)
    const images = form.getAll('image')
    return images.length > 1 ? { ...fields, image: images } : fields
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, '上传表单格式不正确', 'INVALID_DATA')
  }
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

const CONTENT_HASHED_IMAGE = /^[0-9a-f]{64}(?:-480)?\.webp$/i
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
const STATIC_CACHE = 'public, max-age=3600'

/** 静态文件：单次 stat，支持 ETag / Last-Modified / 304 / HEAD，内容哈希图片长期 immutable。 */
export function serveStatic(req: IncomingMessage, res: ServerResponse, root: string, relative: string): boolean {
  const method = (req.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') return false
  const resolvedRoot = path.resolve(root)
  let file: string
  try {
    const safe = path.normalize(relative).replace(/^(\.\.[/\\])+/, '')
    file = path.resolve(resolvedRoot, safe)
  } catch {
    return false
  }
  if (file === resolvedRoot || !file.startsWith(resolvedRoot + path.sep)) return false
  let stat
  try {
    stat = statSync(file)
  } catch {
    return false
  }
  if (!stat.isFile()) return false
  const basename = path.basename(file)
  const hashed = CONTENT_HASHED_IMAGE.test(basename)
  const cacheControl = hashed ? IMMUTABLE_CACHE : STATIC_CACHE
  const etag = hashed
    ? `"${basename.slice(0, -'.webp'.length)}"`
    : `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
  const lastModified = stat.mtime.toUTCString()
  const baseHeaders = {
    'cache-control': cacheControl,
    etag,
    'last-modified': lastModified,
  }
  const incomingMatch = req.headers['if-none-match']
  const matchHeader = Array.isArray(incomingMatch) ? incomingMatch.join(',') : incomingMatch
  let notModified = false
  if (matchHeader) {
    const tokens = matchHeader.split(',').map((tag) => tag.trim()).filter(Boolean)
    notModified = tokens.includes('*') || tokens.some((tag) => tag.replace(/^W\//, '') === etag)
  } else {
    const incomingSince = req.headers['if-modified-since']
    const sinceHeader = Array.isArray(incomingSince) ? incomingSince[0] : incomingSince
    if (sinceHeader) {
      const since = Date.parse(sinceHeader)
      if (Number.isFinite(since) && Math.floor(stat.mtimeMs / 1000) <= Math.floor(since / 1000)) notModified = true
    }
  }
  if (notModified) {
    res.writeHead(304, baseHeaders)
    res.end()
    return true
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': stat.size,
    ...baseHeaders,
  })
  if (method === 'HEAD') {
    res.end()
    return true
  }
  const stream = createReadStream(file)
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Not found')
    } else res.destroy()
  })
  stream.pipe(res)
  return true
}

/* ───────────────────────── 请求处理 ───────────────────────── */

const reads = new RateLimiter(config.rateLimitWindowMs, 50_000)
const writes = new RateLimiter(config.rateLimitWindowMs, 25_000)
const actions = new RateLimiter(config.rateLimitWindowMs, 25_000)
const rateCleanup = setInterval(() => {
  for (const limiter of [reads, writes, actions]) limiter.cleanup()
}, 60_000)
rateCleanup.unref()

export function stopHttpMaintenance(): void {
  clearInterval(rateCleanup)
}

export function appendVary(res: ServerResponse, ...fields: string[]): void {
  const existing = res.getHeader('vary')
  const parts = new Set(
    (Array.isArray(existing) ? existing.join(',') : String(existing ?? ''))
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  for (const field of fields) {
    if (field && ![...parts].some((item) => item.toLowerCase() === field.toLowerCase())) parts.add(field)
  }
  if (parts.size) res.setHeader('vary', [...parts].join(', '))
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  const allowAll = config.corsOrigins.includes('*')
  if (allowAll) {
    return {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'access-control-allow-headers': 'content-type,authorization,x-request-id,x-session-mode,x-session-id',
      'access-control-expose-headers': 'x-request-id,x-ratelimit-remaining,retry-after',
    }
  }
  const allowed = origin ? config.corsOrigins.includes(origin) : false
  return {
    'access-control-allow-origin': allowed && origin ? origin : config.corsOrigins[0] ?? '',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-request-id,x-session-mode,x-session-id',
    'access-control-expose-headers': 'x-request-id,x-ratelimit-remaining,retry-after',
    vary: 'Origin',
  }
}

function safeParseUrl(req: IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  } catch {
    return null
  }
}

function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-real-ip']
  if (config.trustProxy && typeof forwarded === 'string' && isIP(forwarded)) return forwarded
  return req.socket.remoteAddress ?? 'unknown'
}

export interface ServerOptions {
  router: Router
  /** 静态文件处理，返回 true 表示已处理 */
  onStatic?: (ctx: Context) => boolean
  onRequest?: (ctx: Context, status: number, ms: number, route: string) => void
}

export function createRequestHandler(options: ServerOptions) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const started = performance.now()
    let route = 'unmatched'
    const rateLimited = (key: string, max: number, limiter = actions) => {
      const result = limiter.consume(key, max)
      res.setHeader('x-ratelimit-remaining', result.remaining)
      if (result.limited) res.setHeader('retry-after', result.retrySeconds)
      return result.limited
    }
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    const cors = corsHeaders(origin)
    const requestId = String(req.headers['x-request-id'] ?? '') || `req_${Date.now().toString(36)}`
    const ip = clientIp(req)
    const method = (req.method ?? 'GET').toUpperCase()
    let status = 500
    let parsedUrl: URL | null = null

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

      if (rateLimited(ip, config.rateLimitMax, method === 'GET' || method === 'HEAD' ? reads : writes)) {
        throw new HttpError(429, '请求过于频繁，请稍后再试', 'RATE_LIMITED')
      }

      const url = safeParseUrl(req)
      if (!url) throw new HttpError(400, '请求地址无效', 'INVALID_URL')
      parsedUrl = url
      const rawPathname = url.pathname

      // /api/docs 与 /api/openapi.json 由 index.ts 注册为普通路由
      const matched = options.router.match(method, rawPathname)
      const cookie = cookieToken(req)
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && (cookie || browserSession(req) || origin || req.headers['sec-fetch-site']) && !trustedWriteSource(req)) {
        throw new HttpError(403, '请求来源不受信任', 'UNTRUSTED_ORIGIN')
      }
      const authPath = matched?.route.pattern ?? ''
      route = authPath || 'unmatched'
      if (matched?.route.meta.auth) res.setHeader('cache-control', 'private, no-store')
      if (method !== 'GET' && method !== 'HEAD') {
        const sensitive = authPath === '/api/v1/uploads' ? ['upload', 12] as const
          : authPath === '/api/v1/support' ? ['support', 12] as const
          : authPath === '/api/v1/support/:id/mail/:message' ? ['support-retry', 12] as const
          : authPath === '/api/v1/support/:id' ? ['support-reply', 40] as const
          : authPath === '/api/v1/me/tieba' && method === 'POST' ? ['tieba-proof', 12] as const
          : authPath === '/api/v1/notifications/stream-ticket' ? ['stream-ticket', 30] as const
            : /\/(comments|reviews|posts|danmaku)(\/|$)/.test(authPath) ? ['social', 40] as const : null
        if (sensitive && rateLimited(`${ip}:${sensitive[0]}`, sensitive[1])) throw new HttpError(429, '操作频繁，请稍后再试', 'RATE_LIMITED')
      }
      const isAuth = authPath?.startsWith('/api/v1/auth/')
      if (authPath.startsWith('/api/v1/notifications') && !res.hasHeader('cache-control')) res.setHeader('cache-control', 'no-store')
      if (authPath?.startsWith('/api/v1/me/tieba') || authPath?.startsWith('/api/v1/admin/tieba-applications') || authPath?.startsWith('/api/v1/users/')) {
        res.setHeader('cache-control', 'no-store')
      }
      if (isAuth) {
        res.setHeader('cache-control', 'no-store')
        const limits: Record<string, number> = { register: 10, login: 20, factor: 10, closure: 5, invitations: 10, 'change-password': 8, 'email-code': 6, 'reset-password': 10, 'bind-email': 8 }
        const limit = limits[authPath.slice('/api/v1/auth/'.length)]
        if (method === 'POST' && limit && rateLimited(`${ip}:${authPath}`, limit)) {
          throw new HttpError(429, '操作频繁，请稍后再试', 'RATE_LIMITED')
        }
      }
      const body =
        method === 'POST' || method === 'PUT' || method === 'PATCH' ? await readBody(req, isAuth ? Math.min(16_384, config.bodyLimit) : config.bodyLimit) : {}

      const bearer = extractBearer(typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined)
      const auth = authenticate(bearer ?? cookie)
      if (auth && !res.hasHeader('cache-control')) res.setHeader('cache-control', 'private, no-store')
      if (authPath === '/api/v1/creator/comic-pages' && auth && rateLimited(`comic-pages:${auth.user.id}`, 120)) {
        throw new HttpError(429, '画页上传频繁，请稍后重试剩余页', 'RATE_LIMITED')
      }
      if (req.headers['x-session-id'] && req.headers['x-session-id'] !== auth?.sessionId) {
        throw new HttpError(409, '登录账号已更改，请刷新页面', 'SESSION_CHANGED')
      }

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
        throw new HttpError(404, `接口不存在：${method} ${rawPathname}`, 'NOT_FOUND')
      }

      if (matched.route.meta.auth && !ctx.user) {
        throw new HttpError(401, '请先登录', 'UNAUTHORIZED')
      }
      if (matched.route.meta.admin && ctx.user?.role !== 'admin') {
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
      const logUrl = parsedUrl ?? new URL('/', 'http://localhost')
      options.onRequest?.(
        {
          req,
          res,
          url: logUrl,
          method,
          params: {},
          query: logUrl.searchParams,
          body: {},
          user: null,
          sessionId: null,
          ip,
          requestId,
        },
        status,
        Math.round((performance.now() - started) * 100) / 100,
        route,
      )
    }
  }
}
