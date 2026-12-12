import type { Book, Chapter, User } from '@/types'

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
export const TOKEN_KEY = 'zhiyuan-api-token'

export interface ApiAuthResult {
  token: string
  expiresAt: string
  user: import('@/types').User
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export function assetUrl(path: string): string {
  if (path.startsWith('/hero/')) return path
  if (!path || /^(https?:|data:|blob:)/.test(path)) return path
  return API_BASE ? `${API_BASE}${path.startsWith('/') ? path : `/${path}`}` : path
}

export function getApiToken(): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(TOKEN_KEY)
}

function token(): string | null {
  return getApiToken()
}

export function setApiToken(value: string | null): void {
  if (typeof window === 'undefined') return
  if (value) window.localStorage.setItem(TOKEN_KEY, value)
  else {
    window.localStorage.removeItem(TOKEN_KEY)
    window.dispatchEvent(new Event('session-ended'))
  }
}

async function ensureToken(): Promise<string> {
  const value = token()
  if (!value) throw new Error('请先登录')
  return value
}

export class ApiError extends Error {
  code: string
  constructor(message: string, code: string) {
    super(message)
    this.code = code
  }
}

async function readError(res: Response, fallback: string) {
  const payload = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
  return new ApiError(payload?.error?.message ?? fallback, payload?.error?.code ?? 'REQUEST_FAILED')
}

export async function authPost<Result>(path: string, body: unknown): Promise<Result> {
  const res = await fetch(apiUrl('/api/v1/auth/' + path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw await readError(res, '请求失败，请稍后重试')
  return (await res.json()).data as Result
}

async function authenticate(action: 'login' | 'register', body: unknown) {
  const previous = token()
  const result = await authPost<ApiAuthResult>(action, body)
  if (previous !== token()) throw new Error('登录账号已更改，请刷新页面')
  if (!result?.token || typeof result.token !== 'string' || !result.user?.id || !result.user.handle ||
    !result.user.name || !['reader', 'author', 'admin'].includes(result.user.role) || !(Date.parse(result.expiresAt) > Date.now())) {
    throw new Error('未收到登录确认，请重新登录')
  }
  setApiToken(result.token)
  return result
}

export function apiLogin(login: string, password: string) {
  return authenticate('login', { login, password })
}

export function apiRegister(input: { name: string; password: string; handle?: string; email?: string; code?: string }) {
  return authenticate('register', input)
}

export async function publicRequest<T>(path: string, method = 'GET', signal?: AbortSignal): Promise<T> {
  const response = await fetch(apiUrl('/api/v1/' + path), { method, signal: signal ?? AbortSignal.timeout(15_000) })
  if (!response.ok) throw await readError(response, '加载失败')
  return (await response.json()).data as T
}

export async function apiRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const bearer = await ensureToken()
  const res = await fetch(apiUrl('/api/v1/' + path), {
    method,
    headers: { authorization: 'Bearer ' + bearer, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    keepalive: method === 'PUT' && path.startsWith('me/progress/'),
  })
  if (!res.ok) {
    const error = await readError(res, '请求失败，请稍后重试')
    if (res.status === 401 && error.code === 'UNAUTHORIZED' && bearer === token()) setApiToken(null)
    throw error
  }
  const payload = await res.json() as { data?: T }
  if (bearer !== token()) throw new Error('登录账号已更改')
  if (payload.data === undefined) throw new Error('服务器返回异常')
  return payload.data
}

export function apiMe() {
  return apiRequest<User>('auth/me')
}

export async function apiLogout(): Promise<void> {
  const bearer = token()
  setApiToken(null)
  if (!bearer) return
  try {
    await fetch(apiUrl('/api/v1/auth/logout'), {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}` },
    })
  } catch {
    /* 网络失败也清除本地令牌 */
  }
}

export function apiUpdateProfile(patch: Record<string, unknown>) {
  return apiRequest<User>('users/me', 'PATCH', patch)
}

export async function uploadImage(file: File, purpose: 'image' | 'avatar' | 'cover' = 'image'): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('只支持 PNG / JPEG / WebP / GIF 图片')
  if (file.size > 4 * 1024 * 1024) throw new Error('图片不能超过 4MB')

  const form = new FormData()
  form.set('file', file)
  form.set('purpose', purpose)
  const send = async (bearer: string) =>
    fetch(apiUrl('/api/v1/uploads'), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${bearer}`,
      },
      body: form,
    })

  const tokenValue = await ensureToken()
  const res = await send(tokenValue)
  if (token() !== tokenValue) throw new Error('登录账号已更改')
  if (res.status === 401) {
    setApiToken(null)
    throw new Error('登录已过期，请重新登录')
  }
  if (!res.ok) throw await readError(res, '上传失败')
  const payload = (await res.json()) as { data?: { url?: string } }
  const url = payload.data?.url
  if (!url) throw new Error('上传返回异常')
  return assetUrl(url)
}

export interface ApiBookInput {
  title: string
  category: string
  tags?: string[]
  synopsis: string
  tagline?: string
  coverUrl?: string
}

export async function apiCreateBook(input: ApiBookInput) {
  const book = await apiRequest<Book>('books', 'POST', input)
  if (!book?.id) throw new Error('未收到作品编号，请核对作品列表')
  return book
}

export async function apiPublishChapter(bookId: string, title: string, content: string, requestId: string) {
  const result = await apiRequest<{ chapter: Chapter }>('books/' + encodeURIComponent(bookId) + '/chapters', 'POST', { title, content, requestId })
  if (!result?.chapter?.id || result.chapter.bookId !== bookId) throw new Error('未收到发布确认，请核对作品目录')
  return result.chapter
}

export function apiPatchBook(id: string, patch: Record<string, unknown>) {
  return apiRequest<Book>('books/' + encodeURIComponent(id), 'PATCH', patch)
}
