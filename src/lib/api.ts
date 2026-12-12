/**
 * 前端到后端的轻量桥接层。
 *
 * 目前前端仍以 localStorage 为主；上传/登录联调需要一个后端令牌。
 * 正式接入时把 ensureToken 换成真实登录流程即可，ImageUpload 不用改。
 */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
const TOKEN_KEY = 'zhiyuan-api-token'

export interface ApiAuthResult {
  token: string
  expiresAt: string
  user: import('@/types').User
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export function assetUrl(path: string): string {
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
  else window.localStorage.removeItem(TOKEN_KEY)
}

async function ensureToken(): Promise<string> {
  const value = token()
  if (!value) throw new Error('请先登录后再上传')
  return value
}

async function readError(res: Response, fallback: string): Promise<string> {
  const payload = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
  return payload?.error?.message ?? fallback
}

export async function apiLogin(login: string, password: string): Promise<ApiAuthResult> {
  const res = await fetch(apiUrl('/api/v1/auth/login'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login, password }),
  })
  if (!res.ok) throw new Error(await readError(res, '登录失败'))
  const payload = (await res.json()) as { data?: ApiAuthResult }
  if (!payload.data?.token) throw new Error('登录返回异常')
  setApiToken(payload.data.token)
  return payload.data
}

export async function apiRegister(input: { name: string; password: string; handle?: string; email?: string }): Promise<ApiAuthResult> {
  const res = await fetch(apiUrl('/api/v1/auth/register'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error(await readError(res, '注册失败'))
  const payload = (await res.json()) as { data?: ApiAuthResult }
  if (!payload.data?.token) throw new Error('注册返回异常')
  setApiToken(payload.data.token)
  return payload.data
}

export async function apiMe(): Promise<import('@/types').User | null> {
  const bearer = token()
  if (!bearer) return null
  const res = await fetch(apiUrl('/api/v1/auth/me'), {
    headers: { authorization: `Bearer ${bearer}` },
  })
  if (res.status === 401 || res.status === 403) {
    setApiToken(null)
    return null
  }
  if (!res.ok) return null
  const payload = (await res.json()) as { data?: import('@/types').User }
  return payload.data ?? null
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

export async function apiUpdateProfile(patch: Record<string, unknown>): Promise<import('@/types').User | null> {
  const bearer = token()
  if (!bearer) return null
  const res = await fetch(apiUrl('/api/v1/users/me'), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new Error(await readError(res, '保存失败'))
  const payload = (await res.json()) as { data?: import('@/types').User }
  return payload.data ?? null
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

export async function uploadImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('只能上传图片')
  if (file.size > 4 * 1024 * 1024) throw new Error('图片不能超过 4MB')

  const dataUrl = await readAsDataUrl(file)
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const send = async (bearer: string) =>
    fetch(apiUrl('/api/v1/uploads'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({ mimeType: file.type, data: base64 }),
    })

  const tokenValue = await ensureToken()
  const res = await send(tokenValue)
  if (res.status === 401 || res.status === 403) {
    setApiToken(null)
    throw new Error('登录已过期，请重新登录')
  }
  if (!res.ok) throw new Error(await readError(res, '上传失败'))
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

/** 创建作品（需要登录）；未登录后端时返回 null，由调用方回退到本地演示数据 */
export async function apiCreateBook(input: ApiBookInput): Promise<import('@/types').Book | null> {
  const bearer = token()
  if (!bearer) return null
  const res = await fetch(apiUrl('/api/v1/books'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error(await readError(res, '创建失败'))
  const payload = (await res.json()) as { data?: import('@/types').Book }
  return payload.data ?? null
}

/** 编辑作品（作者、编辑、管理员）；失败时抛出带 status 的错误 */
export async function apiPatchBook(id: string, patch: Record<string, unknown>): Promise<import('@/types').Book> {
  const bearer = await ensureToken()
  const res = await fetch(apiUrl(`/api/v1/books/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify(patch),
  })
  if (!res.ok) {
    throw Object.assign(new Error(await readError(res, '保存失败')), { status: res.status })
  }
  const payload = (await res.json()) as { data?: import('@/types').Book }
  if (!payload.data) throw new Error('保存返回异常')
  return payload.data
}
