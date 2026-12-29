import { all, count, get, run } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, pageMeta, uid, type PageInput } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

export function listPromos(position?: string) {
  const now = nowIso()
  const windowClause = '(starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at >= ?)'
  const rows = position
    ? all(`SELECT * FROM promos WHERE active = 1 AND position = ? AND ${windowClause} ORDER BY sort_order`, position, now, now)
    : all(`SELECT * FROM promos WHERE active = 1 AND ${windowClause} ORDER BY position, sort_order`, now, now)
  return rows.map((p) => ({
    id: p.id,
    kind: p.kind,
    badge: p.badge,
    title: p.title,
    subtitle: p.subtitle,
    desc: p.description,
    cta: p.cta,
    href: p.href,
    icon: p.icon,
    bookId: p.book_id,
    image: p.image,
    position: p.position,
  }))
}

export function listPromoSlots() {
  return all("SELECT * FROM promo_slots WHERE active = 1 ORDER BY sort_order").map((s) => ({
    id: s.id,
    name: s.name,
    position: s.position,
    duration: s.duration,
    quota: s.quota,
    description: s.description,
  }))
}

export function listCredits() {
  return all('SELECT * FROM credits ORDER BY sort_order').map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role,
    note: c.note,
  }))
}

export function listAnnouncements() {
  return all('SELECT * FROM announcements WHERE active = 1 ORDER BY sort_order, created_at DESC').map((a) => ({
    id: a.id,
    tag: a.tag,
    text: a.text,
    href: a.href,
  }))
}

export function submitPromoRequest(
  user: AuthUser,
  input: { kind: string; title: string; slot: string; dateRange: string; reason: string; contact: string },
) {
  const title = String(input.title ?? '').trim()
  if (title.length < 2 || title.length > 80) throw new HttpError(400, '标题需要 2-80 个字', 'INVALID_TITLE')
  const slot = get('SELECT id FROM promo_slots WHERE id = ? AND active = 1', input.slot)
  if (!slot) throw new HttpError(400, '推广位不存在或已关闭', 'INVALID_SLOT')
  const reason = String(input.reason ?? '').trim()
  if (reason.length < 10) throw new HttpError(400, '申请理由至少 10 个字', 'REASON_TOO_SHORT')
  const pending = Number(
    get<{ n: number }>("SELECT COUNT(*) AS n FROM promo_requests WHERE user_id = ? AND status = 'pending'", user.id)?.n ?? 0,
  )
  if (pending >= 3) throw new HttpError(429, '最多同时保留 3 条待审核申请', 'TOO_MANY_PENDING')
  const id = uid('pr')
  run(
    `INSERT INTO promo_requests(id, user_id, kind, title, slot, date_range, reason, contact, status, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    id,
    user.id,
    String(input.kind ?? 'book').slice(0, 20),
    title,
    input.slot,
    String(input.dateRange ?? '').slice(0, 60),
    reason.slice(0, 1000),
    String(input.contact ?? '').slice(0, 120),
    nowIso(),
  )
  return { id, status: 'pending' }
}

export function listMyPromoRequests(userId: string, page: PageInput) {
  const total = count('SELECT COUNT(*) AS n FROM promo_requests WHERE user_id = ?', userId)
  const items = all(
    `SELECT * FROM promo_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    userId,
    page.pageSize,
    page.offset,
  ).map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    slot: r.slot,
    dateRange: r.date_range,
    reason: r.reason,
    contact: r.contact,
    status: r.status,
    reviewNote: r.review_note,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
  }))
  return { items, total, meta: pageMeta(page, total) }
}

export function getMyPromoRequest(userId: string, id: string) {
  const row = get('SELECT * FROM promo_requests WHERE id = ? AND user_id = ?', id, userId)
  if (!row) throw new HttpError(404, '申请不存在', 'PROMO_NOT_FOUND')
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    slot: row.slot,
    dateRange: row.date_range,
    reason: row.reason,
    contact: row.contact,
    status: row.status,
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
  }
}

export function cancelMyPromoRequest(userId: string, id: string) {
  const row = get<{ status: string }>('SELECT status FROM promo_requests WHERE id = ? AND user_id = ?', id, userId)
  if (!row) throw new HttpError(404, '申请不存在', 'PROMO_NOT_FOUND')
  if (row.status !== 'pending') throw new HttpError(409, '只有待审核申请可以撤回', 'NOT_PENDING')
  run("UPDATE promo_requests SET status = 'cancelled' WHERE id = ?", id)
  return { cancelled: true }
}

export function promoStats() {
  return {
    pending: count("SELECT COUNT(*) AS n FROM promo_requests WHERE status = 'pending'"),
    approved: count("SELECT COUNT(*) AS n FROM promo_requests WHERE status = 'approved'"),
    slots: count('SELECT COUNT(*) AS n FROM promo_slots WHERE active = 1'),
    activePromos: count('SELECT COUNT(*) AS n FROM promos WHERE active = 1'),
  }
}
