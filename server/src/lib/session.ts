import type { IncomingMessage, ServerResponse } from 'node:http'
import { config } from '../config.ts'

export const SESSION_COOKIE = 'novelsite-session'

export function cookieToken(req: IncomingMessage): string | undefined {
  const value = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(SESSION_COOKIE + '='))?.slice(SESSION_COOKIE.length + 1)
  if (!value) return undefined
  try { return decodeURIComponent(value) } catch { return undefined }
}

export function sessionCookie(req: IncomingMessage, res: ServerResponse, token: string | null, expiresAt?: string) {
  const secure = ('encrypted' in req.socket && req.socket.encrypted) || (config.trustProxy && req.headers['x-forwarded-proto'] === 'https') || (config.env === 'production' && config.siteUrl.startsWith('https:'))
  res.setHeader('set-cookie', `${SESSION_COOKIE}=${token ? encodeURIComponent(token) : ''}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}; ${token ? `Expires=${new Date(expiresAt!).toUTCString()}` : 'Max-Age=0'}`)
}

export function browserSession(req: IncomingMessage): boolean {
  return req.headers['x-session-mode'] === 'cookie'
}

export function trustedWriteSource(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  const referer = req.headers.referer
  let source: string
  try {
    source = origin ?? (referer ? new URL(referer).origin : '')
    if (!source || source === 'null' || new URL(source).origin !== source) return false
  } catch { return false }
  const protocol = ('encrypted' in req.socket && req.socket.encrypted) || (config.trustProxy && req.headers['x-forwarded-proto'] === 'https') ? 'https' : 'http'
  const allowed = [config.siteUrl, config.apiUrl, `${protocol}://${req.headers.host}`, ...config.corsOrigins.filter((value) => value !== '*')]
  return allowed.some((value) => {
    try { return new URL(value).origin === source } catch { return false }
  })
}
