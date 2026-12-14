import type { User } from '@/types'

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
