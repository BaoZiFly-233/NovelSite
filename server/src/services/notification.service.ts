import { afterCommit, all, get, run, transaction } from '../db/client.ts'
import { noticeGroups, noticeSearchLimit, noticeTypesFor, notificationTypes, type NoticePage, type NoticeType } from '../../../shared/contracts/notifications.ts'
import { bodyObject, HttpError } from '../lib/http.ts'
import { emit } from '../lib/sse.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

export type NotificationType = NoticeType

export interface NotificationPrefs {
  like: boolean
  comment: boolean
  follow: boolean
  update: boolean
  system: boolean
  level: boolean
  mention: boolean
  review: boolean
  creation: boolean
  support: boolean
  management: boolean
  retentionDays: number
  quiet: boolean
  quietStart: string
  quietEnd: string
  emailDigest: boolean
}

const DEFAULT_PREFS: NotificationPrefs = {
  like: true,
  comment: true,
  follow: true,
  update: true,
  system: true,
  level: true,
  mention: true,
  review: true, creation: true, support: true, management: true, retentionDays: 0,
  quiet: false,
  quietStart: '23:00',
  quietEnd: '08:00',
  emailDigest: false,
}

interface NotificationRow {
  id: string
  user_id: string
  type: string
  title: string
  content: string
  actor_id: string | null
  link: string | null
  book_id: string | null
  created_at: string
  is_read: number
  read_at: string | null
}

export interface NotificationDto {
  id: string
  type: NotificationType
  title: string
  content: string
  actorId: string | null
  link: string | null
  bookId: string | null
  createdAt: string
  read: boolean
  readAt: string | null
}

export function serializeNotification(row: NotificationRow): NotificationDto {
  return {
    id: row.id,
    type: row.type as NotificationType,
    title: row.title,
    content: row.content,
    actorId: row.actor_id,
    link: row.link,
    bookId: row.book_id,
    createdAt: row.created_at,
    read: !!row.is_read,
    readAt: row.read_at,
  }
}

export function inQuietHours(prefs: NotificationPrefs): boolean {
  if (!prefs.quiet) return false
  const now = new Date()
  const cur = now.getHours() * 60 + now.getMinutes()
  const [sh = 23, sm = 0] = prefs.quietStart.split(':').map(Number)
  const [eh = 8, em = 0] = prefs.quietEnd.split(':').map(Number)
  const start = sh * 60 + sm
  const end = eh * 60 + em
  return start <= end ? cur >= start && cur < end : cur >= start || cur < end
}

export interface PrefRow {
  user_id?: string
  like_enabled: number
  comment_enabled: number
  follow_enabled: number
  update_enabled: number
  system_enabled: number
  level_enabled: number
  mention_enabled: number
  review_enabled: number
  creation_enabled: number
  support_enabled: number
  management_enabled: number
  retention_days: number
  quiet: number
  quiet_start: string
  quiet_end: string
  email_digest: number
}

export function prefsFromRow(row: PrefRow | undefined): NotificationPrefs {
  if (!row) return { ...DEFAULT_PREFS }
  return {
    like: !!row.like_enabled,
    comment: !!row.comment_enabled,
    follow: !!row.follow_enabled,
    update: !!row.update_enabled,
    system: !!row.system_enabled,
    level: !!row.level_enabled,
    mention: !!row.mention_enabled,
    review: !!row.review_enabled, creation: !!row.creation_enabled, support: !!row.support_enabled,
    management: !!row.management_enabled, retentionDays: row.retention_days,
    quiet: !!row.quiet,
    quietStart: row.quiet_start,
    quietEnd: row.quiet_end,
    emailDigest: !!row.email_digest,
  }
}

/** 通知偏好读取不落库；首次保存时再插入默认行。 */
export function getPrefs(userId: string): NotificationPrefs {
  return prefsFromRow(get<PrefRow>('SELECT * FROM notification_prefs WHERE user_id = ?', userId))
}

export function prefsForUsers(ids: string[]): Map<string, NotificationPrefs> {
  const unique = [...new Set(ids)]
  const result = new Map<string, NotificationPrefs>(unique.map(id => [id, { ...DEFAULT_PREFS }]))
  if (!unique.length) return result
  for (const row of all<PrefRow & { user_id: string }>(
    `SELECT * FROM notification_prefs WHERE user_id IN (${unique.map(() => '?').join(',')})`, ...unique,
  )) result.set(row.user_id, prefsFromRow(row))
  return result
}

export function updatePrefs(userId: string, patch: Partial<NotificationPrefs>): NotificationPrefs {
  const cur = getPrefs(userId)
  const next = { ...cur, ...patch }
  run(
    `INSERT INTO notification_prefs(user_id, like_enabled, comment_enabled, follow_enabled, update_enabled,
       system_enabled, level_enabled, mention_enabled, quiet, quiet_start, quiet_end, email_digest, updated_at,
       review_enabled, creation_enabled, support_enabled, management_enabled, retention_days)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       review_enabled=excluded.review_enabled,creation_enabled=excluded.creation_enabled,support_enabled=excluded.support_enabled,
       management_enabled=excluded.management_enabled,retention_days=excluded.retention_days,
       like_enabled = excluded.like_enabled, comment_enabled = excluded.comment_enabled,
       follow_enabled = excluded.follow_enabled, update_enabled = excluded.update_enabled,
       system_enabled = excluded.system_enabled, level_enabled = excluded.level_enabled,
       mention_enabled = excluded.mention_enabled, quiet = excluded.quiet,
       quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
       email_digest = excluded.email_digest, updated_at = excluded.updated_at`,
    userId,
    next.like ? 1 : 0,
    next.comment ? 1 : 0,
    next.follow ? 1 : 0,
    next.update ? 1 : 0,
    next.system ? 1 : 0,
    next.level ? 1 : 0,
    next.mention ? 1 : 0,
    next.quiet ? 1 : 0,
    next.quietStart,
    next.quietEnd,
    next.emailDigest ? 1 : 0,
    nowIso(),
    Number(next.review),Number(next.creation),Number(next.support),Number(next.management),next.retentionDays,
  )
  return next
}

export interface PushInput {
  userId: string
  type: NotificationType
  title: string
  content?: string
  actorId?: string | null
  link?: string | null
  bookId?: string | null
  /** 不推送实时事件（仍会落库） */
  silent?: boolean
}

export function pushNotification(input: PushInput): NotificationDto {
  const row: NotificationRow = {
    id: uid('nt'),
    user_id: input.userId,
    type: input.type,
    title: input.title,
    content: input.content ?? '',
    actor_id: input.actorId ?? null,
    link: input.link ?? null,
    book_id: input.bookId ?? null,
    created_at: nowIso(),
    is_read: 0,
    read_at: null,
  }
  run(
    `INSERT INTO notifications(id, user_id, type, title, content, actor_id, link, book_id, created_at, is_read)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    row.id,
    row.user_id,
    row.type,
    row.title,
    row.content,
    row.actor_id,
    row.link,
    row.book_id,
    row.created_at,
  )
  if (!input.silent) {
    const prefs = getPrefs(input.userId)
    const enabled = prefs[input.type]
    if (enabled && !inQuietHours(prefs)) {
      afterCommit(() => emit(input.userId, 'notification', serializeNotification(row)))
    }
  }
  return serializeNotification(row)
}

export interface PreparedNotification {
  userId: string
  notification: NotificationDto
}

/** 批量落库（单条 SQL），在事务中调用时只写入不发送事件。 */
export function pushNotifications(inputs: PushInput[], options: { emit?: boolean } = {}): NotificationDto[] {
  if (!inputs.length) return []
  const rows: NotificationRow[] = inputs.map(input => ({
    id: uid('nt'),
    user_id: input.userId,
    type: input.type,
    title: input.title,
    content: input.content ?? '',
    actor_id: input.actorId ?? null,
    link: input.link ?? null,
    book_id: input.bookId ?? null,
    created_at: nowIso(),
    is_read: 0,
    read_at: null,
  }))
  run(
    `INSERT INTO notifications(id, user_id, type, title, content, actor_id, link, book_id, created_at, is_read)
     SELECT json_extract(value, '$.id'), json_extract(value, '$.user_id'), json_extract(value, '$.type'),
            json_extract(value, '$.title'), json_extract(value, '$.content'), json_extract(value, '$.actor_id'),
            json_extract(value, '$.link'), json_extract(value, '$.book_id'), json_extract(value, '$.created_at'), 0
     FROM json_each(?)`,
    JSON.stringify(rows),
  )
  const dtos = rows.map(serializeNotification)
  if (options.emit !== false) {
    const prepared = rows.flatMap((row, index) => inputs[index]?.silent ? [] : [{ userId: row.user_id, notification: dtos[index]! }])
    afterCommit(() => emitNotificationBatch(prepared))
  }
  return dtos
}

/** 事务提交后统一读取偏好并推送 SSE，避免在写锁内查询。 */
export function emitNotificationBatch(items: PreparedNotification[]): void {
  if (!items.length) return
  const prefs = prefsForUsers(items.map(item => item.userId))
  for (const { userId, notification } of items) {
    const pref = prefs.get(userId)!
    if (pref[notification.type] && !inQuietHours(pref)) emit(userId, 'notification', notification)
  }
}

export function notifyMany(
  userIds: string[],
  input: Omit<PushInput, 'userId'>,
  exclude?: string,
): number {
  const unique = [...new Set(userIds)].filter((id) => id && id !== exclude)
  if (!unique.length) return 0
  pushNotifications(unique.map(id => ({ ...input, userId: id })))
  return unique.length
}

function noticeFilter(type: unknown, conditions: string[], params: unknown[]) {
  if (type === 'all') return
  const types = typeof type === 'string' && noticeTypesFor(type)
  if (!types) throw new HttpError(400, '请选择有效的通知分类', 'INVALID_SELECTION')
  conditions.push(types.length === 1 ? 'type = ?' : `type IN (${types.map(() => '?').join(',')})`)
  params.push(...types)
}

// 列表、计数和跨页操作共用同一范围。批量操作不能因无效搜索词退化为操作全部。
function noticeScope(userId: string, opts: { type: unknown; unread?: boolean; through?: number; q?: unknown }) {
  const where = ['user_id = ?']
  const params: unknown[] = [userId]
  noticeFilter(opts.type, where, params)
  if (opts.unread) where.push('is_read = 0')
  if (opts.through !== undefined) { where.push('(SELECT sequence FROM notice_order WHERE notice_id=notifications.id)<=?'); params.push(opts.through) }
  if (opts.q !== undefined) {
    const q = typeof opts.q === 'string' ? opts.q.trim() : ''
    if (!q || q.length > noticeSearchLimit || q.includes('\0')) {
      throw new HttpError(400, `请填写 1 至 ${noticeSearchLimit} 字的通知搜索词`, 'INVALID_NOTICE_QUERY')
    }
    where.push('(instr(lower(title), lower(?)) > 0 OR instr(lower(content), lower(?)) > 0)')
    params.push(q, q)
  }
  return { where, params }
}

export function listNotifications(
  userId: string,
  opts: { type?: string; unread?: boolean; page: number; pageSize: number; offset: number; through?: number; q?: string },
): { items: NotificationDto[]; total: number } {
  const { where, params } = noticeScope(userId, { ...opts, type: opts.type ?? 'all' })
  const clause = where.join(' AND ')
  const total = Number(get<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE ${clause}`, ...params)?.n ?? 0)
  const rows = all<NotificationRow>(
    `SELECT * FROM notifications WHERE ${clause} ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?`,
    ...params,
    opts.pageSize,
    opts.offset,
  )
  return { items: rows.map(serializeNotification), total }
}

export function notificationCounts(userId: string) {
  const counts: Record<string,number> = { all: 0, ...Object.fromEntries(notificationTypes.map(type => [type,0])) }
  for (const row of all<{ type: string; n: number }>('SELECT type,COUNT(*) AS n FROM notifications WHERE user_id=? AND is_read=0 GROUP BY type', userId)) {
    counts[row.type] = row.n
    counts.all! += row.n
  }
  for (const [name, types] of Object.entries(noticeGroups)) {
    counts[name] = types.reduce((total, type) => total + (counts[type] ?? 0), 0)
  }
  return counts
}

function unreadVersion(userId: string) {
  return get<{version:number}>('SELECT version FROM notice_read_versions WHERE user_id=?', userId)?.version ?? 0
}

export function noticePage(userId: string, opts: Parameters<typeof listNotifications>[1]): NoticePage<NotificationDto> {
  const through = opts.through ?? get<{ last: number }>('SELECT COALESCE(MAX(o.sequence),0) AS last FROM notifications n CROSS JOIN notice_order o ON n.id=o.notice_id WHERE n.user_id=?',userId)!.last
  if (!Number.isSafeInteger(through) || through < 0) throw new HttpError(400,'无效的通知范围','INVALID_SELECTION')
  return { ...listNotifications(userId,{ ...opts,through }),through,unreadVersion:unreadVersion(userId),counts:notificationCounts(userId) }
}

export function batchNotifications(userId: string, input: Record<string,unknown>) {
  const { action, search } = input
  let expectedVersion: number | undefined
  const invalid = new HttpError(400,'请重新选择需要操作的通知','INVALID_SELECTION')
  if (typeof action !== 'string' || !['read','unread','delete'].includes(action)) throw invalid
  // 检索批次与旧批次互斥，搜索词缺失或位置错误时不能放宽范围。
  if (input.q !== undefined || (search !== undefined && (input.ids !== undefined || input.selection !== undefined))) throw invalid
  const { ids, selection, q } = search === undefined ? input : bodyObject(search)
  if (search !== undefined && q === undefined) throw invalid
  let scope: ReturnType<typeof noticeScope>
  const list = (values: unknown) => {
    if (!Array.isArray(values) || values.length > 1000 || values.some(id => typeof id !== 'string' || !id || id.length>128)) throw invalid
    return JSON.stringify(values)
  }
  if (ids !== undefined && selection === undefined) {
    if (!Array.isArray(ids) || !ids.length) throw invalid
    scope = noticeScope(userId, { type: 'all', q })
    scope.where.push('id IN (SELECT value FROM json_each(?))')
    scope.params.push(list(ids))
  } else if (ids === undefined && selection && typeof selection === 'object') {
    const { through, type, unread, except, unreadVersion: version, q: misplaced } = bodyObject(selection)
    if (misplaced !== undefined) throw invalid
    if (typeof through !== 'number' || !Number.isSafeInteger(through) || through < 1 || typeof unread !== 'boolean') throw invalid
    scope = noticeScope(userId, { type, unread, through, q })
    if (unread) {
      if (search !== undefined && version === undefined) throw invalid
      if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0)) throw invalid
      expectedVersion = version
    }
    scope.where.push('id NOT IN (SELECT value FROM json_each(?))')
    scope.params.push(list(except))
  } else throw invalid
  const { where, params } = scope
  return transaction(() => {
    if (expectedVersion !== undefined && expectedVersion !== unreadVersion(userId)) {
      throw new HttpError(409, '未读范围已变化，请核对后重新选择', 'NOTICE_SELECTION_CHANGED')
    }
    const clause = where.join(' AND ')
    const result = action === 'delete' ? run('DELETE FROM notifications WHERE ' + clause,...params)
      : run('UPDATE notifications SET is_read=?,read_at=? WHERE ' + clause + ' AND is_read!=?',Number(action==='read'),action==='read' ? nowIso() : null,...params,Number(action==='read'))
    return { changed:Number(result.changes), unread:unreadCount(userId) }
  })
}

export function pruneNotifications(now = new Date()) {
  return Number(run(`DELETE FROM notifications WHERE rowid IN (SELECT n.rowid FROM notification_prefs p JOIN notifications n ON n.user_id=p.user_id
    WHERE p.retention_days>0 AND n.is_read=1 AND COALESCE(n.read_at,n.created_at)<strftime('%Y-%m-%dT%H:%M:%fZ',?,'-'||p.retention_days||' days') LIMIT 500)`,now.toISOString()).changes)
}

export function unreadCount(userId: string): number {
  return Number(
    get<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', userId)?.n ?? 0,
  )
}

export function markRead(userId: string, id: string): boolean {
  const res = run(
    'UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?',
    nowIso(),
    id,
    userId,
  )
  return Number(res.changes) > 0
}

export function markAllRead(userId: string, type?: string): number {
  const where = ['user_id = ?', 'is_read = 0']
  const params: unknown[] = [userId]
  if (type && type !== 'all') noticeFilter(type, where, params)
  const res = run(
    `UPDATE notifications SET is_read = 1, read_at = ? WHERE ${where.join(' AND ')}`,
    nowIso(),
    ...params,
  )
  return Number(res.changes)
}

export function removeNotification(userId: string, id: string): boolean {
  return Number(run('DELETE FROM notifications WHERE id = ? AND user_id = ?', id, userId).changes) > 0
}

export function clearRead(userId: string): number {
  return Number(run('DELETE FROM notifications WHERE user_id = ? AND is_read = 1', userId).changes)
}

export function notifyActor(
  user: AuthUser | null,
  targetUserId: string | undefined | null,
  input: Omit<PushInput, 'userId' | 'actorId'>,
): void {
  if (!targetUserId || !user || targetUserId === user.id) return
  pushNotification({ ...input, userId: targetUserId, actorId: user.id })
}
