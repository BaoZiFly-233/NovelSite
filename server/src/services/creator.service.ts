import { all, get, run, transaction } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, splitParagraphs, uid } from '../lib/utils.ts'
import type { AuthUser, BookRow, ChapterRow } from '../types.ts'
import { bookDto, bookDtos, chapterMetaDto, type BookDto } from './catalog.service.ts'
import { awardExp, completeGrowth } from './level.service.ts'
import { bookTitleError, synopsisError } from '../../../src/lib/content-rules.ts'

export const CATEGORIES = [
  '玄幻', '仙侠', '奇幻', '科幻', '悬疑', '言情', '历史', '都市', '轻小说', '文学', '游戏', '无限流',
] as const

export function createBook(
  user: AuthUser,
  input: {
    title: string
    category: string
    tags?: string[]
    synopsis: string
    hue?: number
    tagline?: string
    coverUrl?: string
    hero?: string
    place?: string
    item?: string
  },
): BookDto {
  const title = String(input.title ?? '').trim()
  const titleMessage = bookTitleError(title)
  if (titleMessage) throw new HttpError(400, titleMessage, 'INVALID_TITLE')
  if (!CATEGORIES.includes(input.category as (typeof CATEGORIES)[number])) {
    throw new HttpError(400, '分类不正确', 'INVALID_CATEGORY')
  }
  const synopsis = String(input.synopsis ?? '').trim()
  const synopsisMessage = synopsisError(synopsis)
  if (synopsisMessage) throw new HttpError(400, synopsisMessage, 'SYNOPSIS_TOO_SHORT')
  const now = nowIso()
  const id = uid('b')
  const hue = Number.isFinite(input.hue) ? Math.max(0, Math.min(360, Number(input.hue))) : Math.floor(Math.random() * 360)
  run(
    `INSERT INTO books(id, title, author, author_id, category, status, word_count, chapters_count, views,
      rating, rating_count, votes, likes, followers, synopsis, hue, updated_at, created_at, featured, hot,
      trend, tagline, cover_url, hero, place, item, visibility)
     VALUES(?, ?, ?, ?, ?, 'serial', 0, 0, 0, 0, 0, 0, 0, 0, ?, ?, ?, ?, 'new', 60, 99, ?, ?, ?, ?, ?, 'public')`,
    id,
    title,
    user.name,
    user.id,
    input.category,
    synopsis.slice(0, 2000),
    hue,
    now,
    now,
    input.tagline ? String(input.tagline).slice(0, 100) : null,
    input.coverUrl ?? null,
    input.hero ?? null,
    input.place ?? null,
    input.item ?? null,
  )
  for (const tag of [...new Set([...(input.tags ?? []), input.category])].slice(0, 8)) {
    run('INSERT OR IGNORE INTO book_tags(book_id, tag) VALUES(?, ?)', id, String(tag).slice(0, 20))
  }
  completeGrowth(user.id, 'author')
  const row = get<BookRow>('SELECT * FROM books WHERE id = ?', id)!
  return bookDto(row, user)
}

export function updateBook(
  user: AuthUser,
  id: string,
  patch: Record<string, unknown>,
): BookDto {
  const row = get<BookRow>('SELECT * FROM books WHERE id = ?', id)
  if (!row) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限编辑该作品', 'FORBIDDEN')
  }
  const fields: string[] = []
  const params: unknown[] = []
  const set = (column: string, value: unknown) => {
    fields.push(`${column} = ?`)
    params.push(value)
  }
  if (patch.title !== undefined) {
    const title = String(patch.title).trim()
    if (title.length < 2 || title.length > 40) throw new HttpError(400, '书名需要 2-40 个字符', 'INVALID_TITLE')
    set('title', title)
  }
  if (patch.category !== undefined) {
    if (!CATEGORIES.includes(String(patch.category) as (typeof CATEGORIES)[number])) {
      throw new HttpError(400, '分类不正确', 'INVALID_CATEGORY')
    }
    set('category', String(patch.category))
  }
  if (patch.status !== undefined) {
    if (!['serial', 'done'].includes(String(patch.status))) throw new HttpError(400, '状态不正确', 'INVALID_STATUS')
    set('status', String(patch.status))
  }
  if (patch.synopsis !== undefined) set('synopsis', String(patch.synopsis).slice(0, 2000))
  if (patch.tagline !== undefined) set('tagline', patch.tagline ? String(patch.tagline).slice(0, 100) : null)
  if (patch.hue !== undefined) set('hue', Math.max(0, Math.min(360, Number(patch.hue) || 0)))
  if (patch.coverUrl !== undefined) set('cover_url', patch.coverUrl ? String(patch.coverUrl) : null)
  if (patch.hero !== undefined) set('hero', patch.hero ?? null)
  if (patch.place !== undefined) set('place', patch.place ?? null)
  if (patch.item !== undefined) set('item', patch.item ?? null)
  if (patch.visibility !== undefined) {
    if (!['public', 'private', 'deleted'].includes(String(patch.visibility))) {
      throw new HttpError(400, '可见性不正确', 'INVALID_VISIBILITY')
    }
    set('visibility', String(patch.visibility))
  }
  if (fields.length) {
    set('updated_at', nowIso())
    run(`UPDATE books SET ${fields.join(', ')} WHERE id = ?`, ...params, id)
  }
  if (patch.tags !== undefined) {
    run('DELETE FROM book_tags WHERE book_id = ?', id)
    for (const tag of [...new Set(Array.isArray(patch.tags) ? patch.tags : [])].slice(0, 8)) {
      run('INSERT OR IGNORE INTO book_tags(book_id, tag) VALUES(?, ?)', id, String(tag).slice(0, 20))
    }
  }
  return bookDto(get<BookRow>('SELECT * FROM books WHERE id = ?', id)!, user)
}

export function deleteBook(user: AuthUser, id: string) {
  const row = get<BookRow>('SELECT * FROM books WHERE id = ?', id)
  if (!row) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该作品', 'FORBIDDEN')
  }
  run("UPDATE books SET visibility = 'deleted', updated_at = ? WHERE id = ?", nowIso(), id)
  return { deleted: true }
}

export function myBooks(user: AuthUser) {
  return bookDtos(all<BookRow>("SELECT * FROM books WHERE author_id = ? AND visibility != 'deleted' ORDER BY updated_at DESC", user.id), user)
}

export function creatorStats(user: AuthUser) {
  const books = all<{ id: string; title: string; chapters_count: number; views: number; votes: number; likes: number; followers: number }>(
    'SELECT id, title, chapters_count, views, votes, likes, followers FROM books WHERE author_id = ? AND visibility != ?',
    user.id,
    'deleted',
  )
  const bookIds = books.map((b) => b.id)
  const placeholders = bookIds.map(() => '?').join(',') || "''"
  return {
    books: books.length,
    chapters: books.reduce((n, b) => n + Number(b.chapters_count), 0),
    views: books.reduce((n, b) => n + Number(b.views), 0),
    votes: books.reduce((n, b) => n + Number(b.votes), 0),
    likes: books.reduce((n, b) => n + Number(b.likes), 0),
    followers: books.reduce((n, b) => n + Number(b.followers), 0),
    comments: bookIds.length
      ? Number(get<{ n: number }>(`SELECT COUNT(*) AS n FROM comments WHERE book_id IN (${placeholders}) AND status = 'visible'`, ...bookIds)?.n ?? 0)
      : 0,
    reviews: bookIds.length
      ? Number(get<{ n: number }>(`SELECT COUNT(*) AS n FROM reviews WHERE book_id IN (${placeholders}) AND status = 'visible'`, ...bookIds)?.n ?? 0)
      : 0,
    perBook: books.map((b) => ({
      id: b.id,
      title: b.title,
      chapters: Number(b.chapters_count),
      views: Number(b.views),
      votes: Number(b.votes),
      likes: Number(b.likes),
      followers: Number(b.followers),
    })),
    recentChapters: bookIds.length
      ? all<ChapterRow>(
          `SELECT * FROM chapters WHERE book_id IN (${placeholders}) AND status = 'published'
           ORDER BY published_at DESC LIMIT 20`,
          ...bookIds,
        ).map(chapterMetaDto)
      : [],
  }
}

export function updateChapter(
  user: AuthUser,
  chapterId: string,
  patch: { title?: string; content?: string },
) {
  const row = get<ChapterRow>('SELECT * FROM chapters WHERE id = ?', chapterId)
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const book = get<BookRow>('SELECT * FROM books WHERE id = ?', row.book_id)
  if (!book || (book.author_id !== user.id && user.role !== 'admin')) {
    throw new HttpError(403, '没有权限编辑该章节', 'FORBIDDEN')
  }
  const now = nowIso()
  transaction(() => {
    if (patch.title !== undefined) {
      run('UPDATE chapters SET title = ?, updated_at = ? WHERE id = ?', String(patch.title).slice(0, 80), now, chapterId)
    }
    if (patch.content !== undefined) {
      const paragraphs = splitParagraphs(String(patch.content))
      if (!paragraphs.length) throw new HttpError(400, '章节正文不能为空', 'EMPTY_CHAPTER')
      const wordCount = paragraphs.join('').replace(/\s+/g, '').length
      run('DELETE FROM paragraphs WHERE chapter_id = ?', chapterId)
      paragraphs.forEach((content, i) => {
        run('INSERT INTO paragraphs(chapter_id, para_index, content) VALUES(?, ?, ?)', chapterId, i, content)
      })
      run('UPDATE chapters SET word_count = ?, updated_at = ? WHERE id = ?', wordCount, now, chapterId)
      const total = Number(
        get<{ n: number }>('SELECT COALESCE(SUM(word_count), 0) AS n FROM chapters WHERE book_id = ? AND status = ?', row.book_id, 'published')?.n ?? 0,
      )
      run('UPDATE books SET word_count = ROUND(? / 10000.0, 2), updated_at = ? WHERE id = ?', total, now, row.book_id)
    }
  })
  awardExp(user.id, '编辑章节', 2)
  return chapterMetaDto(get<ChapterRow>('SELECT * FROM chapters WHERE id = ?', chapterId)!)
}

export function deleteChapter(user: AuthUser, chapterId: string) {
  const row = get<ChapterRow>('SELECT * FROM chapters WHERE id = ?', chapterId)
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const book = get<BookRow>('SELECT * FROM books WHERE id = ?', row.book_id)
  if (!book || (book.author_id !== user.id && user.role !== 'admin')) {
    throw new HttpError(403, '没有权限删除该章节', 'FORBIDDEN')
  }
  transaction(() => {
    run("UPDATE chapters SET status = 'deleted', updated_at = ? WHERE id = ?", nowIso(), chapterId)
    const total = Number(
      get<{ n: number }>('SELECT COALESCE(SUM(word_count), 0) AS n FROM chapters WHERE book_id = ? AND status = ?', row.book_id, 'published')?.n ?? 0,
    )
    run(
      'UPDATE books SET chapters_count = (SELECT COUNT(*) FROM chapters WHERE book_id = ? AND status = ?), word_count = ROUND(? / 10000.0, 2), updated_at = ? WHERE id = ?',
      row.book_id,
      'published',
      total,
      nowIso(),
      row.book_id,
    )
  })
  return { deleted: true }
}

export function listDrafts(user: AuthUser) {
  return all<{
    id: string
    book_id: string
    title: string
    content: string
    created_at: string
    updated_at: string
  }>('SELECT * FROM drafts WHERE user_id = ? ORDER BY updated_at DESC', user.id).map((d) => ({
    id: d.id,
    bookId: d.book_id,
    title: d.title,
    content: d.content,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  }))
}

export function getDraft(user: AuthUser, bookId: string) {
  const row = get<{ id: string; title: string; content: string; updated_at: string }>(
    'SELECT id, title, content, updated_at FROM drafts WHERE user_id = ? AND book_id = ?',
    user.id,
    bookId,
  )
  return row ? { id: row.id, bookId, title: row.title, content: row.content, updatedAt: row.updated_at } : null
}

export function saveDraft(user: AuthUser, bookId: string, title: string, content: string) {
  const book = get<BookRow>('SELECT * FROM books WHERE id = ?', bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  if (book.author_id !== user.id) throw new HttpError(403, '只能为自己的作品保存草稿', 'FORBIDDEN')
  const now = nowIso()
  run(
    `INSERT INTO drafts(id, user_id, book_id, title, content, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, book_id) DO UPDATE SET title = excluded.title, content = excluded.content, updated_at = excluded.updated_at`,
    uid('draft'),
    user.id,
    bookId,
    String(title ?? '').slice(0, 80),
    String(content ?? ''),
    now,
    now,
  )
  return getDraft(user, bookId)
}

export function deleteDraft(user: AuthUser, bookId: string) {
  const res = run('DELETE FROM drafts WHERE user_id = ? AND book_id = ?', user.id, bookId)
  return { deleted: Number(res.changes) > 0 }
}

export function authorDrafts(user: AuthUser) {
  return { items: listDrafts(user) }
}
