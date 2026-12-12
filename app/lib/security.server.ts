import { createHash } from 'node:crypto'
import { THEME_SCRIPT } from './theme-script'

export const themeScriptHash = `sha256-${createHash('sha256').update(THEME_SCRIPT).digest('base64')}`

export function securityHeaders(headers: Headers, request: Request, nonce?: string) {
  const api = process.env.API_URL_PUBLIC ?? process.env.PUBLIC_API_URL
  let apiOrigin = ''
  try { if (api) apiOrigin = new URL(api).origin } catch {}
  headers.set('Content-Security-Policy', `default-src 'self'; script-src 'self' '${themeScriptHash}'${nonce ? ` 'nonce-${nonce}' 'strict-dynamic'` : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: blob:; connect-src 'self' ${apiOrigin}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`)
  headers.set('X-Frame-Options', 'DENY')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https') headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
}
