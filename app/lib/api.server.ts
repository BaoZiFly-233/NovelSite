import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

const API_URL = (process.env.API_URL ?? process.env.PUBLIC_API_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '')
const requests = new AsyncLocalStorage<{ requestId: string; signal: AbortSignal }>()

export function withApiRequest<T>(request: Request, load: () => Promise<T>): Promise<T> {
  const incomingId = request.headers.get('x-request-id')
  const requestId = incomingId && /^[\w.-]{1,128}$/.test(incomingId) ? incomingId : randomUUID()
  return requests.run({ requestId, signal: request.signal }, load)
}

function apiError(status: number, requestId: string): Response {
  return new Response(status === 404 ? '请求的内容不存在或尚未公开。' : '服务暂时不可用，请稍后重试。', {
    status,
    statusText: status === 404 ? 'Not Found' : 'Service Unavailable',
    headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
  })
}

async function apiEnvelope<T>(path: string, extraHeaders: Record<string, string> = {}): Promise<T> {
  const context = requests.getStore()
  const requestId = context?.requestId ?? randomUUID()
  const timeout = AbortSignal.timeout(4000)
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: { accept: 'application/json', 'x-request-id': requestId, ...extraHeaders },
      signal: context ? AbortSignal.any([context.signal, timeout]) : timeout,
    })
    if (!res.ok) throw apiError(res.status === 404 ? 404 : 503, requestId)
    const payload: unknown = await res.json()
    if (!payload || typeof payload !== 'object' || !('data' in payload) || payload.data == null) {
      throw apiError(503, requestId)
    }
    return payload as T
  } catch (error) {
    if (error instanceof Response) throw error
    throw apiError(503, requestId)
  }
}

export interface PageMeta {
  categories?: import('../../shared/contracts/guide').CategoryCount[]
  page: number
  pageSize: number
  total: number
  totalPages: number
  hasMore: boolean
}

export interface PageEnvelope<T> {
  data: T[]
  meta: PageMeta
}

export async function apiGetPaged<T>(path: string): Promise<PageEnvelope<T>> {
  const payload = await apiEnvelope<PageEnvelope<T>>(path)
  if (!Array.isArray(payload.data) || !payload.meta || !Number.isInteger(payload.meta.totalPages)) {
    throw apiError(503, requests.getStore()?.requestId ?? randomUUID())
  }
  return payload
}

export async function apiGet<T>(path: string, extraHeaders?: Record<string, string>): Promise<T> {
  return (await apiEnvelope<{ data: T }>(path, extraHeaders)).data
}
