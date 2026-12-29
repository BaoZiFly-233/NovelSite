import { all, get, run, transaction } from '../db/client.ts'
import { findUserById, publicUser } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser, BookRow } from '../types.ts'
import { publishChapter } from './social.service.ts'
import { requireDirectPublication } from './publication.service.ts'
import { pushNotification } from './notification.service.ts'
import { arrangeIllustrations } from './illustration.service.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'

interface ManuscriptRow {
  id: string
  user_id: string
  book_id: string
  request_id: string
  title: string
  content: string
  illustrations: string
  status: 'draft' | 'scheduled' | 'published' | 'failed'
  scheduled_at: string | null
  published_chapter_id: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

function dto(row: ManuscriptRow) {
  const illustrations: Illustration[] = JSON.parse(row.illustrations)
  return { id: row.id, bookId: row.book_id, title: row.title, content: row.content, status: row.status,
    ...(illustrations.length && { illustrations }),
    scheduledAt: row.scheduled_at, chapterId: row.published_chapter_id, error: row.last_error,
    createdAt: row.created_at, updatedAt: row.updated_at }
}

function ownBook(user: AuthUser, bookId: string) {
  const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility != 'deleted'", bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  if (book.format === 'comic') throw new HttpError(400, '漫画作品不支持文本存稿', 'INVALID_FORMAT')
  if (book.author_id !== user.id && user.role !== 'admin') throw new HttpError(403, '没有权限管理该存稿', 'FORBIDDEN')
}

function ownManuscript(user: AuthUser, id: string, baseVersion?: unknown) {
  const row = get<ManuscriptRow>('SELECT * FROM creator_manuscripts WHERE id = ? AND user_id = ?', id, user.id)
  if (!row) throw new HttpError(404, '存稿不存在', 'MANUSCRIPT_NOT_FOUND')
  ownBook(user, row.book_id)
  if (baseVersion !== undefined && row.updated_at !== baseVersion) throw new HttpError(409, '存稿已变化，请刷新后重试', 'MANUSCRIPT_CONFLICT')
  return row
}

export function listManuscripts(user: AuthUser, bookId: string) {
  ownBook(user, bookId)
  return all<ManuscriptRow>('SELECT * FROM creator_manuscripts WHERE user_id = ? AND book_id = ? ORDER BY created_at DESC, rowid ASC', user.id, bookId).map(dto)
}

export function saveManuscript(user: AuthUser, bookId: string, input: Record<string, unknown>) {
  ownBook(user, bookId)
  const title = String(input.title ?? '').trim()
  const content = String(input.content ?? '')
  if (!title || title.length > 80 || !content.trim()) throw new HttpError(400, '请输入标题（最多 80 字）和正文', 'INVALID_MANUSCRIPT')
  const requestId = String(input.requestId ?? '')
  if (!/^[\w-]{8,80}$/.test(requestId)) throw new HttpError(400, '存稿请求编号无效', 'INVALID_REQUEST_ID')
  return transaction(() => {
    const illustrations = JSON.stringify(arrangeIllustrations(user.id, content, input.illustrations))
    const existing = get<ManuscriptRow>('SELECT * FROM creator_manuscripts WHERE user_id = ? AND request_id = ?', user.id, requestId)
    if (existing) {
      if (existing.book_id !== bookId || existing.title !== title || existing.content !== content || existing.illustrations !== illustrations) {
        throw new HttpError(409, '存稿内容与原请求不同', 'MANUSCRIPT_CONFLICT')
      }
      return dto(existing)
    }
    const id = uid('manuscript')
    const now = nowIso()
    run(`INSERT INTO creator_manuscripts(id, user_id, book_id, request_id, title, content, illustrations, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, user.id, bookId, requestId, title, content, illustrations, now, now)
    return dto(ownManuscript(user, id))
  })
}

export function scheduleManuscript(user: AuthUser, id: string, input: Record<string, unknown>) {
  if (typeof input.baseVersion !== 'string') throw new HttpError(409, '请刷新存稿状态后重试', 'MANUSCRIPT_CONFLICT')
  return transaction(() => {
    const row = ownManuscript(user, id, input.baseVersion)
    if (row.status === 'published') throw new HttpError(409, '存稿已发布', 'MANUSCRIPT_PUBLISHED')
    const cancel = input.scheduledAt === null
    if (!cancel) requireDirectPublication()
    const timestamp = typeof input.scheduledAt === 'string' ? Date.parse(input.scheduledAt) : NaN
    if (!cancel && (!Number.isFinite(timestamp) || timestamp <= Date.now() || timestamp > Date.now() + 366 * 86400_000)) {
      throw new HttpError(400, '请选择未来一年内的发布时间', 'INVALID_SCHEDULE')
    }
    const now = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString()
    run('UPDATE creator_manuscripts SET status = ?, scheduled_at = ?, last_error = NULL, updated_at = ? WHERE id = ?',
      cancel ? 'draft' : 'scheduled', cancel ? null : new Date(timestamp).toISOString(), now, id)
    return dto(ownManuscript(user, id))
  })
}

export function publishManuscript(user: AuthUser, id: string) {
  const row = ownManuscript(user, id)
  return publishChapter(user, row.book_id, { title: row.title, content: row.content, illustrations: JSON.parse(row.illustrations), requestId: `manuscript-${row.id}` }, row.id)
}

export function deleteManuscript(user: AuthUser, id: string, baseVersion: unknown) {
  if (typeof baseVersion !== 'string') throw new HttpError(409, '请刷新存稿状态后重试', 'MANUSCRIPT_CONFLICT')
  return transaction(() => {
    const row = ownManuscript(user, id, baseVersion)
    if (row.status === 'scheduled') throw new HttpError(409, '请先取消定时发布', 'MANUSCRIPT_SCHEDULED')
    run('DELETE FROM creator_manuscripts WHERE id = ?', id)
    return { deleted: true }
  })
}

export function processScheduledManuscripts(now = nowIso()) {
  const due = all<ManuscriptRow>("SELECT * FROM creator_manuscripts WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at, created_at, id LIMIT 100", now)
  let published = 0
  for (const row of due) {
    try {
      const owner = findUserById(row.user_id)
      if (!owner) throw new Error('作者账号不存在')
      publishChapter(publicUser(owner), row.book_id, { title: row.title, content: row.content, illustrations: JSON.parse(row.illustrations), requestId: `manuscript-${row.id}` }, row.id, { version: row.updated_at, dueAt: now })
      published++
    } catch (error) {
      transaction(() => {
        const changed = run("UPDATE creator_manuscripts SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled' AND updated_at = ?",
          error instanceof Error ? error.message : '发布失败', nowIso(), row.id, row.updated_at)
        if (Number(changed.changes)) pushNotification({ userId: row.user_id, type: 'creation', title: '定时发布失败',
          content: `${row.title}：${error instanceof Error ? error.message : '请前往存稿箱检查'}`, link: '/creator', bookId: row.book_id, silent: true })
      })
    }
  }
  return published
}
