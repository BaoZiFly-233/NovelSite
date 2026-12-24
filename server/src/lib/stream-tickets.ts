import { randomBytes } from 'node:crypto'

import { authenticate } from './auth.ts'
import { HttpError } from './http.ts'

const tickets = new Map<string, { token: string; expiresAt: number }>()

export function issueStreamTicket(token: string): { ticket: string; expiresIn: number } {
  const now = Date.now()
  for (const [ticket, entry] of tickets) if (entry.expiresAt <= now) tickets.delete(ticket)
  if (tickets.size >= 10_000) throw new HttpError(429, '实时通知请求过于频繁', 'RATE_LIMITED')
  const ticket = randomBytes(32).toString('base64url')
  tickets.set(ticket, { token, expiresAt: now + 30_000 })
  return { ticket, expiresIn: 30 }
}

export function consumeStreamTicketWithSession(ticket: string) {
  const entry = tickets.get(ticket)
  tickets.delete(ticket)
  if (!entry || entry.expiresAt <= Date.now()) throw new HttpError(401, '通知连接凭证已失效', 'INVALID_STREAM_TICKET')
  const auth = authenticate(entry.token)
  if (!auth) {
    throw new HttpError(401, '登录已过期', 'UNAUTHORIZED')
  }
  return auth
}

export function consumeStreamTicket(ticket: string) {
  return consumeStreamTicketWithSession(ticket).user
}
