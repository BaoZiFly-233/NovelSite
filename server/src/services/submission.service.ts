import { createHash, randomUUID } from 'node:crypto'
import { submissionKinds, type EditorialList, type ReleaseMode, type RevisionContent, type Submission, type SubmissionKind, type SubmissionState } from '../../../shared/contracts/editorial.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { findUserById, publicUser } from '../lib/auth.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser, BookRow } from '../types.ts'
import { editableChapter, updateChapter } from './creator.service.ts'
import { pushNotification } from './notification.service.ts'
import { publishChapter } from './social.service.ts'
import { applyOutline, planOutline } from './outline.service.ts'
import { arrangeIllustrations, attachSubmissionArt } from './illustration.service.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'

export const submissionColumns = `s.id,s.book_id AS bookId,b.title AS bookTitle,u.name AS author,r.title,s.kind,s.status,s.version,
  r.chapter_id AS chapterId,s.published_chapter_id AS publishedChapterId,s.mode,s.scheduled_at AS scheduledAt,
  s.created_at AS createdAt,s.updated_at AS updatedAt,s.note`
export const submissionTables = `FROM editorial_submissions s JOIN chapter_revisions r ON r.id=s.id
  JOIN users u ON s.author_id=u.id JOIN books b ON b.id=s.book_id`

interface RecordRow {
  id: string
  author_id: string
  book_id: string
  kind: SubmissionKind
  status: SubmissionState
  version: number
  mode: ReleaseMode
  scheduled_at: string | null
  owner_id: string | null
  first_reviewer: string | null
  expires: number | null
}

export function loadSubmission(id: string, authorId?: string) {
  const row = get<RecordRow>('SELECT * FROM editorial_submissions WHERE id=?', id)
  if (!row || (authorId && authorId !== row.author_id)) throw new HttpError(404, '未找到投稿', 'SUBMISSION_NOT_FOUND')
  return row
}

export function submissionInfo(id: string) {
  return get<Submission>(`SELECT ${submissionColumns} ${submissionTables} WHERE s.id=?`, id)!
}

export function revisionContent(id: string) {
  const row = get<{ chapterId: string | null; baseVersion: string | null; title: string; content: string; pages: string; illustrations: string }>(
    'SELECT chapter_id AS chapterId,base_version AS baseVersion,title,content,pages,illustrations FROM chapter_revisions WHERE id=?', id)!
  const { pages, illustrations, ...rest } = row
  const pictures: Illustration[] = JSON.parse(illustrations)
  return { ...rest, pages: JSON.parse(pages) as string[], ...(pictures.length && { illustrations: pictures }) }
}

export function authorSubmissions(user: AuthUser, bookId: string, offset: number): EditorialList<Submission> {
  const items = all<Submission>(`SELECT ${submissionColumns} ${submissionTables} WHERE s.author_id=? AND s.book_id=?
    ORDER BY s.created_at DESC,s.id LIMIT 21 OFFSET ?`, user.id, bookId, offset)
  return { items: items.slice(0, 20), more: items.length > 20 }
}

export function recordEvent(id: string, actorId: string, action: string, note = '', internal = '', checks: readonly string[] = []) {
  run('INSERT INTO editorial_events(submission_id,actor_id,action,note,internal,checks,created_at) VALUES(?,?,?,?,?,?,?)',
    id, actorId, action, note, internal, JSON.stringify(checks), nowIso())
  audit({ actorId, action: 'submission.' + action, targetId: id, targetType: 'submission' })
}

export function informAuthor(row: RecordRow, title: string) {
  pushNotification({ userId: row.author_id, type: 'review', title, content: '请到创作中心查看投稿进度。', link: '/creator?tab=submissions&book=' + encodeURIComponent(row.book_id), bookId: row.book_id })
}

function authorBook(authorId: string, bookId: string) {
  const book = get<BookRow>("SELECT * FROM books WHERE id=? AND author_id=? AND visibility != 'deleted'", bookId, authorId)
  if (!book) throw new HttpError(403, '只能提交本人作品', 'FORBIDDEN')
  return book
}

function lifecycle(book: BookRow, kind: SubmissionKind, publish = false) {
  const paused = !!get('SELECT 1 FROM paused_books WHERE book_id=?', book.id)
  const visible = book.visibility === 'public'
  if ((kind === 'list' && book.visibility !== 'private') || (kind === 'unlist' && !visible) ||
    (kind === 'pause' && (book.status !== 'serial' || paused)) || (kind === 'resume' && !paused && book.status !== 'done') ||
    (kind === 'complete' && book.status === 'done')) throw new HttpError(409, '作品状态不符合申请条件', 'BOOK_STATE_CHANGED')
  if (!publish) return
  const now = nowIso()
  if (kind === 'list' || kind === 'unlist') run('UPDATE books SET visibility=?,updated_at=? WHERE id=?', kind === 'list' ? 'public' : 'private', now, book.id)
  else {
    if (kind === 'pause') run('INSERT INTO paused_books(book_id,paused_at) VALUES(?,?)', book.id, now)
    else run('DELETE FROM paused_books WHERE book_id=?', book.id)
    run('UPDATE books SET status=?,updated_at=? WHERE id=?', kind === 'complete' ? 'done' : 'serial', now, book.id)
  }
}

function validatePages(userId: string, pages: unknown): string[] {
  if (!Array.isArray(pages) || !pages.length || pages.length > 100 || pages.some(page => typeof page !== 'string')) {
    throw new HttpError(400, '漫画每话需要上传 1 至 100 页', 'INVALID_COMIC')
  }
  const valid = get<{ total: number }>(`SELECT COUNT(*) AS total FROM comic_uploads WHERE user_id=?
    AND url IN (SELECT value FROM json_each(?))`, userId, JSON.stringify(pages))
  if (valid?.total !== new Set(pages).size) throw new HttpError(400, '漫画页未上传或已过期', 'INVALID_PAGE')
  return pages
}

function chapterDraft(user: AuthUser, book: BookRow, chapterId: string | null, input: Record<string, unknown>): RevisionContent {
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const content = typeof input.content === 'string' ? input.content : ''
  if (!title || title.length > 80) throw new HttpError(400, '章节标题需要 1 至 80 字', 'INVALID_TITLE')
  if (book.format === 'comic') {
    if (chapterId || content || input.illustrations !== undefined) throw new HttpError(400, '漫画需按页提交新话', 'INVALID_COMIC')
    return { title, content, pages: validatePages(book.author_id, input.pages) }
  }
  if (input.pages !== undefined || !content.trim()) throw new HttpError(400, '请填写章节正文', 'EMPTY_CHAPTER')
  const current = chapterId ? editableChapter(user, chapterId) : undefined
  const illustrations = arrangeIllustrations(user.id, content, input.illustrations, current)
  return { title, content, pages: [], illustrations }
}

function releaseTime(value: unknown) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  if (!Number.isFinite(time) || time <= Date.now() || time > Date.now() + 366 * 86400_000) throw new HttpError(400, '请选择未来一年内的发布时间', 'INVALID_SCHEDULE')
  return new Date(time).toISOString()
}

export function submitRevision(user: AuthUser, bookId: string, input: Record<string, unknown>) {
  const { requestId } = input
  if (typeof requestId !== 'string' || !/^[\w-]{8,80}$/.test(requestId)) throw new HttpError(400, '投稿编号无效', 'INVALID_REQUEST_ID')
  if (typeof input.kind !== 'string' || !Object.hasOwn(submissionKinds, input.kind)) throw new HttpError(400, '投稿类型无效', 'INVALID_KIND')
  const kind = input.kind as SubmissionKind
  const manuscript = kind === 'chapter' || kind === 'revise'
  const mode = input.mode ?? 'immediate'
  if ((mode !== 'immediate' && mode !== 'hold' && mode !== 'schedule') || (!manuscript && mode !== 'immediate')) {
    throw new HttpError(400, '请选择有效的发布方式', 'INVALID_MODE')
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([bookId, kind, input.title, input.content, input.pages,
    input.chapterId, input.baseVersion, mode, input.scheduledAt, ...(input.illustrations === undefined ? [] : [input.illustrations]),
    ...(kind === 'outline' ? [input.outline] : [])])).digest('hex')
  return transaction(() => {
    const book = authorBook(user.id, bookId)
    const prior = get<{ id: string; fingerprint: string }>('SELECT id,fingerprint FROM editorial_submissions WHERE author_id=? AND request_id=?', user.id, requestId)
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new HttpError(409, '投稿编号已用于不同稿件', 'SUBMISSION_CONFLICT')
      return submissionInfo(prior.id)
    }
    const scheduled = mode === 'schedule' ? releaseTime(input.scheduledAt) : null
    const chapterId = kind === 'revise' ? String(input.chapterId ?? '') : null
    let baseVersion: string | null = null
    if (chapterId !== null) {
      const chapter = get<{ updated_at: string }>("SELECT updated_at FROM chapters WHERE id=? AND book_id=? AND status='published'", chapterId, bookId)
      if (!chapter || chapter.updated_at !== input.baseVersion) throw new HttpError(409, '章节已更新，请重新核对', 'CHAPTER_CONFLICT')
      baseVersion = chapter.updated_at
    }
    const outline = kind === 'outline' ? planOutline(user, book.id, input.outline) : null
    if (outline) baseVersion = outline.change.version
    else if (!manuscript) {
      lifecycle(book, kind)
      baseVersion = book.updated_at
      if (typeof input.content !== 'string' || !input.content.trim() || input.content.length > 1000) throw new HttpError(400, '请填写 1 至 1000 字申请原因', 'INVALID_REASON')
    }
    const draft: RevisionContent = manuscript ? chapterDraft(user, book, chapterId, input) : {
      title: outline?.title ?? submissionKinds[kind], content: outline?.content ?? String(input.content).trim(), pages: [],
    }
    const duplicate = get(`SELECT 1 FROM editorial_submissions s JOIN chapter_revisions r ON s.id=r.id
      WHERE s.book_id=? AND s.status IN ('initial','final','approved','scheduled','failed') AND
      ((?='chapter' AND s.kind='chapter' AND r.title=?) OR (?='revise' AND r.chapter_id=?) OR
      (?=0 AND s.kind NOT IN ('chapter','revise')))`, bookId, kind, draft.title, kind, chapterId, Number(manuscript))
    if (duplicate) throw new HttpError(409, '已有相关投稿，请到投稿记录查看', 'SUBMISSION_PENDING')
    const now = nowIso()
    const id = randomUUID()
    run(`INSERT INTO chapter_revisions(id,book_id,author_id,chapter_id,base_version,title,content,pages,illustrations,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, id, bookId, user.id, chapterId, baseVersion, draft.title, draft.content, JSON.stringify(draft.pages), JSON.stringify(draft.illustrations ?? []), now)
    run(`INSERT INTO editorial_submissions(id,author_id,book_id,kind,request_id,fingerprint,status,mode,scheduled_at,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'initial',?,?,?,?)`, id, user.id, bookId, kind, requestId, fingerprint, mode, scheduled, now, now)
    if (outline) run('INSERT INTO outline_changes(submission_id,payload) VALUES(?,?)', id, JSON.stringify(outline.change))
    attachSubmissionArt(id, [...draft.pages, ...(draft.illustrations ?? []).map(picture => picture.url)])
    recordEvent(id, user.id, 'submit')
    return submissionInfo(id)
  })
}

function publishApproved(id: string, actorId: string) {
  const row = loadSubmission(id)
  if (!['approved', 'scheduled', 'failed'].includes(row.status)) throw new HttpError(409, '当前稿件无法发布', 'NOT_APPROVED')
  const author = findUserById(row.author_id)
  if (!author || !['admin', 'author'].includes(author.role) || author.status !== 'active') throw new HttpError(409, '作者状态已变化', 'ACCOUNT_CHANGED')
  const user = publicUser(author)
  const book = authorBook(user.id, row.book_id)
  const draft = revisionContent(id)
  let chapterId: string | null = null
  if (row.kind === 'chapter') {
    const result = publishChapter(user, row.book_id, {
      title: draft.title, content: draft.content, requestId: 'approved-' + id,
      pages: draft.pages.length ? draft.pages : undefined,
      illustrations: draft.illustrations,
    }, undefined, undefined, id)
    chapterId = result.chapter.id
  } else if (row.kind === 'revise') {
    chapterId = draft.chapterId!
    const current = editableChapter(user, chapterId)
    if (current.updatedAt !== draft.baseVersion) throw new HttpError(409, '公开版本已变更，请核对后重新投稿', 'CHAPTER_CONFLICT')
    updateChapter(user, chapterId, { title: draft.title, content: draft.content, illustrations: draft.illustrations ?? [], baseVersion: draft.baseVersion }, id)
  } else if (row.kind === 'outline') {
    applyOutline(user, row.book_id, undefined, id)
  } else {
    if (book.updated_at !== draft.baseVersion) throw new HttpError(409, '作品已更新，请重新核对申请', 'BOOK_STATE_CHANGED')
    lifecycle(book, row.kind, true)
  }
  run(`UPDATE editorial_submissions SET status='published',published_chapter_id=?,version=version+1,updated_at=? WHERE id=?`, chapterId, nowIso(), id)
  recordEvent(id, actorId, 'publish')
  informAuthor(row, chapterId ? '审核稿件已发布' : '作品状态申请已通过')
}

export function finalizeSubmission(id: string, actorId: string) {
  const row = loadSubmission(id)
  const scheduled = row.mode === 'schedule' && row.scheduled_at! > nowIso()
  run(`UPDATE editorial_submissions SET status=?,owner_id=NULL,expires=NULL,version=version+1,updated_at=? WHERE id=?`,
    scheduled ? 'scheduled' : 'approved', nowIso(), id)
  if (!scheduled && row.mode !== 'hold') publishApproved(id, actorId)
  else informAuthor(row, scheduled ? '投稿已通过，等待定时发布' : '投稿已通过，等待发布')
}

export function authorAction(user: AuthUser, id: string, input: Record<string, unknown>) {
  return transaction(() => {
    const row = loadSubmission(id, user.id)
    if (input.action === 'publish' && row.status === 'published') return submissionInfo(id)
    if (input.action === 'withdraw' && row.status === 'withdrawn') return submissionInfo(id)
    if (row.version !== input.version) throw new HttpError(409, '投稿进度已变化，请刷新后重试', 'SUBMISSION_CHANGED')
    if (input.action === 'withdraw' && ['initial', 'final', 'approved', 'scheduled', 'failed'].includes(row.status)) {
      run("UPDATE editorial_submissions SET status='withdrawn',owner_id=NULL,expires=NULL,updated_at=?,version=version+1 WHERE id=?", nowIso(), id)
      recordEvent(id, user.id, 'withdraw')
    } else if (input.action === 'publish' && ['approved', 'scheduled', 'failed'].includes(row.status)) {
      publishApproved(id, user.id)
    } else if (input.action === 'schedule' && ['approved', 'scheduled', 'failed'].includes(row.status)) {
      const time = input.scheduledAt === null ? null : releaseTime(input.scheduledAt)
      run('UPDATE editorial_submissions SET status=?,mode=?,scheduled_at=?,updated_at=?,version=version+1 WHERE id=?',
        time ? 'scheduled' : 'approved', time ? 'schedule' : 'hold', time, nowIso(), id)
      recordEvent(id, user.id, time ? 'schedule' : 'unschedule')
    } else throw new HttpError(409, '当前状态不能执行此操作', 'INVALID_ACTION')
    return submissionInfo(id)
  })
}

export function processApprovedSubmissions(now = nowIso()) {
  const due = all<{ id: string; version: number; author_id: string }>(`SELECT id,version,author_id FROM editorial_submissions
    WHERE status='scheduled' AND scheduled_at<=? ORDER BY scheduled_at,created_at,id LIMIT 30`, now)
  let published = 0
  for (const pending of due) {
    try {
      const completed = transaction(() => {
        const row = loadSubmission(pending.id)
        if (row.version !== pending.version || row.status !== 'scheduled' || !row.scheduled_at || row.scheduled_at > now) return false
        publishApproved(row.id, row.author_id)
        return true
      })
      if (completed) published++
    } catch {
      transaction(() => {
        const changed = run(`UPDATE editorial_submissions SET status='failed',updated_at=?,version=version+1
          WHERE id=? AND version=? AND status='scheduled'`, nowIso(), pending.id, pending.version)
        if (changed.changes) {
          recordEvent(pending.id, pending.author_id, 'failed')
          informAuthor(loadSubmission(pending.id), '定时发布未成功，请核对作品和账号状态')
        }
      })
    }
  }
  return published
}
