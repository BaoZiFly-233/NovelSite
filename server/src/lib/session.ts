import type { IncomingMessage, ServerResponse } from 'node:http'
import { config } from '../config.ts'

export const SESSION_COOKIE = 'novelsite-session'

export const DEVICE_COOKIE = 'novelsite-trusted'

export function cookieToken(req: IncomingMessage, name = SESSION_COOKIE): string | undefined {
  const value = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(name + '='))?.slice(name.length + 1)
  if (!value) return undefined
  try { return decodeURIComponent(value) } catch { return undefined }
}

export function sessionCookie(req: IncomingMessage, res: ServerResponse, token: string | null, expiresAt?: string, name = SESSION_COOKIE) {
  const secure = ('encrypted' in req.socket && req.socket.encrypted) || (config.trustProxy && req.headers['x-forwarded-proto'] === 'https') || (config.env === 'production' && config.siteUrl.startsWith('https:'))
  res.appendHeader('set-cookie', `${name}=${token ? encodeURIComponent(token) : ''}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}; ${token ? `Expires=${new Date(expiresAt!).toUTCString()}` : 'Max-Age=0'}`)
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
