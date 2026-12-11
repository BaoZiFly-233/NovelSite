import { all, count, get, json, run, transaction } from '../db/client.ts'
import { verifyPassword } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { dayKey, nowIso, pageMeta, uid, type PageInput } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { bookDto, type BookDto } from './catalog.service.ts'
import { completeGrowth, rewardDaily } from './level.service.ts'
import { notifyActor, pushNotification } from './notification.service.ts'

const DEFAULT_READER_SETTINGS = {
  fontId: 'kai',
  fontSize: 18,
  lineHeight: 1.9,
  paraSpacing: 0.9,
  pageWidth: 720,
  theme: 'white',
  showInlineHot: true,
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

export function toggleShelf(user: AuthUser, bookId: string) {
  const book = get<{ id: string; title: string; author_id: string }>('SELECT id, title, author_id FROM books WHERE id = ?', bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const exists = !!get('SELECT 1 FROM shelf_items WHERE user_id = ? AND book_id = ?', user.id, bookId)
  transaction(() => {
    if (exists) {
      run('DELETE FROM shelf_items WHERE user_id = ? AND book_id = ?', user.id, bookId)
      run('UPDATE books SET followers = MAX(0, followers - 1) WHERE id = ?', bookId)
    } else {
      run('INSERT INTO shelf_items(user_id, book_id, added_at, pinned) VALUES(?, ?, ?, 0)', user.id, bookId, nowIso())
      run('UPDATE books SET followers = followers + 1 WHERE id = ?', bookId)
    }
  })
  if (!exists) {
    completeGrowth(user.id, 'shelf')
    notifyActor(user, book.author_id, {
      type: 'like',
      title: `${user.name} 收藏了《${book.title}》`,
      content: '作品多了一位追更的读者。',
      link: `/book/${bookId}`,
      bookId,
    })
  }
  return { inShelf: !exists }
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

export function setProgress(user: AuthUser, bookId: string, chapterId: string | null, chapterIndex: number, percent: number) {
  const book = get('SELECT 1 FROM books WHERE id = ?', bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  run(
    `INSERT INTO reading_progress(user_id, book_id, chapter_id, chapter_index, percent, updated_at)
     VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, book_id) DO UPDATE SET
       chapter_id = excluded.chapter_id, chapter_index = excluded.chapter_index,
       percent = excluded.percent, updated_at = excluded.updated_at`,
    user.id,
    bookId,
    chapterId,
    Math.max(0, Math.round(chapterIndex)),
    Math.max(0, Math.min(100, Number(percent) || 0)),
    nowIso(),
  )
  return { bookId, chapterId, chapterIndex, percent }
}

export function getProgress(userId: string, bookId: string) {
  return (
    get<{ chapter_id: string | null; chapter_index: number; percent: number; updated_at: string }>(
      'SELECT chapter_id, chapter_index, percent, updated_at FROM reading_progress WHERE user_id = ? AND book_id = ?',
      userId,
      bookId,
    ) ?? null
  )
}

export function allProgress(userId: string) {
  return all<{ book_id: string; chapter_id: string | null; chapter_index: number; percent: number; updated_at: string }>(
    'SELECT * FROM reading_progress WHERE user_id = ? ORDER BY updated_at DESC',
    userId,
  ).map((p) => ({
    bookId: p.book_id,
    chapterId: p.chapter_id,
    chapterIndex: Number(p.chapter_index),
    percent: Number(p.percent),
    updatedAt: p.updated_at,
  }))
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

function noteDto(row: Record<string, unknown>) {
  return {
    id: row.id,
    bookId: row.book_id,
    chapterId: row.chapter_id,
    chapterIndex: row.chapter_index,
    chapterTitle: row.chapter_title,
    paraIndex: row.para_index,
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
      `SELECT * FROM notes WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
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
  if (!thought) throw new HttpError(400, '笔记内容不能为空', 'EMPTY_NOTE')
  if (thought.length > 2000) throw new HttpError(400, '笔记最多 2000 字', 'NOTE_TOO_LONG')
  const id = uid('note')
  const now = nowIso()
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
  rewardDaily(user.id, 'note', '写划线笔记')
  return noteDto(get<Record<string, unknown>>('SELECT * FROM notes WHERE id = ?', id)!)
}

export function updateNote(userId: string, id: string, thought: string) {
  const row = get<{ user_id: string }>('SELECT user_id FROM notes WHERE id = ?', id)
  if (!row) throw new HttpError(404, '笔记不存在', 'NOTE_NOT_FOUND')
  if (row.user_id !== userId) throw new HttpError(403, '只能编辑自己的笔记', 'FORBIDDEN')
  const value = String(thought ?? '').trim()
  if (!value) throw new HttpError(400, '笔记内容不能为空', 'EMPTY_NOTE')
  run('UPDATE notes SET thought = ?, updated_at = ? WHERE id = ?', value.slice(0, 2000), nowIso(), id)
  return noteDto(get<Record<string, unknown>>('SELECT * FROM notes WHERE id = ?', id)!)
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
  const rows = all<{ day: string; minutes: number }>(
    'SELECT day, minutes FROM reading_logs WHERE user_id = ? ORDER BY day DESC LIMIT ?',
    userId,
    Math.min(400, days),
  )
  const byDay = new Map(rows.map((r) => [r.day, Number(r.minutes)]))
  const out: Array<{ date: string; minutes: number }> = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = dayKey(d)
    out.push({ date: key, minutes: byDay.get(key) ?? 0 })
  }
  const total = out.reduce((n, x) => n + x.minutes, 0)
  const best = out.reduce((m, x) => Math.max(m, x.minutes), 0)
  return {
    days: out,
    total,
    average: Math.round((total / days) * 10) / 10,
    best,
    streak: readingStreak(userId),
  }
}

function readingStreak(userId: string): number {
  let streak = 0
  for (let i = 0; i < 400; i++) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = dayKey(d)
    const minutes = readingMinutes(userId, key)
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

export function paginateMeta(total: number, page: PageInput) {
  return pageMeta(page, total)
}
