import { all, count, get, json, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { closeUserStreams } from '../lib/sse.ts'
import { dayKey, jsonArray, nowIso, uid } from '../lib/utils.ts'
import { accountRole, type AuthUser, type DbUserRow } from '../types.ts'
import { levelOf } from './level.service.ts'
import { emitNotificationBatch, pushNotification, pushNotifications, type PreparedNotification } from './notification.service.ts'
import { recalculateBookRating } from './social.service.ts'
import type { CommentMedia } from '../../../shared/contracts/comment.ts'

// oxlint-disable-next-line no-control-regex
const SAFE_INTERNAL_LINK = /^\/(?!\/)[^\\\s\u0000-\u001F\u007F]*$/
function safeInternalLink(value: unknown, fallback: string | null = null): string | null {
  if (value == null || value === '') return fallback
  const str = String(value).trim()
  if (!str) return fallback
  if (str.length > 500 || !SAFE_INTERNAL_LINK.test(str)) {
    throw new HttpError(400, '链接必须是安全的站内相对路径（以 / 开头）', 'INVALID_LINK')
  }
  return str
}

/* ───────────────────────── 概览 ───────────────────────── */

export function adminOverview() {
  const today = dayKey()
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const dayStartIso = startOfDay.toISOString()
  return {
    users: {
      total: count('SELECT COUNT(*) AS n FROM users'),
      active: count("SELECT COUNT(*) AS n FROM users WHERE status = 'active'"),
      authors: count("SELECT COUNT(*) AS n FROM users WHERE role = 'author'"),
      newToday: count('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', dayStartIso),
      dau: count('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_used_at >= ?', dayStartIso),
    },
    content: {
      books: count('SELECT COUNT(*) AS n FROM books'),
      chapters: count('SELECT COUNT(*) AS n FROM chapters'),
      comments: count('SELECT COUNT(*) AS n FROM comments'),
      posts: count('SELECT COUNT(*) AS n FROM posts'),
      reviews: count('SELECT COUNT(*) AS n FROM reviews'),
      booklists: count('SELECT COUNT(*) AS n FROM booklists'),
      pendingReports: count("SELECT COUNT(*) AS n FROM reports WHERE status = 'pending'"),
      pendingPromos: count("SELECT COUNT(*) AS n FROM promo_requests WHERE status = 'pending'"),
      hidden: count("SELECT COUNT(*) AS n FROM comments WHERE status = 'hidden'")
        + count("SELECT COUNT(*) AS n FROM posts WHERE status = 'hidden'")
        + count("SELECT COUNT(*) AS n FROM reviews WHERE status = 'hidden'"),
    },
    engagement: {
      votesToday: count('SELECT COUNT(*) AS n FROM votes WHERE day = ?', today),
      checkinsToday: count('SELECT COUNT(*) AS n FROM checkins WHERE day = ?', today),
      commentsToday: count('SELECT COUNT(*) AS n FROM comments WHERE created_at >= ?', dayStartIso),
      postsToday: count('SELECT COUNT(*) AS n FROM posts WHERE created_at >= ?', dayStartIso),
      readingMinutesToday: Number(
        get<{ n: number }>('SELECT COALESCE(SUM(minutes), 0) AS n FROM reading_logs WHERE day = ?', today)?.n ?? 0,
      ),
    },
    pending: {
      reports: all(
        `SELECT r.id, r.target_type, r.target_id, r.reason, r.created_at, u.name AS reporter_name
         FROM reports r JOIN users u ON u.id = r.reporter_id
         WHERE r.status = 'pending' ORDER BY r.created_at DESC LIMIT 10`,
      ),
      promoRequests: all(
        `SELECT p.id, p.kind, p.title, p.slot, p.created_at, u.name AS user_name
         FROM promo_requests p JOIN users u ON u.id = p.user_id
         WHERE p.status = 'pending' ORDER BY p.created_at DESC LIMIT 10`,
      ),
    },
  }
}

/* ───────────────────────── 用户管理 ───────────────────────── */

export function listAdminUsers(opts: {
  q?: string
  role?: string
  status?: string
  sort?: 'new' | 'exp' | 'followers'
  limit: number
  offset: number
}) {
  const where: string[] = ['1 = 1']
  const params: unknown[] = []
  if (opts.q) {
    where.push('(u.name LIKE ? OR u.handle LIKE ? OR u.email LIKE ?)')
    const like = `%${opts.q}%`
    params.push(like, like, like)
  }
  if (opts.role) {
    where.push('u.role = ?')
    params.push(opts.role)
  }
  if (opts.status) {
    where.push('u.status = ?')
    params.push(opts.status)
  }
  const clause = where.join(' AND ')
  const order = opts.sort === 'new' ? 'u.created_at DESC' : opts.sort === 'followers' ? 'u.followers_count DESC' : 'u.exp DESC'
  const total = count(`SELECT COUNT(*) AS n FROM users u WHERE ${clause}`, ...params)
  const rows = all<DbUserRow & { last_active: string | null; duties: string }>(
    `SELECT u.*, (SELECT MAX(last_used_at) FROM sessions s WHERE s.user_id = u.id) AS last_active,
       (SELECT json_group_array(duty) FROM staff_duties WHERE user_id=u.id) AS duties
     FROM users u WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  return {
    items: rows.map((u) => ({
      id: u.id,
      name: u.name,
      handle: u.handle,
      email: u.email,
      role: accountRole(u.role),
      duties: jsonArray(u.duties),
      status: u.status,
      hue: u.hue,
      bio: u.bio,
      badges: jsonArray(u.badges),
      exp: Number(u.exp),
      level: levelOf(Number(u.exp)).level,
      followers: Number(u.followers_count),
      following: Number(u.following_count),
      joinedAt: u.joined_at,
      createdAt: u.created_at,
      lastActive: u.last_active,
      hasPassword: !!u.password_hash,
    })),
    total,
  }
}

export function updateAdminUser(
  actor: AuthUser,
  targetId: string,
  patch: Record<string, unknown>,
  ip?: string,
) {
  const row = get<DbUserRow>('SELECT * FROM users WHERE id = ?', targetId)
  if (!row) throw new HttpError(404, '用户不存在', 'USER_NOT_FOUND')
  const allowedRoles = ['reader', 'author', 'admin']
  if (get("SELECT 1 FROM closure_requests WHERE user_id=? AND status='approved'",targetId)) throw new HttpError(409,'账号已注销','ACCOUNT_CLOSED')
  const allowedStatus = ['active', 'muted', 'banned', 'deleted']
  const fields: string[] = []
  const params: unknown[] = []
  const changes: Record<string, unknown> = {}

  if (patch.role !== undefined) {
    if (!allowedRoles.includes(String(patch.role))) throw new HttpError(400, '角色不正确', 'INVALID_ROLE')
    if (targetId === actor.id && patch.role !== 'admin') throw new HttpError(400, '不能取消自己的管理员权限', 'INVALID_ROLE')
    fields.push('role = ?')
    params.push(patch.role)
    changes.role = patch.role
  }
  if (patch.status !== undefined) {
    if (!allowedStatus.includes(String(patch.status))) throw new HttpError(400, '状态不正确', 'INVALID_STATUS')
    if (targetId === actor.id && patch.status !== 'active') throw new HttpError(400, '不能停用自己的账号', 'INVALID_STATUS')
    fields.push('status = ?')
    params.push(patch.status)
    changes.status = patch.status
  }
  if (patch.exp !== undefined) {
    const exp = Math.max(0, Math.round(Number(patch.exp) || 0))
    fields.push('exp = ?')
    params.push(exp)
    changes.exp = exp
  }
  if (patch.bio !== undefined) {
    fields.push('bio = ?')
    params.push(String(patch.bio).slice(0, 200))
    changes.bio = String(patch.bio).slice(0, 200)
  }
  if (patch.name !== undefined) {
    const name = checkedName(patch.name, targetId)
    fields.push('name = ?')
    params.push(name)
    changes.name = name
  }
  if (!fields.length) return { changed: false }
  const now = nowIso()
  const shouldRevoke = changes.status !== undefined && changes.status !== 'active'
  const shouldClearDuties = shouldRevoke || changes.role === 'admin'
  transaction(() => {
    if (patch.name !== undefined) checkedName(patch.name, targetId)
    if (shouldRevoke) {
      run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now, targetId)
      run('DELETE FROM trusted_devices WHERE user_id=?', targetId)
    }
    if (shouldClearDuties) {
      run('DELETE FROM staff_duties WHERE user_id = ?', targetId)
    }
    if (patch.role === 'author' && row.role !== 'author') {
      run('INSERT OR IGNORE INTO growth_tasks(user_id, task_key, created_at) VALUES(?, ?, ?)', targetId, 'author', now)
    }
    run(`UPDATE users SET ${[...fields, 'updated_at = ?'].join(', ')} WHERE id = ?`, ...params, now, targetId)
    if (shouldRevoke) {
      pushNotification({
        userId: targetId,
        type: 'system',
        title: '账号状态变更',
        content: `你的账号状态已变更为「${String(changes.status)}」。如有疑问请联系管理员。`,
      })
    }
    audit({
      actorId: actor.id,
      action: 'admin.user.update',
      targetType: 'user',
      targetId,
      detail: changes,
      ip,
    })
  })
  if (shouldRevoke) closeUserStreams(targetId)
  return { changed: true, changes }
}

export function listAdminSessions(userId: string) {
  return all(
    `SELECT id, user_agent, ip, created_at, last_used_at, expires_at, revoked_at
     FROM sessions WHERE user_id = ? ORDER BY last_used_at DESC LIMIT 50`,
    userId,
  )
}

export function revokeUserSessions(actor: AuthUser, userId: string, ip?: string) {
  const res = run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', nowIso(), userId)
  run('DELETE FROM trusted_devices WHERE user_id=?', userId)
  closeUserStreams(userId)
  audit({ actorId: actor.id, action: 'admin.sessions.revoke', targetType: 'user', targetId: userId, detail: { count: Number(res.changes) }, ip })
  return { revoked: Number(res.changes) }
}

/* ───────────────────────── 内容审核 ───────────────────────── */

export function listAdminContent(opts: {
  type: 'comments' | 'posts' | 'reviews'
  status?: string
  q?: string
  limit: number
  offset: number
}) {
  const table = opts.type
  const where: string[] = ['1 = 1']
  const params: unknown[] = []
  if (opts.status) {
    where.push('x.status = ?')
    params.push(opts.status)
  }
  if (opts.q) {
    where.push('x.content LIKE ?')
    params.push(`%${opts.q}%`)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM ${table} x WHERE ${clause}`, ...params)
  const rows = all<Record<string, unknown>>(
    `SELECT x.*, u.name AS author_name, u.handle AS author_handle${opts.type === 'comments' ? ', ' + moderationMedia('x') : ''}
     FROM ${table} x JOIN users u ON u.id = x.author_id
     WHERE ${clause} ORDER BY x.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  return {
    items: rows.map((r) => ({
      id: r.id,
      type: opts.type,
      content: opts.type === 'reviews' ? r.title : r.content,
      body: r.content,
      media: opts.type === 'comments' ? json<CommentMedia[]>(String(r.media_json), []) : undefined,
      status: r.status,
      authorId: r.author_id,
      authorName: r.author_name,
      authorHandle: r.author_handle,
      bookId: r.book_id ?? null,
      targetId: r.target_id ?? null,
      createdAt: r.created_at,
      likes: r.likes,
    })),
    total,
  }
}

export function moderateContent(
  actor: AuthUser,
  type: 'comments' | 'posts' | 'reviews',
  id: string,
  action: 'hide' | 'restore' | 'delete',
  reason: string,
  ip?: string,
) {
  const table = type
  const row = get<{ id: string; author_id: string; status: string; content: string; book_id?: string }>(
    `SELECT id, author_id, status, content${type === 'reviews' ? ', book_id' : ''} FROM ${table} WHERE id = ?`,
    id,
  )
  if (!row) throw new HttpError(404, '内容不存在', 'CONTENT_NOT_FOUND')
  if (!['hide', 'restore', 'delete'].includes(action)) {
    throw new HttpError(400, '处置动作不正确', 'INVALID_ACTION')
  }
  const status = action === 'hide' ? 'hidden' : action === 'restore' ? 'visible' : 'deleted'
  if (row.status === status) return { id, type, status }
  transaction(() => {
    run(`UPDATE ${table} SET status = ? WHERE id = ?`, status, id)
    if ((action === 'delete' || action === 'hide') && type === 'comments') {
      if (action === 'delete') run('UPDATE comments SET reply_to_id = (SELECT reply_to_id FROM comments WHERE id = ?) WHERE reply_to_id = ?', id, id)
      run('DELETE FROM paragraph_comment_pins WHERE comment_id = ?', id)
    }
    if (type === 'reviews' && row.book_id) {
      recalculateBookRating(row.book_id)
    }
  })
  audit({
    actorId: actor.id,
    action: `admin.content.${action}`,
    targetType: type,
    targetId: id,
    detail: { reason, previousStatus: row.status },
    ip,
  })
  pushNotification({
    userId: row.author_id,
    type: 'system',
    title: action === 'restore' ? '内容已恢复' : action === 'hide' ? '内容已被隐藏' : '内容已被删除',
    content: reason ? `原因：${reason}` : '如有疑问请联系据点管理员。',
  })
  return { id, type, status }
}

/* ───────────────────────── 举报 ───────────────────────── */

function moderationMedia(alias: 'x' | 'c') {
  return `(SELECT json_group_array(json_object('url', m.url, 'kind', m.kind) ORDER BY m.position)
    FROM all_comment_media m WHERE m.comment_id = ${alias}.id) AS media_json`
}

export function listReports(opts: { status?: string; limit: number; offset: number }) {
  const where: string[] = ['1 = 1']
  const params: unknown[] = []
  if (opts.status) {
    where.push('r.status = ?')
    params.push(opts.status)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM reports r WHERE ${clause}`, ...params)
  const rows = all<Record<string, unknown>>(
    `SELECT r.*, u.name AS reporter_name, h.name AS handled_name, c.content AS comment_content,
      c.status AS comment_status, author.name AS comment_author, ${moderationMedia('c')}
     FROM reports r JOIN users u ON u.id = r.reporter_id
     LEFT JOIN users h ON h.id = r.handled_by
     LEFT JOIN comments c ON r.target_type = 'comment' AND r.target_id = c.id
     LEFT JOIN users author ON author.id = c.author_id
     WHERE ${clause} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  return {
    items: rows.map((r) => ({
      id: r.id,
      reporterId: r.reporter_id,
      reporterName: r.reporter_name,
      commentContent: r.comment_content,
      commentStatus: r.comment_status,
      commentAuthor: r.comment_author,
      media: json<CommentMedia[]>(String(r.media_json), []),
      targetType: r.target_type,
      targetId: r.target_id,
      reason: r.reason,
      detail: r.detail,
      status: r.status,
      handledBy: r.handled_by,
      handledName: r.handled_name,
      handledAt: r.handled_at,
      createdAt: r.created_at,
    })),
    total,
  }
}

export function resolveReport(
  actor: AuthUser,
  id: string,
  action: 'dismiss' | 'action' | 'reviewing',
  note: string,
  ip?: string,
) {
  const row = get<{ id: string; target_type: string; target_id: string; reporter_id: string }>(
    'SELECT id, target_type, target_id, reporter_id FROM reports WHERE id = ?',
    id,
  )
  if (!row) throw new HttpError(404, '举报不存在', 'REPORT_NOT_FOUND')
  if (!['dismiss', 'action', 'reviewing'].includes(action)) {
    throw new HttpError(400, '处理动作不正确', 'INVALID_ACTION')
  }
  const status = action === 'dismiss' ? 'dismissed' : action === 'action' ? 'actioned' : 'reviewing'
  run('UPDATE reports SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?', status, actor.id, nowIso(), id)
  audit({ actorId: actor.id, action: 'admin.report.resolve', targetType: 'report', targetId: id, detail: { action, note }, ip })
  pushNotification({
    userId: row.reporter_id,
    type: 'system',
    title: '你的举报已处理',
    content: status === 'dismissed' ? '经核查，该内容暂未违规。' : status === 'actioned' ? '该内容已被处理，感谢你的反馈。' : '我们正在复核这条举报。',
  })
  return { id, status }
}

/* ───────────────────────── 推广位 ───────────────────────── */

export function listPromoRequestsAdmin(opts: { status?: string; limit: number; offset: number }) {
  const where: string[] = ['1 = 1']
  const params: unknown[] = []
  if (opts.status) {
    where.push('p.status = ?')
    params.push(opts.status)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM promo_requests p WHERE ${clause}`, ...params)
  const rows = all<Record<string, unknown>>(
    `SELECT p.*, u.name AS user_name, u.handle AS user_handle
     FROM promo_requests p JOIN users u ON u.id = p.user_id
     WHERE ${clause} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  return {
    items: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name,
      userHandle: r.user_handle,
      kind: r.kind,
      title: r.title,
      slot: r.slot,
      dateRange: r.date_range,
      reason: r.reason,
      contact: r.contact,
      status: r.status,
      reviewNote: r.review_note,
      reviewedBy: r.reviewed_by,
      reviewedAt: r.reviewed_at,
      createdAt: r.created_at,
    })),
    total,
  }
}

const SLOT_POSITION: Record<string, string> = {
  'home-hero': 'hero',
  'home-editor': 'home',
  'home-new': 'home',
  sidebar: 'sidebar',
  marquee: 'marquee',
}

export function reviewPromoRequest(
  actor: AuthUser,
  id: string,
  action: 'approve' | 'reject',
  note: string,
  ip?: string,
) {
  const row = get<Record<string, unknown>>('SELECT * FROM promo_requests WHERE id = ?', id)
  if (!row) throw new HttpError(404, '申请不存在', 'PROMO_NOT_FOUND')
  if (row.user_id === actor.id) throw new HttpError(403, '不能审核本人的申请', 'FORBIDDEN')
  if (row.status !== 'pending') throw new HttpError(409, '该申请已处理', 'ALREADY_REVIEWED')
  const status = action === 'approve' ? 'approved' : 'rejected'
  transaction(() => {
    run(
      'UPDATE promo_requests SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
      status,
      String(note ?? '').slice(0, 500),
      actor.id,
      nowIso(),
      id,
    )
    if (action === 'approve') {
      const position = SLOT_POSITION[String(row.slot)] ?? 'sidebar'
      const sortOrder = Number(get<{ n: number }>('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM promos')?.n ?? 1)
      run(
        `INSERT INTO promos(id, kind, badge, title, subtitle, description, cta, href, icon, book_id, image,
          position, sort_order, active, created_at)
         VALUES(?, ?, '站内推广', ?, '', ?, '去看看', '/', 'Megaphone', NULL, NULL, ?, ?, 1, ?)`,
        uid('promo'),
        row.kind,
        row.title,
        row.reason,
        position,
        sortOrder,
        nowIso(),
      )
    }
  })
  audit({ actorId: actor.id, action: `admin.promo.${action}`, targetType: 'promo_request', targetId: id, detail: { note }, ip })
  pushNotification({
    userId: String(row.user_id),
    type: 'system',
    title: action === 'approve' ? '推广位申请通过' : '推广位申请未通过',
    content: action === 'approve' ? '你的内容将出现在站内推广位。' : `原因：${note || '暂不符合站内推广规范'}`,
    link: '/creator',
  })
  return { id, status }
}

/* ───────────────────────── 公告 / 推广位 ───────────────────────── */

export function listAnnouncements() {
  return all('SELECT * FROM announcements ORDER BY sort_order, created_at DESC').map((a) => ({
    id: a.id,
    tag: a.tag,
    text: a.text,
    href: a.href,
    active: !!a.active,
    sortOrder: a.sort_order,
    createdAt: a.created_at,
  }))
}

export function createAnnouncement(
  actor: AuthUser,
  input: { tag?: string; text: string; href?: string; active?: boolean; sortOrder?: number },
  ip?: string,
) {
  const text = String(input.text ?? '').trim()
  if (!text) throw new HttpError(400, '公告内容不能为空', 'EMPTY_ANNOUNCEMENT')
  const href = safeInternalLink(input.href, null)
  const id = uid('ann')
  run(
    'INSERT INTO announcements(id, tag, text, href, active, sort_order, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)',
    id,
    String(input.tag ?? '公告').slice(0, 10),
    text.slice(0, 200),
    href,
    input.active === false ? 0 : 1,
    Number(input.sortOrder ?? 0),
    nowIso(),
  )
  audit({ actorId: actor.id, action: 'admin.announcement.create', targetType: 'announcement', targetId: id, ip })
  return { id }
}

export function updateAnnouncement(actor: AuthUser, id: string, patch: Record<string, unknown>, ip?: string) {
  const row = get('SELECT id FROM announcements WHERE id = ?', id)
  if (!row) throw new HttpError(404, '公告不存在', 'ANNOUNCEMENT_NOT_FOUND')
  const fields: string[] = []
  const params: unknown[] = []
  if (patch.tag !== undefined) {
    fields.push('tag = ?')
    params.push(String(patch.tag).slice(0, 10))
  }
  if (patch.text !== undefined) {
    fields.push('text = ?')
    params.push(String(patch.text).slice(0, 200))
  }
  if (patch.href !== undefined) {
    fields.push('href = ?')
    params.push(safeInternalLink(patch.href, null))
  }
  if (patch.active !== undefined) {
    fields.push('active = ?')
    params.push(patch.active ? 1 : 0)
  }
  if (patch.sortOrder !== undefined) {
    fields.push('sort_order = ?')
    params.push(Number(patch.sortOrder) || 0)
  }
  if (fields.length) run(`UPDATE announcements SET ${fields.join(', ')} WHERE id = ?`, ...params, id)
  audit({ actorId: actor.id, action: 'admin.announcement.update', targetType: 'announcement', targetId: id, detail: patch, ip })
  return { id, updated: fields.length > 0 }
}

export function deleteAnnouncement(actor: AuthUser, id: string, ip?: string) {
  const res = run('DELETE FROM announcements WHERE id = ?', id)
  if (!Number(res.changes)) throw new HttpError(404, '公告不存在', 'ANNOUNCEMENT_NOT_FOUND')
  audit({ actorId: actor.id, action: 'admin.announcement.delete', targetType: 'announcement', targetId: id, ip })
  return { deleted: true }
}

export function listPromosAdmin() {
  return all('SELECT * FROM promos ORDER BY position, sort_order').map((p) => ({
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
    sortOrder: p.sort_order,
    active: !!p.active,
    startsAt: p.starts_at,
    endsAt: p.ends_at,
    createdAt: p.created_at,
  }))
}

export function createPromo(
  actor: AuthUser,
  input: Record<string, unknown>,
  ip?: string,
) {
  const href = safeInternalLink(input.href, '/') ?? '/'
  const id = uid('promo')
  run(
    `INSERT INTO promos(id, kind, badge, title, subtitle, description, cta, href, icon, book_id, image,
      position, sort_order, active, starts_at, ends_at, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    String(input.kind ?? 'notice'),
    String(input.badge ?? ''),
    String(input.title ?? ''),
    String(input.subtitle ?? ''),
    input.desc ? String(input.desc) : null,
    String(input.cta ?? '查看'),
    href,
    String(input.icon ?? 'Megaphone'),
    input.bookId ?? null,
    input.image ?? null,
    String(input.position ?? 'sidebar'),
    Number(input.sortOrder ?? 0),
    input.active === false ? 0 : 1,
    input.startsAt ?? null,
    input.endsAt ?? null,
    nowIso(),
  )
  audit({ actorId: actor.id, action: 'admin.promo.create', targetType: 'promo', targetId: id, ip })
  return { id }
}

export function updatePromo(actor: AuthUser, id: string, patch: Record<string, unknown>, ip?: string) {
  const row = get('SELECT id FROM promos WHERE id = ?', id)
  if (!row) throw new HttpError(404, '推广位不存在', 'PROMO_NOT_FOUND')
  const map: Record<string, string> = {
    kind: 'kind',
    badge: 'badge',
    title: 'title',
    subtitle: 'subtitle',
    desc: 'description',
    cta: 'cta',
    href: 'href',
    icon: 'icon',
    bookId: 'book_id',
    image: 'image',
    position: 'position',
    sortOrder: 'sort_order',
    active: 'active',
    startsAt: 'starts_at',
    endsAt: 'ends_at',
  }
  const fields: string[] = []
  const params: unknown[] = []
  for (const [key, column] of Object.entries(map)) {
    if (!(key in patch)) continue
    fields.push(`${column} = ?`)
    const value = patch[key]
    if (key === 'href') params.push(safeInternalLink(value, '/') ?? '/')
    else params.push(key === 'active' ? (value ? 1 : 0) : value ?? null)
  }
  if (fields.length) run(`UPDATE promos SET ${fields.join(', ')} WHERE id = ?`, ...params, id)
  audit({ actorId: actor.id, action: 'admin.promo.update', targetType: 'promo', targetId: id, detail: patch, ip })
  return { id, updated: fields.length > 0 }
}

export function deletePromo(actor: AuthUser, id: string, ip?: string) {
  const res = run('DELETE FROM promos WHERE id = ?', id)
  if (!Number(res.changes)) throw new HttpError(404, '推广位不存在', 'PROMO_NOT_FOUND')
  audit({ actorId: actor.id, action: 'admin.promo.delete', targetType: 'promo', targetId: id, ip })
  return { deleted: true }
}

/* ───────────────────────── 站内广播 ───────────────────────── */

export function broadcast(
  actor: AuthUser,
  input: { title: string; content: string; link?: string; role?: string },
  ip?: string,
) {
  const title = String(input.title ?? '').trim()
  const content = String(input.content ?? '').trim()
  if (!title || !content) throw new HttpError(400, '标题和内容不能为空', 'INVALID_BROADCAST')
  const link = safeInternalLink(input.link, null)
  const where = input.role ? 'role = ? AND status = ?' : 'status = ?'
  const params = input.role ? [input.role, 'active'] : ['active']
  const users = all<{ id: string }>(`SELECT id FROM users WHERE ${where}`, ...params)
  const prepared: PreparedNotification[] = []
  if (users.length) {
    transaction(() => {
      const notifications = pushNotifications(users.map(u => ({
        userId: u.id,
        type: 'system',
        title,
        content,
        actorId: actor.id,
        link,
      })), { emit: false })
      users.forEach((u, index) => prepared.push({ userId: u.id, notification: notifications[index]! }))
    })
    emitNotificationBatch(prepared)
  }
  audit({ actorId: actor.id, action: 'admin.broadcast', detail: { title, recipients: users.length, role: input.role }, ip })
  return { recipients: users.length }
}

/* ───────────────────────── 审计 / 日志 ───────────────────────── */

export function listAuditLogs(opts: { action?: string; actorId?: string; limit: number; offset: number }) {
  const where: string[] = ['1 = 1']
  const params: unknown[] = []
  if (opts.action) {
    where.push('a.action LIKE ?')
    params.push(`%${opts.action}%`)
  }
  if (opts.actorId) {
    where.push('a.actor_id = ?')
    params.push(opts.actorId)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM audit_logs a WHERE ${clause}`, ...params)
  const items = all(
    `SELECT a.*, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     WHERE ${clause} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  ).map((a) => ({
    id: a.id,
    actorId: a.actor_id,
    actorName: a.actor_name,
    action: a.action,
    targetType: a.target_type,
    targetId: a.target_id,
    detail: json(a.detail, null),
    ip: a.ip,
    createdAt: a.created_at,
  }))
  return { items, total }
}

export function listSearchLogs(limit = 50) {
  const safeLimit = Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.trunc(limit))) : 50
  return all(
    `SELECT query, COUNT(*) AS count, MAX(created_at) AS last_at
     FROM search_logs GROUP BY query ORDER BY count DESC LIMIT ?`,
    safeLimit,
  ).map((r) => ({ query: r.query, count: Number(r.count), lastAt: r.last_at }))
}

/* ───────────────────────── 数据维护 ───────────────────────── */

/**
 * 计数修复。
 * 默认只重算「结构型」计数（章节、字数、话题讨论数），不会覆盖演示数据/历史导入的总计数。
 * full=true 才会以互动明细表为准，重建点赞、推荐票、收藏、关注等计数。
 */
export function recalculateCounters(actor: AuthUser, ip?: string, full = false) {
  const result = transaction(() => {
    if (full) {
      run(`UPDATE books SET
        likes = (SELECT COUNT(*) FROM book_likes l WHERE l.book_id = books.id),
        followers = (SELECT COUNT(*) FROM shelf_items s WHERE s.book_id = books.id),
        votes = (SELECT COALESCE(SUM(amount), 0) FROM votes v WHERE v.book_id = books.id)
      `)
      run(`UPDATE posts SET
        likes = (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = posts.id),
        reposts = (SELECT COUNT(*) FROM posts r WHERE r.repost_of = posts.id AND r.status = 'visible')
      `)
      run(`UPDATE comments SET likes = (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = comments.id)`)
      run(`UPDATE reviews SET likes = (SELECT COUNT(*) FROM review_likes l WHERE l.review_id = reviews.id)`)
      run(`UPDATE booklists SET
        likes = (SELECT COUNT(*) FROM booklist_likes l WHERE l.list_id = booklists.id),
        saves = (SELECT COUNT(*) FROM booklist_saves s WHERE s.list_id = booklists.id)
      `)
      run(`UPDATE users SET
        followers_count = (SELECT COUNT(*) FROM follows f WHERE f.following_id = users.id),
        following_count = (SELECT COUNT(*) FROM follows f WHERE f.follower_id = users.id)
      `)
    }
    run(`UPDATE books SET
      chapters_count = (SELECT COUNT(*) FROM chapters c WHERE c.book_id = books.id AND c.status = 'published'),
      word_count = ROUND((SELECT COALESCE(SUM(c.word_count), 0) FROM chapters c WHERE c.book_id = books.id AND c.status = 'published') / 10000.0, 2)
    `)
    run(`UPDATE chapters SET updated_at = published_at WHERE updated_at IS NULL OR updated_at = ''`)
    run(`UPDATE topics SET posts_count = (
      SELECT COUNT(*) FROM post_topics t JOIN posts p ON p.id = t.post_id
      WHERE t.topic = topics.name AND p.status = 'visible'
    )`)
    return { ok: true, full }
  })
  audit({ actorId: actor.id, action: 'admin.maintenance.recount', detail: { full }, ip })
  return result
}

export function cleanupSessions() {
  const res = run('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)', nowIso(), new Date(Date.now() - 7 * 86_400_000).toISOString())
  return { deleted: Number(res.changes) }
}

export function cleanupSearchLogs(days = 90) {
  const res = run('DELETE FROM search_logs WHERE created_at < ?', new Date(Date.now() - days * 86_400_000).toISOString())
  return { deleted: Number(res.changes) }
}

export function schemaStatus() {
  const tables = all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name)
  const integrity = get<{ integrity_check: string }>('PRAGMA integrity_check')
  return { tables, integrity: integrity?.integrity_check ?? 'unknown' }
}

import { checkedName } from '../lib/account.ts'
