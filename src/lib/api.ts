/**
 * 前端到后端的轻量桥接层。
 *
 * 目前前端仍以 localStorage 为主；上传/登录联调需要一个后端令牌。
 * 正式接入时把 ensureToken 换成真实登录流程即可，ImageUpload 不用改。
 */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
const TOKEN_KEY = 'zhiyuan-api-token'

export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export function assetUrl(path: string): string {
  if (!path || /^(https?:|data:|blob:)/.test(path)) return path
  return API_BASE ? `${API_BASE}${path.startsWith('/') ? path : `/${path}`}` : path
}

function token(): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(TOKEN_KEY)
}

export function setApiToken(value: string | null): void {
  if (typeof window === 'undefined') return
  if (value) window.localStorage.setItem(TOKEN_KEY, value)
  else window.localStorage.removeItem(TOKEN_KEY)
}

async function ensureToken(): Promise<string> {
  const existing = token()
  if (existing) return existing

  // 开发期桥接：当前本地账号是 u_me 时，用演示账号换一个真实后端令牌。
  // 正式登录接入后，这里应改成登录接口返回的 token。
  const res = await fetch(apiUrl('/api/v1/auth/demo'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ handle: 'banzhan' }),
  })
  if (!res.ok) throw new Error('无法连接账号服务，请先启动后端或登录')
  const payload = (await res.json()) as { data?: { token?: string } }
  const value = payload.data?.token
  if (!value) throw new Error('登录返回异常')
  setApiToken(value)
  return value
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

  let tokenValue = await ensureToken()
  let res = await send(tokenValue)
  if (res.status === 401 || res.status === 403) {
    setApiToken(null)
    tokenValue = await ensureToken()
    res = await send(tokenValue)
  }
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new Error(payload?.error?.message ?? '上传失败')
  }
  const payload = (await res.json()) as { data?: { url?: string } }
  const url = payload.data?.url
  if (!url) throw new Error('上传返回异常')
  return assetUrl(url)
}
