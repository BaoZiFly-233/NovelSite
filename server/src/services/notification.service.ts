import { all, get, json, run } from '../db/client.ts'
import { emit } from '../lib/sse.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

export type NotificationType = 'system' | 'like' | 'comment' | 'follow' | 'update' | 'level' | 'mention'

export interface NotificationPrefs {
  like: boolean
  comment: boolean
  follow: boolean
  update: boolean
  system: boolean
  level: boolean
  mention: boolean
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

export function getPrefs(userId: string): NotificationPrefs {
  const row = get<{
    like_enabled: number
    comment_enabled: number
    follow_enabled: number
    update_enabled: number
    system_enabled: number
    level_enabled: number
    mention_enabled: number
    quiet: number
    quiet_start: string
    quiet_end: string
    email_digest: number
  }>('SELECT * FROM notification_prefs WHERE user_id = ?', userId)
  if (!row) {
    const at = nowIso()
    run(
      `INSERT INTO notification_prefs(user_id, quiet_start, quiet_end, updated_at) VALUES(?, ?, ?, ?)`,
      userId,
      DEFAULT_PREFS.quietStart,
      DEFAULT_PREFS.quietEnd,
      at,
    )
    return { ...DEFAULT_PREFS }
  }
  return {
    like: !!row.like_enabled,
    comment: !!row.comment_enabled,
    follow: !!row.follow_enabled,
    update: !!row.update_enabled,
    system: !!row.system_enabled,
    level: !!row.level_enabled,
    mention: !!row.mention_enabled,
    quiet: !!row.quiet,
    quietStart: row.quiet_start,
    quietEnd: row.quiet_end,
    emailDigest: !!row.email_digest,
  }
}

export function updatePrefs(userId: string, patch: Partial<NotificationPrefs>): NotificationPrefs {
  const cur = getPrefs(userId)
  const next = { ...cur, ...patch }
  run(
    `UPDATE notification_prefs SET
      like_enabled = ?, comment_enabled = ?, follow_enabled = ?, update_enabled = ?,
      system_enabled = ?, level_enabled = ?, mention_enabled = ?,
      quiet = ?, quiet_start = ?, quiet_end = ?, email_digest = ?, updated_at = ?
     WHERE user_id = ?`,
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
    userId,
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
      emit(input.userId, 'notification', serializeNotification(row))
    }
  }
  return serializeNotification(row)
}

export function notifyMany(
  userIds: string[],
  input: Omit<PushInput, 'userId'>,
  exclude?: string,
): number {
  const unique = [...new Set(userIds)].filter((id) => id && id !== exclude)
  for (const id of unique) pushNotification({ ...input, userId: id })
  return unique.length
}

export function listNotifications(
  userId: string,
  opts: { type?: string; unread?: boolean; page: number; pageSize: number; offset: number },
): { items: NotificationDto[]; total: number } {
  const where = ['user_id = ?']
  const params: unknown[] = [userId]
  if (opts.type && opts.type !== 'all') {
    where.push('type = ?')
    params.push(opts.type)
  }
  if (opts.unread) where.push('is_read = 0')
  const clause = where.join(' AND ')
  const total = Number(get<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE ${clause}`, ...params)?.n ?? 0)
  const rows = all<NotificationRow>(
    `SELECT * FROM notifications WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    opts.pageSize,
    opts.offset,
  )
  return { items: rows.map(serializeNotification), total }
}

export function unreadCount(userId: string): number {
  return Number(
    get<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', userId)?.n ?? 0,
  )
}

export function markRead(userId: string, id: string): boolean {
  const res = run(
    'UPDATE notifications SET is_read = 1, read_at = ? WHERE id = ? AND user_id = ?',
    nowIso(),
    id,
    userId,
  )
  return Number(res.changes) > 0
}

export function markAllRead(userId: string, type?: string): number {
  const res =
    type && type !== 'all'
      ? run('UPDATE notifications SET is_read = 1, read_at = ? WHERE user_id = ? AND type = ?', nowIso(), userId, type)
      : run('UPDATE notifications SET is_read = 1, read_at = ? WHERE user_id = ?', nowIso(), userId)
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

export function prefsRowToDto(raw: unknown): NotificationPrefs {
  return json<NotificationPrefs>(raw, DEFAULT_PREFS)
}
