import type { Book, Chapter, User } from '@/types'
import { createReadPool } from './inflight'
import type { Illustration } from '../../shared/contracts/reader'

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
export const TOKEN_KEY = 'zhiyuan-api-token'
export const SESSION_KEY = 'zhiyuan-session-id'
const LOGOUT_KEY = 'zhiyuan-pending-logout'
let sessionId: string | null = null
let sessionRevision = 0
let mutations = Promise.resolve()

export interface ApiAuthResult {
  sessionId: string
  expiresAt: string
  user: import('@/types').User
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export function assetUrl(path: string): string {
  if (path.startsWith('/hero/') || path.startsWith('/tieba/')) return path
  if (!path || /^(https?:|data:|blob:)/.test(path)) return path
  return API_BASE ? `${API_BASE}${path.startsWith('/') ? path : `/${path}`}` : path
}

export function getApiToken(): string | null {
  return typeof window === 'undefined' ? null : sessionId
}

function token(): string | null {
  return getApiToken()
}

export function setApiToken(value: string | null, publish = true): void {
  if (typeof window === 'undefined') return
  const changed = sessionId !== value
  sessionId = value
  if (changed) sessionRevision += 1
  try {
    window.localStorage.removeItem(TOKEN_KEY)
    if (publish) {
      if (value) window.localStorage.setItem(SESSION_KEY, value)
      else window.localStorage.removeItem(SESSION_KEY)
    }
  } catch {}
  if (changed || !value) window.dispatchEvent(new Event('session-ended'))
}

function mutateSession<Result>(action: () => Promise<Result>): Promise<Result> {
  const execute = () => typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('novelsite:session', action) : action()
  const result = mutations.then(execute, execute)
  mutations = result.then(() => {}, () => {})
  return result
}

export interface BrowserSession { user: User | null; sessionId: string | null }

export async function restoreApiSession(): Promise<BrowserSession> {
  let legacy: string | null = null
  try { legacy = localStorage.getItem(TOKEN_KEY) } catch {}
  return mutateSession(async () => {
    const revision = sessionRevision
    let pendingLogout: string | null = null
    try { pendingLogout = localStorage.getItem(LOGOUT_KEY) } catch {}
    if (pendingLogout) {
      await finishLogout(pendingLogout)
    }
    let response = await fetch(apiUrl('/api/v1/auth/session'), { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw await readError(response, '无法确认登录状态')
    let result = (await response.json()).data as BrowserSession
    if (!result.user && legacy) {
      response = await fetch(apiUrl('/api/v1/auth/session'), { method: 'POST', credentials: 'include', headers: { 'x-session-mode': 'cookie', authorization: `Bearer ${legacy}` }, signal: AbortSignal.timeout(10_000) })
      if (response.ok) result = (await response.json()).data as BrowserSession
      else if (response.status !== 401) throw await readError(response, '无法迁移登录状态')
    }
    if (revision !== sessionRevision) throw new Error('登录账号已更改')
    setApiToken(result.sessionId)
    return result
  })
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

const PUBLIC_AUTH_PATHS = new Set(['login', 'register', 'reset-password', 'email-code'])

export async function authPost<Result>(path: string, body: unknown): Promise<Result> {
  const bearer = PUBLIC_AUTH_PATHS.has(path) ? null : token()
  const res = await fetch(apiUrl('/api/v1/auth/' + path), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', 'x-session-mode': 'cookie', ...(bearer ? { 'x-session-id': bearer } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    const error = await readError(res, '请求失败，请稍后重试')
    if (bearer && (res.status === 401 || error.code === 'SESSION_CHANGED') && bearer === token()) setApiToken(null)
    throw error
  }
  return (await res.json()).data as Result
}

async function authenticate(action: 'login' | 'register', body: unknown) {
  return mutateSession(async () => {
    const previous = token()
    const result = await authPost<ApiAuthResult>(action, body)
    if (previous !== token()) throw new Error('登录账号已更改，请刷新页面')
    if (!result?.sessionId || typeof result.sessionId !== 'string' || !result.user?.id || !result.user.handle ||
      !result.user.name || !['reader', 'author', 'admin'].includes(result.user.role) || !(Date.parse(result.expiresAt) > Date.now())) {
      throw new Error('未收到登录确认，请重新登录')
    }
    setApiToken(result.sessionId)
    try { localStorage.removeItem(LOGOUT_KEY) } catch {}
    document.cookie = 'novelsite-logout=; Path=/; Max-Age=0; SameSite=Lax'
    return result
  })
}

export function apiLogin(login: string, password: string, factorCode?: string, remember = false) {
  return authenticate('login', { login, password, factorCode, remember })
}

export function apiRegister(input: { name: string; password: string; handle?: string; email?: string; code?: string; invitation?: string }) {
  return authenticate('register', input)
}

export function saveSticker(url: string, saved: boolean, commentId?: string) {
  return apiRequest<string[]>('me/stickers', 'PUT', { url, saved, commentId })
}

function withDeadline(ms: number, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, deadline]) : deadline
}

const readPublic = createReadPool()

export function publicEnvelope<T>(path: string, signal?: AbortSignal, method = 'GET'): Promise<T> {
  const url = apiUrl('/api/v1/' + path)
  const load = async (source?: AbortSignal) => {
    const response = await fetch(url, { method, credentials: 'omit', signal: withDeadline(15_000, source) })
    if (!response.ok) throw await readError(response, '加载失败')
    return await response.json() as T
  }
  const resource = path.split('?', 1)[0]!
  const shareable = /^(?:books(?:\/[^/]+(?:\/chapters)?)?|book-tags|comments\/(?:discussion|paragraph-stats\/[^/]+)|chapters\/[^/]+\/danmaku)$/.test(resource)
  return method === 'GET' && shareable ? readPublic(url, load, signal) : load(signal)
}

export async function publicRequest<T>(path: string, method = 'GET', signal?: AbortSignal): Promise<T> {
  return (await publicEnvelope<{ data: T }>(path, signal, method)).data
}

export interface ApiPage<T> {
  data: T[]
  meta: { page: number; pageSize: number; total: number; totalPages: number; hasMore: boolean }
}

async function apiEnvelope<T>(path: string, method: string, body?: unknown, signal?: AbortSignal) {
  const bearer = await ensureToken()
  const multipart = body instanceof FormData
  const res = await fetch(apiUrl('/api/v1/' + path), {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: { 'x-session-mode': 'cookie', 'x-session-id': bearer, ...(body === undefined || multipart ? {} : { 'content-type': 'application/json' }) },
    body: multipart ? body : JSON.stringify(body),
    signal: withDeadline(20_000, signal),
    keepalive: method === 'PUT' && path.startsWith('me/progress/'),
  })
  if (!res.ok) {
    const error = await readError(res, '请求失败，请稍后重试')
    if ((res.status === 401 || error.code === 'SESSION_CHANGED') && bearer === token()) setApiToken(null)
    throw error
  }
  const payload = await res.json() as { data: T; meta?: ApiPage<unknown>['meta'] }
  if (bearer !== token()) throw new Error('登录账号已更改')
  if (payload.data === undefined) throw new Error('服务器返回异常')
  return payload
}

export async function apiRequest<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  return (await apiEnvelope<T>(path, method, body, signal)).data
}

export async function apiPage<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<ApiPage<T>> {
  const { data, meta } = await apiEnvelope<T[]>(path, method, body, signal)
  if (!Array.isArray(data) || !meta || !Number.isSafeInteger(meta.page) || meta.page < 1 ||
      !Number.isSafeInteger(meta.pageSize) || meta.pageSize < 1 || !Number.isSafeInteger(meta.total) || meta.total < 0 ||
      meta.totalPages !== Math.max(1, Math.ceil(meta.total / meta.pageSize)) || meta.hasMore !== (meta.page < meta.totalPages)) {
    throw new Error('服务器返回的分页信息不完整')
  }
  return { data, meta }
}

export async function downloadWork(bookId: string, format: string, signal: AbortSignal) {
  const session = await ensureToken()
  const res = await fetch(apiUrl('/api/v1/creator/books/' + encodeURIComponent(bookId) + '/export?format=' + encodeURIComponent(format)), {
    credentials: 'include', cache: 'no-store', signal: withDeadline(120_000, signal),
    headers: { 'x-session-mode': 'cookie', 'x-session-id': session },
  })
  if (!res.ok) {
    const error = await readError(res, '导出失败，请稍后重试')
    if ((res.status === 401 || error.code === 'SESSION_CHANGED') && session === token()) setApiToken(null)
    throw error
  }
  const file = await res.blob()
  if (session !== token() || signal.aborted) throw new Error('当前下载已取消')
  if (!file.size || !res.headers.get('content-disposition')?.startsWith('attachment')) throw new Error('未收到作品文件')
  return file
}

export function apiMe() {
  return apiRequest<User>('auth/me')
}

export async function apiLogout(): Promise<void> {
  const bearer = token()
  try { if (bearer) localStorage.setItem(LOGOUT_KEY, bearer) } catch {}
  if (bearer) document.cookie = `novelsite-logout=${encodeURIComponent(bearer)}; Path=/; SameSite=Lax`
  setApiToken(null)
  if (!bearer) return
  await mutateSession(() => finishLogout(bearer))
}

async function finishLogout(bearer: string): Promise<void> {
  const response = await fetch(apiUrl('/api/v1/auth/logout'), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
    headers: { 'x-session-mode': 'cookie', 'x-session-id': bearer },
  })
  if (!response.ok && response.status !== 401 && response.status !== 409) throw await readError(response, '退出未完成，请联网后重试')
  try { if (localStorage.getItem(LOGOUT_KEY) === bearer) localStorage.removeItem(LOGOUT_KEY) } catch {}
  document.cookie = 'novelsite-logout=; Path=/; Max-Age=0; SameSite=Lax'
}

export function apiUpdateProfile(patch: Record<string, unknown>) {
  return apiRequest<User>('users/me', 'PATCH', patch)
}

type ImagePurpose = 'image' | 'avatar' | 'cover' | 'banner' | 'comic'

async function uploadAsset(file: File, purpose: ImagePurpose, signal?: AbortSignal) {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('只支持 PNG / JPEG / WebP / GIF 图片')
  if (file.size > 4 * 1024 * 1024) throw new Error('图片不能超过 4MB')

  const form = new FormData()
  form.set('file', file)
  form.set('purpose', purpose)
  const send = async (bearer: string) =>
    fetch(apiUrl(purpose === 'comic' ? '/api/v1/creator/comic-pages' : '/api/v1/uploads'), {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'x-session-mode': 'cookie', 'x-session-id': bearer },
      body: form,
      signal: withDeadline(60_000, signal),
    })

  const tokenValue = await ensureToken()
  const res = await send(tokenValue)
  if (token() !== tokenValue) throw new Error('登录账号已更改')
  if (res.status === 401) {
    setApiToken(null)
    throw new Error('登录已过期，请重新登录')
  }
  if (!res.ok) {
    const error = await readError(res, '上传失败')
    if (error.code === 'SESSION_CHANGED' && token() === tokenValue) setApiToken(null)
    throw error
  }
  const payload = (await res.json()) as { data?: { url?: string; width?: number; height?: number } }
  if (token() !== tokenValue) throw new Error('登录账号已更改')
  const url = payload.data?.url
  if (!url) throw new Error('上传返回异常')
  return { ...payload.data, url }
}

export async function uploadImage(file: File, purpose: ImagePurpose = 'image', signal?: AbortSignal, rawPath = false): Promise<string> {
  const { url } = await uploadAsset(file, purpose, signal)
  return rawPath ? url : assetUrl(url)
}

export async function uploadIllustration(file: File, signal: AbortSignal) {
  const { url, width, height } = await uploadAsset(file, 'comic', signal)
  if (!width || !height) throw new Error('无法确认图片尺寸')
  return { url, width, height }
}

export interface ApiBookInput {
  title: string
  format?: Book['format']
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

export async function apiPublishChapter(bookId: string, title: string, content: string, requestId: string, illustrations?: Illustration[]) {
  const result = await apiRequest<{ chapter: Chapter }>('books/' + encodeURIComponent(bookId) + '/chapters', 'POST', { title, content, requestId, illustrations })
  if (!result?.chapter?.id || result.chapter.bookId !== bookId) throw new Error('未收到发布确认，请核对作品目录')
  return result.chapter
}

export async function apiPublishComic(bookId: string, title: string, pages: string[], requestId: string, signal: AbortSignal) {
  const result = await apiRequest<{ chapter: Chapter }>(`books/${encodeURIComponent(bookId)}/chapters`, 'POST', { title, pages, requestId }, signal)
  const chapter = result?.chapter
  if (!chapter?.id || chapter.bookId !== bookId || chapter.pageCount !== pages.length) throw new Error('未收到完整发布确认，请核对作品目录')
  return chapter
}

export function apiPatchBook(id: string, patch: Record<string, unknown>) {
  return apiRequest<Book>('books/' + encodeURIComponent(id), 'PATCH', patch)
}
