import { createHmac, randomBytes } from 'node:crypto'
import type { User } from '@/types'

const fallbackSecret = randomBytes(32).toString('hex')
const anonCacheSecret = (process.env.ANON_CACHE_SECRET ?? '').trim() || fallbackSecret
const PRIVATE_PAGE_PATHS = /^\/(?:shelf|history|support|creator|settings|notifications|admin|editor|login|forgot-password)(?:\/|\.|$)/

export function isPrivatePage(request: Request) {
  return PRIVATE_PAGE_PATHS.test(new URL(request.url).pathname)
}

export function createNonce(): string {
  return randomBytes(18).toString('base64')
}

export function hasAuthCookie(request: Request): boolean {
  return /(?:^|;\s*)novelsite-(?:session|logout)=/.test(request.headers.get('cookie') ?? '')
}

/**
 * 匿名公开页面使用基于规范化 URL 的稳定 HMAC nonce，
 * 让同一路径的 SSR HTML / .data 响应体保持一致，便于 ETag、SWR 与 CDN 复用；
 * 私有路由、登录态请求与错误页仍由调用方使用随机 nonce。
 */
export function resolveRequestNonce(request: Request, session: { user: User | null; sessionId: string | null }): string {
  const method = request.method.toUpperCase()
  const url = new URL(request.url)
  const anonymousPublic = (method === 'GET' || method === 'HEAD')
    && !isPrivatePage(request) && !/^\/u(?:\/|\.|$)/.test(url.pathname)
    && !hasAuthCookie(request)
    && !session.user
    && !session.sessionId
  if (!anonymousPublic) return createNonce()
  return createHmac('sha256', anonCacheSecret)
    .update(`${url.pathname}${url.search}`)
    .digest('base64url')
    .slice(0, 24)
}

export async function loadSession(request: Request): Promise<{ user: User | null; sessionId: string | null }> {
  if (request.headers.get('cookie')?.split(';').some((part) => part.trim().startsWith('novelsite-logout='))) return { user: null, sessionId: null }
  const cookie = request.headers.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith('novelsite-session='))
  if (!cookie) return { user: null, sessionId: null }
  const base = (process.env.API_URL ?? process.env.PUBLIC_API_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '')
  try {
    const response = await fetch(`${base}/api/v1/auth/session`, { headers: { cookie, ...(request.headers.get('x-request-id') ? { 'x-request-id': request.headers.get('x-request-id')! } : {}) }, cache: 'no-store', signal: AbortSignal.timeout(4000) })
    if (!response.ok) throw new Error('session unavailable')
    const payload = (await response.json()).data
    if (!payload || !('user' in payload) || !('sessionId' in payload)) throw new Error('invalid session')
    return payload
  } catch {
    throw new Response('无法确认登录状态，请稍后重试。', { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  }
}
