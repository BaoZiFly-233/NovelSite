import { all, count, get, json, run, transaction } from '../db/client.ts'
import { isProfileBanner } from '../../../shared/contracts/profile.ts'
import { verifyPassword } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { dayKey, nowIso, uid, type PageInput } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { bookDto, type BookDto } from './catalog.service.ts'
import { completeGrowth, rewardDaily } from './level.service.ts'
import { getPrefs, notifyActor, pushNotification } from './notification.service.ts'

const DEFAULT_READER_SETTINGS = {
  fontId: 'kai',
  fontSize: 18,
  lineHeight: 1.9,
  paraSpacing: 0.9,
  pageWidth: 720,
  theme: 'white',
  showParaCount: true,
  danmaku: true,
  danmakuOpacity: 0.5,
  ttsRate: 1,
}

export interface ShelfRow {
  book_id: string
  added_at: string
  pinned: number
}

export function listShelf(userId: string, viewer: AuthUser | null, page: PageInput) {
  const total = count('SELECT COUNT(*) AS n FROM shelf_items WHERE user_id = ?', userId)
  const rows = all<{ book_id: string; added_at: string; pinned: number }>(
    'SELECT book_id, added_at, pinned FROM shelf_items WHERE user_id = ? ORDER BY pinned DESC, added_at DESC LIMIT ? OFFSET ?',
    userId,
    page.pageSize,
    page.offset,
  )
  const items = rows
    .map((r) => {
      const book = get<Parameters<typeof bookDto>[0]>('SELECT * FROM books WHERE id = ?', r.book_id)
      return book
        ? {
            ...bookDto(book, viewer),
            addedAt: r.added_at,
            pinned: !!r.pinned,
          }
        : null
    })
    .filter((x): x is BookDto & { addedAt: string; pinned: boolean } => !!x)
  return { items, total, page }
}

export function setShelf(user: AuthUser, bookId: string, inShelf: boolean) {
  const book = get<{ id: string; title: string; author_id: string }>('SELECT id, title, author_id FROM books WHERE id = ?', bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const changed = transaction(() => {
    const result = inShelf
      ? run('INSERT OR IGNORE INTO shelf_items(user_id, book_id, added_at, pinned) VALUES(?, ?, ?, 0)', user.id, bookId, nowIso())
      : run('DELETE FROM shelf_items WHERE user_id = ? AND book_id = ?', user.id, bookId)
    if (!result.changes) return false
    run('UPDATE books SET followers = MAX(0, followers + ?) WHERE id = ?', inShelf ? 1 : -1, bookId)
    return true
  })
  if (inShelf && changed) {
    completeGrowth(user.id, 'shelf')
    notifyActor(user, book.author_id, {
      type: 'like',
      title: `${user.name} 收藏了《${book.title}》`,
      content: '作品多了一位追更的读者。',
      link: `/book/${bookId}`,
      bookId,
    })
  }
  return { inShelf, followers: get<{ followers: number }>('SELECT followers FROM books WHERE id = ?', bookId)!.followers }
}

export function pinShelf(user: AuthUser, bookId: string, pinned: boolean) {
  const res = run('UPDATE shelf_items SET pinned = ? WHERE user_id = ? AND book_id = ?', pinned ? 1 : 0, user.id, bookId)
  if (!Number(res.changes)) throw new HttpError(404, '书架中没有这本书', 'SHELF_ITEM_NOT_FOUND')
  const totalPinned = count('SELECT COUNT(*) AS n FROM shelf_items WHERE user_id = ? AND pinned = 1', user.id)
  if (totalPinned > 8) {
    run('UPDATE shelf_items SET pinned = 0 WHERE user_id = ? AND book_id = ?', user.id, bookId)
    throw new HttpError(409, '最多置顶 8 本书', 'PIN_LIMIT')
  }
  return { pinned }
}

export function listHistory(userId: string, viewer: AuthUser | null, page: PageInput) {
  const total = count('SELECT COUNT(*) AS n FROM history_items WHERE user_id = ?', userId)
  const rows = all<{
    book_id: string
    chapter_id: string | null
    chapter_index: number
    chapter_title: string
    read_at: string
  }>(
    'SELECT book_id, chapter_id, chapter_index, chapter_title, read_at FROM history_items WHERE user_id = ? ORDER BY read_at DESC LIMIT ? OFFSET ?',
    userId,
    page.pageSize,
    page.offset,
  )
  const items = rows
    .map((r) => {
      const book = get<Parameters<typeof bookDto>[0]>('SELECT * FROM books WHERE id = ?', r.book_id)
      return book
        ? {
            book: bookDto(book, viewer),
            chapterId: r.chapter_id,
            chapterIndex: Number(r.chapter_index),
            chapterTitle: r.chapter_title,
            at: r.read_at,
          }
        : null
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
  return { items, total, page }
}

export function clearHistory(userId: string) {
  return { deleted: Number(run('DELETE FROM history_items WHERE user_id = ?', userId).changes) }
}

export function setProgress(user: AuthUser, bookId: string, input: Record<string, unknown>) {
  const chapter = get<{ id: string; chapter_index: number }>(
    `SELECT c.id, c.chapter_index FROM chapters c JOIN books b ON b.id = c.book_id
     WHERE c.book_id = ? AND c.status = 'published' AND b.visibility = 'public'
     AND ${input.chapterId ? 'c.id' : 'c.chapter_index'} = ?`,
    bookId, input.chapterId ? String(input.chapterId) : Number(input.chapterIndex ?? 0),
  )
  if (!chapter) throw new HttpError(404, '找不到对应章节', 'CHAPTER_NOT_FOUND')
  const chapterId = chapter.id
  const percent = Math.max(0, Math.min(100, Number(input.percent) || 0))
  const paraIndex = input.paraIndex == null ? null : Number(input.paraIndex)
  const paraOffset = Number(input.paraOffset ?? 0)
  if (paraIndex !== null && (!Number.isSafeInteger(paraIndex) || !Number.isFinite(paraOffset) || paraOffset < 0 || paraOffset > 1 ||
    !get('SELECT 1 FROM paragraphs WHERE chapter_id = ? AND para_index = ?', chapterId, paraIndex))) {
    throw new HttpError(400, '段落位置无效', 'INVALID_ANCHOR')
  }
  return transaction(() => {
    run(`INSERT INTO reading_progress(user_id, book_id, chapter_id, chapter_index, percent, updated_at)
         VALUES(?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, book_id) DO UPDATE SET
           chapter_id = excluded.chapter_id, chapter_index = excluded.chapter_index,
           percent = excluded.percent, updated_at = excluded.updated_at`,
      user.id, bookId, chapterId, chapter.chapter_index, percent, nowIso())
    if (paraIndex === null) run('DELETE FROM reading_anchors WHERE user_id = ? AND book_id = ?', user.id, bookId)
    else run('INSERT OR REPLACE INTO reading_anchors(user_id, book_id, chapter_id, para_index, para_offset) VALUES(?, ?, ?, ?, ?)',
      user.id, bookId, chapterId, paraIndex, paraOffset)
    return { bookId, chapterId, chapterIndex: chapter.chapter_index, percent, paraIndex, paraOffset }
  })
}

const progressSql = `SELECT p.*, a.para_index AS paraIndex, a.para_offset AS paraOffset
  FROM reading_progress p LEFT JOIN reading_anchors a USING(user_id, book_id, chapter_id)`

export function getProgress(userId: string, bookId: string) {
  return (
    get<{ chapter_id: string | null; chapter_index: number; percent: number; updated_at: string }>(
      `${progressSql} WHERE p.user_id = ? AND p.book_id = ?`,
      userId,
      bookId,
    ) ?? null
  )
}

export function allProgress(userId: string) {
  return all<{ book_id: string; chapter_id: string | null; chapter_index: number; percent: number; updated_at: string; paraIndex: number | null; paraOffset: number | null }>(
    `${progressSql} WHERE p.user_id = ? ORDER BY p.updated_at DESC`,
    userId,
  ).map((p) => ({
    bookId: p.book_id,
    chapterId: p.chapter_id,
    chapterIndex: Number(p.chapter_index),
    percent: Number(p.percent),
    paraIndex: p.paraIndex,
    paraOffset: p.paraOffset,
    updatedAt: p.updated_at,
  }))
}

export function library(userId: string) {
  return {
    bookmarks: listBookmarks(userId).items,
    notes: listNotes(userId).items,
    readingLog: Object.fromEntries(readingStats(userId, 7).days.map((item) => [item.date, item.minutes])),
    shelf: all(`SELECT book_id AS bookId, added_at AS addedAt, pinned FROM shelf_items
      WHERE user_id = ? ORDER BY pinned DESC, added_at DESC`, userId).map((row) => ({ ...row, pinned: !!row.pinned })),
    history: all(`SELECT book_id AS bookId, chapter_id AS chapterId, chapter_index AS chapterIndex,
      chapter_title AS chapterTitle, read_at AS at FROM history_items WHERE user_id = ? ORDER BY read_at DESC LIMIT 60`, userId),
    progress: allProgress(userId),
  }
}

export interface InteractionFilters {
  userIds?: string[]
  reviewIds?: string[]
  commentIds?: string[]
  listIds?: string[]
}

export function interactions(userId: string, filters?: InteractionFilters) {
  const scoped = filters && (filters.userIds || filters.reviewIds || filters.commentIds || filters.listIds)
  const ids = (table: string, column: string, filterIds?: string[], userColumn = 'user_id') => {
    if (!scoped) return all<{ id: string }>(`SELECT ${column} AS id FROM ${table} WHERE ${userColumn} = ?`, userId).map((row) => row.id)
    if (!filterIds?.length) return []
    const unique = [...new Set(filterIds)].slice(0, 200)
    return all<{ id: string }>(
      `SELECT ${column} AS id FROM ${table} WHERE ${userColumn} = ? AND ${column} IN (${unique.map(() => '?').join(',')})`,
      userId, ...unique,
    ).map((row) => row.id)
  }
  return {
    following: scoped ? ids('follows', 'following_id', filters?.userIds, 'follower_id') : ids('follows', 'following_id', undefined, 'follower_id'),
    likedComments: scoped ? ids('comment_likes', 'comment_id', filters?.commentIds) : ids('comment_likes', 'comment_id'),
    likedReviews: scoped ? ids('review_likes', 'review_id', filters?.reviewIds) : ids('review_likes', 'review_id'),
    likedLists: scoped ? ids('booklist_likes', 'list_id', filters?.listIds) : ids('booklist_likes', 'list_id'),
    savedLists: scoped ? ids('booklist_saves', 'list_id', filters?.listIds) : ids('booklist_saves', 'list_id'),
  }
}

/** 登录初始化只返回首屏必需的书架与少量通知状态，其余数据按页面按需加载。 */
export function bootstrap(userId: string) {
  return {
    shelf: all<{ bookId: string; addedAt: string; pinned: number }>(
      `SELECT book_id AS bookId, added_at AS addedAt, pinned FROM shelf_items
       WHERE user_id = ? ORDER BY pinned DESC, added_at DESC`,
      userId,
    ).map((row) => ({ ...row, pinned: !!row.pinned })),
    notifications: {
      unread: count('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', userId),
      prefs: getPrefs(userId),
    },
  }
}

export function libraryBooks(userId: string) {
  return all(`SELECT id, title, author, category, cover_url AS coverUrl,
    CASE WHEN cover_url LIKE '%/uploads/%.webp' AND cover_url NOT LIKE '%-480.webp' THEN replace(cover_url, '.webp', '-480.webp') ELSE NULL END AS coverThumbUrl,
    status, format, chapters_count AS chapters, updated_at AS updatedAt,
    (SELECT id FROM chapters WHERE book_id = books.id AND status = 'published' ORDER BY chapter_index LIMIT 1) AS firstChapterId
    FROM books WHERE visibility = 'public' AND id IN (
      SELECT book_id FROM shelf_items WHERE user_id = ? UNION SELECT book_id FROM history_items WHERE user_id = ?
      UNION SELECT book_id FROM bookmarks WHERE user_id = ? UNION SELECT book_id FROM notes WHERE user_id = ?
    )`, userId, userId, userId, userId)
}

/* ───────────────────────── 书签 ───────────────────────── */

export function listBookmarks(userId: string, bookId?: string, page?: PageInput) {
  const where = ['user_id = ?']
  const params: unknown[] = [userId]
  if (bookId) {
    where.push('book_id = ?')
    params.push(bookId)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM bookmarks WHERE ${clause}`, ...params)
  const limit = page?.pageSize ?? 200
  const offset = page?.offset ?? 0
  const items = all<Record<string, unknown>>(
    `SELECT * FROM bookmarks WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  ).map(bookmarkDto)
  return { items, total, page: page ?? { page: 1, pageSize: limit, offset } }
}

function bookmarkDto(row: Record<string, unknown>) {
  return {
    id: row.id,
    bookId: row.book_id,
    chapterId: row.chapter_id,
    chapterIndex: row.chapter_index,
    chapterTitle: row.chapter_title,
    excerpt: row.excerpt,
    createdAt: row.created_at,
  }
}

export function addBookmark(
  user: AuthUser,
  input: { bookId: string; chapterId: string; chapterIndex?: number; chapterTitle?: string; excerpt: string },
) {
  const chapter = get<{ id: string; chapter_index: number; title: string; book_id: string }>(
    'SELECT id, chapter_index, title, book_id FROM chapters WHERE id = ?',
    input.chapterId,
  )
  if (!chapter) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const exists = get<{ id: string }>(
    'SELECT id FROM bookmarks WHERE user_id = ? AND book_id = ? AND chapter_id = ?',
    user.id,
    chapter.book_id,
    input.chapterId,
  )
  if (exists) {
    run('DELETE FROM bookmarks WHERE id = ?', exists.id)
    return { deleted: true, id: exists.id }
  }
  const id = uid('bm')
  const excerpt = String(input.excerpt ?? '').slice(0, 300)
  run(
    'INSERT INTO bookmarks(id, user_id, book_id, chapter_id, chapter_index, chapter_title, excerpt, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    user.id,
    chapter.book_id,
    chapter.id,
    input.chapterIndex ?? chapter.chapter_index,
    input.chapterTitle ?? chapter.title,
    excerpt,
    nowIso(),
  )
  rewardDaily(user.id, 'read', '记录书签')
  return { id, bookId: chapter.book_id, chapterId: chapter.id, excerpt, createdAt: nowIso() }
}

export function removeBookmark(userId: string, id: string) {
  const res = run('DELETE FROM bookmarks WHERE id = ? AND user_id = ?', id, userId)
  if (!Number(res.changes)) throw new HttpError(404, '书签不存在', 'BOOKMARK_NOT_FOUND')
  return { deleted: true }
}

/* ───────────────────────── 笔记 ───────────────────────── */

const noteSelect = 'SELECT n.*, a.start_offset, a.end_offset FROM notes n LEFT JOIN note_anchors a ON a.note_id = n.id'

function noteDto(row: Record<string, unknown>) {
  return {
    id: row.id,
    bookId: row.book_id,
    chapterId: row.chapter_id,
    chapterIndex: row.chapter_index,
    chapterTitle: row.chapter_title,
    paraIndex: row.para_index,
    startOffset: row.start_offset ?? null,
    endOffset: row.end_offset ?? null,
    text: row.text,
    thought: row.thought,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listNotes(userId: string, bookId?: string, page?: PageInput) {
  const where = ['user_id = ?']
  const params: unknown[] = [userId]
  if (bookId) {
    where.push('book_id = ?')
    params.push(bookId)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM notes WHERE ${clause}`, ...params)
  const limit = page?.pageSize ?? 200
  const offset = page?.offset ?? 0
  return {
    items: all<Record<string, unknown>>(
      `${noteSelect} WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset,
    ).map(noteDto),
    total,
    page: page ?? { page: 1, pageSize: limit, offset },
  }
}

export function addNote(
  user: AuthUser,
  input: {
    bookId: string
    chapterId: string
    chapterIndex?: number
    chapterTitle?: string
    paraIndex: number
    startOffset?: number
    endOffset?: number
    text: string
    thought: string
  },
) {
  const chapter = get<{ id: string; chapter_index: number; title: string; book_id: string }>(
    'SELECT id, chapter_index, title, book_id FROM chapters WHERE id = ?',
    input.chapterId,
  )
  if (!chapter) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const thought = String(input.thought ?? '').trim()
  if (!thought && !input.text.trim()) throw new HttpError(400, '划线或笔记内容不能为空', 'EMPTY_NOTE')
  if (thought.length > 2000) throw new HttpError(400, '笔记最多 2000 字', 'NOTE_TOO_LONG')
  const hasAnchor = input.startOffset != null || input.endOffset != null
  if (hasAnchor) {
    const paragraph = get<{ content: string }>('SELECT content FROM paragraphs WHERE chapter_id = ? AND para_index = ?', chapter.id, input.paraIndex)
    if (!Number.isSafeInteger(input.startOffset) || !Number.isSafeInteger(input.endOffset) ||
      input.startOffset! < 0 || input.endOffset! <= input.startOffset! || !paragraph ||
      input.endOffset! > paragraph.content.length || paragraph.content.slice(input.startOffset, input.endOffset) !== input.text || input.text.length > 1000) {
      throw new HttpError(400, '划线位置已变化，请重新选择文字', 'INVALID_NOTE_ANCHOR')
    }
  }
  const id = uid('note')
  const now = nowIso()
  transaction(() => {
    run(
      `INSERT INTO notes(id, user_id, book_id, chapter_id, chapter_index, chapter_title, para_index, text, thought, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      user.id,
      chapter.book_id,
      chapter.id,
      input.chapterIndex ?? chapter.chapter_index,
      input.chapterTitle ?? chapter.title,
      Math.max(0, Math.round(input.paraIndex)),
      String(input.text ?? '').slice(0, 1000),
      thought,
      now,
      now,
    )
    if (hasAnchor) run('INSERT INTO note_anchors(note_id, start_offset, end_offset) VALUES(?, ?, ?)', id, input.startOffset!, input.endOffset!)
  })
  rewardDaily(user.id, 'note', '写划线笔记')
  return noteDto(get<Record<string, unknown>>(`${noteSelect} WHERE n.id = ?`, id)!)
}

export function updateNote(userId: string, id: string, thought: string) {
  const row = get<{ user_id: string }>('SELECT user_id FROM notes WHERE id = ?', id)
  if (!row) throw new HttpError(404, '笔记不存在', 'NOTE_NOT_FOUND')
  if (row.user_id !== userId) throw new HttpError(403, '只能编辑自己的笔记', 'FORBIDDEN')
  const value = String(thought ?? '').trim()
  if (!value) throw new HttpError(400, '笔记内容不能为空', 'EMPTY_NOTE')
  run('UPDATE notes SET thought = ?, updated_at = ? WHERE id = ?', value.slice(0, 2000), nowIso(), id)
  return noteDto(get<Record<string, unknown>>(`${noteSelect} WHERE n.id = ?`, id)!)
}

export function removeNote(userId: string, id: string) {
  const res = run('DELETE FROM notes WHERE id = ? AND user_id = ?', id, userId)
  if (!Number(res.changes)) throw new HttpError(404, '笔记不存在', 'NOTE_NOT_FOUND')
  return { deleted: true }
}

/* ───────────────────────── 阅读时长 ───────────────────────── */

export function logReading(user: AuthUser, minutes: number) {
  const value = Math.max(0, Math.min(600, Math.round(Number(minutes) || 0)))
  if (!value) throw new HttpError(400, '阅读时长需要大于 0', 'INVALID_MINUTES')
  const day = dayKey()
  run(
    `INSERT INTO reading_logs(user_id, day, minutes) VALUES(?, ?, ?)
     ON CONFLICT(user_id, day) DO UPDATE SET minutes = minutes + excluded.minutes`,
    user.id,
    day,
    value,
  )
  return { day, added: value, total: readingMinutes(user.id, day) }
}

export function readingMinutes(userId: string, day: string): number {
  return Number(get<{ minutes: number }>('SELECT minutes FROM reading_logs WHERE user_id = ? AND day = ?', userId, day)?.minutes ?? 0)
}

export function readingStats(userId: string, days = 30) {
  const requestedDays = Number.isFinite(days) ? Math.max(1, Math.min(400, Math.floor(days))) : 30
  const today = new Date()
  const first = new Date(today)
  first.setDate(first.getDate() - 399)
  const rows = all<{ day: string; minutes: number }>(
    'SELECT day, minutes FROM reading_logs WHERE user_id = ? AND day >= ? AND day <= ? ORDER BY day DESC',
    userId,
    dayKey(first),
    dayKey(today),
  )
  const byDay = new Map(rows.map((r) => [r.day, Number(r.minutes)]))
  const out: Array<{ date: string; minutes: number }> = []
  for (let i = requestedDays - 1; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const key = dayKey(d)
    out.push({ date: key, minutes: byDay.get(key) ?? 0 })
  }
  const total = out.reduce((n, x) => n + x.minutes, 0)
  const best = out.reduce((m, x) => Math.max(m, x.minutes), 0)
  return {
    days: out,
    total,
    average: Math.round((total / requestedDays) * 10) / 10,
    best,
    streak: readingStreak(byDay, today),
  }
}

function readingStreak(byDay: Map<string, number>, today: Date): number {
  let streak = 0
  for (let i = 0; i < 400; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const key = dayKey(d)
    const minutes = byDay.get(key) ?? 0
    if (minutes <= 0) {
      if (i === 0) continue
      break
    }
    streak += 1
  }
  return streak
}

/* ───────────────────────── 设置 ───────────────────────── */

export function getSettings(userId: string) {
  const row = get<{ reader_settings: string; ui_settings: string; updated_at: string }>(
    'SELECT reader_settings, ui_settings, updated_at FROM user_settings WHERE user_id = ?',
    userId,
  )
  return {
    reader: { ...DEFAULT_READER_SETTINGS, ...json<Record<string, unknown>>(row?.reader_settings, {}) },
    ui: json<Record<string, unknown>>(row?.ui_settings, {}),
    updatedAt: row?.updated_at ?? null,
  }
}

export function updateSettings(userId: string, patch: { reader?: Record<string, unknown>; ui?: Record<string, unknown> }) {
  if (!isProfileBanner(patch.ui?.profileBanner)) return mergeSettings(userId, patch)
  return transaction(() => {
    run('DELETE FROM profile_banners WHERE user_id = ?', userId)
    return mergeSettings(userId, patch)
  })
}

function mergeSettings(userId: string, patch: { reader?: Record<string, unknown>; ui?: Record<string, unknown> }) {
  const current = getSettings(userId)
  const reader = { ...current.reader, ...(patch.reader ?? {}) }
  const ui = { ...current.ui, ...(patch.ui ?? {}) }
  const now = nowIso()
  run(
    `INSERT INTO user_settings(user_id, reader_settings, ui_settings, updated_at) VALUES(?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET reader_settings = excluded.reader_settings,
       ui_settings = excluded.ui_settings, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(reader),
    JSON.stringify(ui),
    now,
  )
  return { reader, ui, updatedAt: now }
}

/* ───────────────────────── 数据导出 / 注销 ───────────────────────── */

export function exportData(user: AuthUser) {
  const safe = (table: string, key = 'user_id') =>
    all(`SELECT * FROM ${table} WHERE ${key} = ?`, user.id)
  return {
    exportedAt: nowIso(),
    user: get('SELECT id, name, handle, email, bio, role, exp, created_at FROM users WHERE id = ?', user.id),
    shelf: safe('shelf_items'),
    history: safe('history_items'),
    progress: safe('reading_progress'),
    bookmarks: safe('bookmarks'),
    notes: safe('notes'),
    readingLogs: safe('reading_logs'),
    comments: safe('comments', 'author_id'),
    posts: safe('posts', 'author_id'),
    reviews: safe('reviews', 'author_id'),
    booklists: safe('booklists', 'creator_id'),
    notifications: safe('notifications'),
    settings: getSettings(user.id),
    checkins: safe('checkins'),
    expLogs: safe('exp_logs'),
  }
}

export function requestDeletion(user: AuthUser, password: string) {
  const row = get<{ password_hash: string | null; password_salt: string | null }>(
    'SELECT password_hash, password_salt FROM users WHERE id = ?',
    user.id,
  )
  if (!row?.password_hash || !row.password_salt) throw new HttpError(400, '账号状态异常', 'NO_PASSWORD')
  if (!verifyPassword(String(password), row.password_hash, row.password_salt)) {
    throw new HttpError(401, '密码不正确', 'INVALID_PASSWORD')
  }
  transaction(() => {
    run("UPDATE users SET status = 'deleted', updated_at = ? WHERE id = ?", nowIso(), user.id)
    run('UPDATE sessions SET revoked_at = ? WHERE user_id = ?', nowIso(), user.id)
    run("UPDATE comments SET status = 'hidden' WHERE author_id = ? AND status = 'visible'", user.id)
    run("UPDATE posts SET status = 'hidden' WHERE author_id = ? AND status = 'visible'", user.id)
    run("UPDATE reviews SET status = 'hidden' WHERE author_id = ? AND status = 'visible'", user.id)
    run("UPDATE books SET visibility = 'private' WHERE author_id = ? AND visibility = 'public'", user.id)
  })
  pushNotification({
    userId: user.id,
    type: 'system',
    title: '账号已注销',
    content: '你的公开内容已隐藏。如需恢复，请联系据点管理员。',
  })
  return { deleted: true }
}

/* ───────────────────────── 我的概览 ───────────────────────── */

export function dashboard(user: AuthUser) {
  return {
    shelf: count('SELECT COUNT(*) AS n FROM shelf_items WHERE user_id = ?', user.id),
    bookmarks: count('SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ?', user.id),
    notes: count('SELECT COUNT(*) AS n FROM notes WHERE user_id = ?', user.id),
    comments: count("SELECT COUNT(*) AS n FROM comments WHERE author_id = ? AND status = 'visible'", user.id),
    posts: count("SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND status = 'visible'", user.id),
    reviews: count("SELECT COUNT(*) AS n FROM reviews WHERE author_id = ? AND status = 'visible'", user.id),
    unreadNotifications: count('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', user.id),
    todayReading: readingMinutes(user.id, dayKey()),
    recent: {
      history: listHistory(user.id, user, { page: 1, pageSize: 5, offset: 0 }).items,
      shelf: listShelf(user.id, user, { page: 1, pageSize: 5, offset: 0 }).items,
    },
  }
}
