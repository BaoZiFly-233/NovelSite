import { afterCommit, all, get, run, transaction } from '../db/client.ts'
import { checkPublication, recordPublication, requireDirectPublication } from './publication.service.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, splitParagraphs, uid } from '../lib/utils.ts'
import type { AuthUser, BookRow, ChapterRow } from '../types.ts'
import { bookDto, bookDtos, chapterMetaDto, type BookDto } from './catalog.service.ts'
import { awardExp, completeGrowth } from './level.service.ts'
import { bookTitleError, synopsisError } from '../../../shared/contracts/content-rules.ts'
import { relocateParagraphComments } from './comment-anchors.service.ts'
import { arrangeIllustrations, chapterArt, writeChapterArt } from './illustration.service.ts'
import { equalArt } from '../../../shared/contracts/illustrations.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'

import { acceptsCategory } from './curation.service.ts'

function safeCoverUrl(value: unknown): string | null {
  if (value == null || value === '') return null
  const url = String(value).trim()
  if (!url) return null
  if (url.length > 500 || url.includes('..') || /^\/uploads\/private(?:\/|$)/i.test(url) || !/^\/(?:uploads|hero)\/[A-Za-z0-9_./%-]+$/.test(url)) {
    throw new HttpError(400, '封面地址必须是站内 /uploads/ 或 /hero/ 路径', 'INVALID_COVER_URL')
  }
  return url
}

function optionalText(value: unknown, limit = 80): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string') throw new HttpError(400, '字段格式不正确', 'INVALID_FIELD')
  const trimmed = value.trim().slice(0, limit)
  return trimmed || null
}

export function createBook(
  user: AuthUser,
  input: {
    title: string
    category: string
    format?: string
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
  const format = input.format ?? 'novel'
  if (!['novel', 'illustrated', 'comic'].includes(format)) throw new HttpError(400, '作品形式不正确', 'INVALID_FORMAT')
  const titleMessage = bookTitleError(title)
  if (titleMessage) throw new HttpError(400, titleMessage, 'INVALID_TITLE')
  if (!acceptsCategory(input.category)) {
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
      trend, tagline, cover_url, hero, place, item, visibility, format)
     VALUES(?, ?, ?, ?, ?, 'serial', 0, 0, 0, 0, 0, 0, 0, 0, ?, ?, ?, ?, 'new', 60, 99, ?, ?, ?, ?, ?, 'public', ?)`,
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
    safeCoverUrl(input.coverUrl),
    optionalText(input.hero, 60),
    optionalText(input.place, 60),
    optionalText(input.item, 60),
    format,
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
    if (!acceptsCategory(patch.category)) {
      throw new HttpError(400, '分类不正确', 'INVALID_CATEGORY')
    }
    set('category', String(patch.category))
  }
  if (patch.status !== undefined) {
    requireDirectPublication()
    if (!['serial', 'done'].includes(String(patch.status))) throw new HttpError(400, '状态不正确', 'INVALID_STATUS')
    set('status', String(patch.status))
  }
  if (patch.synopsis !== undefined) set('synopsis', String(patch.synopsis).slice(0, 2000))
  if (patch.tagline !== undefined) set('tagline', patch.tagline ? String(patch.tagline).slice(0, 100) : null)
  if (patch.hue !== undefined) set('hue', Math.max(0, Math.min(360, Number(patch.hue) || 0)))
  if (patch.coverUrl !== undefined) set('cover_url', safeCoverUrl(patch.coverUrl))
  if (patch.hero !== undefined) set('hero', optionalText(patch.hero, 60))
  if (patch.place !== undefined) set('place', optionalText(patch.place, 60))
  if (patch.item !== undefined) set('item', optionalText(patch.item, 60))
  if (patch.visibility !== undefined) {
    requireDirectPublication()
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
    const tags = [...new Set(Array.isArray(patch.tags) ? patch.tags : [])].slice(0, 8).map(tag => String(tag).slice(0, 20))
    if (tags.length) {
      run(`INSERT OR IGNORE INTO book_tags(book_id, tag)
        SELECT ?, value FROM json_each(?)`, id, JSON.stringify(tags))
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
  requireDirectPublication()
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
  patch: { title?: string; content?: string; baseVersion?: unknown; illustrations?: unknown },
  revisionId?: string,
) {
  let changed = false
  transaction(() => {
    const row = editableChapterRow(user, chapterId)
    checkPublication(row.book_id, revisionId)
    if (row.page_count && (patch.content !== undefined || patch.illustrations !== undefined)) throw new HttpError(400, '漫画页不能用文字覆盖', 'COMIC_PAGE_REQUIRED')
    if (patch.baseVersion !== undefined && patch.baseVersion !== row.updated_at) throw new HttpError(409, '章节已被修改，请刷新后核对', 'CHAPTER_CONFLICT')
    const current = chapterManuscript(row)
    const nextTitle = patch.title === undefined ? row.title : String(patch.title).trim()
    if (!nextTitle || nextTitle.length > 80) throw new HttpError(400, '章节标题需要 1-80 字', 'INVALID_TITLE')
    const content = patch.content === undefined ? current.content : String(patch.content)
    const illustrations = arrangeIllustrations(user.id, content, patch.illustrations, current)
    const artChanged = !equalArt(illustrations, current.illustrations)
    if (nextTitle === current.title && content === current.content && !artChanged) {
      if (revisionId) recordPublication(chapterId, revisionId)
      return
    }
    if (!get('SELECT 1 FROM chapter_publications WHERE chapter_id=?', chapterId)) recordPublication(chapterId)
    changed = true
    const now = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1 || 0)).toISOString()
    run('INSERT INTO chapter_versions(id, chapter_id, title, content, illustrations, updated_at) VALUES(?, ?, ?, ?, ?, ?)', uid('revision'), chapterId, current.title, current.content, JSON.stringify(current.illustrations ?? []), row.updated_at)
    run(`DELETE FROM chapter_versions WHERE id IN (SELECT id FROM chapter_versions WHERE chapter_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT -1 OFFSET 20)`, chapterId)
    run('UPDATE chapters SET title = ?, updated_at = ? WHERE id = ?', nextTitle, now, chapterId)
    if (artChanged) writeChapterArt(chapterId, illustrations)
    if (content !== current.content) {
      const paragraphs = splitParagraphs(content)
      if (!paragraphs.length) throw new HttpError(400, '章节正文不能为空', 'EMPTY_CHAPTER')
      const wordCount = paragraphs.join('').replace(/\s+/g, '').length
      relocateParagraphComments(chapterId, current.content.split('\n'), paragraphs)
      run('DELETE FROM paragraphs WHERE chapter_id = ?', chapterId)
      if (paragraphs.length) {
        run(`INSERT INTO paragraphs(chapter_id, para_index, content)
          SELECT ?, json_extract(value, '$.index'), json_extract(value, '$.content') FROM json_each(?)`,
          chapterId, JSON.stringify(paragraphs.map((content, paraIndex) => ({ index: paraIndex, content }))))
      }
      run('UPDATE chapters SET word_count = ?, updated_at = ? WHERE id = ?', wordCount, now, chapterId)
      const total = Number(
        get<{ n: number }>('SELECT COALESCE(SUM(word_count), 0) AS n FROM chapters WHERE book_id = ? AND status = ?', row.book_id, 'published')?.n ?? 0,
      )
      run('UPDATE books SET word_count = ROUND(? / 10000.0, 2), updated_at = ? WHERE id = ?', total, now, row.book_id)
    } else run('UPDATE books SET updated_at=? WHERE id=?', now, row.book_id)
    recordPublication(chapterId, revisionId)
  })
  if (!changed) return chapterMetaDto(get<ChapterRow>('SELECT * FROM chapters WHERE id = ?', chapterId)!)
  afterCommit(() => awardExp(user.id, '编辑章节', 2))
  return chapterMetaDto(get<ChapterRow>('SELECT * FROM chapters WHERE id = ?', chapterId)!)
}

function editableChapterRow(user: AuthUser, chapterId: string) {
  if (!['author', 'admin'].includes(user.role) || user.status !== 'active') throw new HttpError(403, '请先通过作者身份审核', 'AUTHOR_REQUIRED')
  const row = get<ChapterRow>("SELECT * FROM chapters WHERE id = ? AND status = 'published'", chapterId)
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility != 'deleted'", row.book_id)
  if (!book || (book.author_id !== user.id && user.role !== 'admin')) throw new HttpError(403, '没有权限编辑该章节', 'FORBIDDEN')
  return row
}

function chapterManuscript(row: ChapterRow) {
  const content = all<{ content: string }>('SELECT content FROM paragraphs WHERE chapter_id = ? ORDER BY para_index', row.id).map(paragraph => paragraph.content).join('\n')
  const illustrations = row.page_count ? [] : chapterArt(row.id)
  return { id: row.id, title: row.title, content, updatedAt: row.updated_at, ...(illustrations.length && { illustrations }) }
}

export function editableChapter(user: AuthUser, chapterId: string) {
  return chapterManuscript(editableChapterRow(user, chapterId))
}

export function chapterVersions(user: AuthUser, chapterId: string) {
  editableChapterRow(user, chapterId)
  return all<{ id: string; title: string; updatedAt: string; size: number }>('SELECT id, title, updated_at AS updatedAt, length(content) AS size FROM chapter_versions WHERE chapter_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 20', chapterId)
}

export function chapterVersion(user: AuthUser, chapterId: string, versionId: string) {
  editableChapterRow(user, chapterId)
  const version = get<{ title: string; content: string; illustrations: string; updatedAt: string }>('SELECT title, content, illustrations, updated_at AS updatedAt FROM chapter_versions WHERE chapter_id = ? AND id = ?', chapterId, versionId)
  if (!version) throw new HttpError(404, '修订版本不存在', 'VERSION_NOT_FOUND')
  return withIllustrations(version)
}

export function restoreChapterVersion(user: AuthUser, chapterId: string, versionId: string, baseVersion: unknown) {
  if (typeof baseVersion !== 'string') throw new HttpError(409, '请刷新章节后重试恢复', 'CHAPTER_CONFLICT')
  const snapshot = chapterVersion(user, chapterId, versionId)
  updateChapter(user, chapterId, { title: snapshot.title, content: snapshot.content, illustrations: snapshot.illustrations ?? [], baseVersion })
  return editableChapter(user, chapterId)
}

export { trashChapter as deleteChapter } from './outline.service.ts'

function withIllustrations<Item extends { illustrations: string }>(row: Item) {
  const { illustrations, ...rest } = row
  const pictures: Illustration[] = JSON.parse(illustrations)
  return { ...rest, ...(pictures.length && { illustrations: pictures }) }
}

export function listDrafts(user: AuthUser) {
  return all<{
    id: string
    book_id: string
    title: string
    content: string
    created_at: string
    updated_at: string
    illustrations: string
  }>('SELECT * FROM drafts WHERE user_id = ? ORDER BY updated_at DESC', user.id).map((d) => withIllustrations({
    id: d.id,
    bookId: d.book_id,
    title: d.title,
    content: d.content,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
    illustrations: d.illustrations,
  }))
}

export function getDraft(user: AuthUser, bookId: string) {
  const row = get<{ id: string; title: string; content: string; illustrations: string; updatedAt: string }>(
    'SELECT id, title, content, illustrations, updated_at AS updatedAt FROM drafts WHERE user_id = ? AND book_id = ?',
    user.id,
    bookId,
  )
  return row ? withIllustrations({ ...row, bookId }) : null
}

export function draftVersions(user: AuthUser, bookId: string) {
  return all<{ id: string; title: string; updatedAt: string; size: number }>(
    `SELECT id, title, updated_at AS updatedAt, length(content) AS size FROM draft_versions
     WHERE user_id = ? AND book_id = ? ORDER BY updated_at DESC LIMIT 20`, user.id, bookId)
}

export function draftVersion(user: AuthUser, bookId: string, version: string) {
  const snapshot = get<{ title: string; content: string; illustrations: string }>(
    'SELECT title, content, illustrations FROM draft_versions WHERE user_id = ? AND book_id = ? AND id = ?', user.id, bookId, version)
  if (!snapshot) throw new HttpError(404, '未找到该版本', 'VERSION_NOT_FOUND')
  return withIllustrations(snapshot)
}

export function saveDraft(user: AuthUser, bookId: string, title: string, content: string, baseVersion: unknown, artwork?: unknown) {
  if (title.length > 80) throw new HttpError(400, '标题过长', 'INVALID_TITLE')
  return transaction(() => {
    const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility != 'deleted'", bookId)
    if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
    if (book.author_id !== user.id) throw new HttpError(403, '只能为自己的作品保存草稿', 'FORBIDDEN')
    const current = getDraft(user, bookId)
    const illustrations = arrangeIllustrations(user.id, content, artwork, current ?? undefined)
    if (current && current.title === title && current.content === content && equalArt(current.illustrations, illustrations)) return current
    if ((current?.updatedAt ?? null) !== (baseVersion ?? null)) {
      throw new HttpError(409, '云端草稿已变化，请核对后再保存', 'DRAFT_CONFLICT')
    }
    if (current) {
      run('INSERT INTO draft_versions(id, user_id, book_id, title, content, illustrations, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)',
        uid('version'), user.id, bookId, current.title, current.content, JSON.stringify(current.illustrations ?? []), current.updatedAt)
      run(`DELETE FROM draft_versions WHERE id IN (SELECT id FROM draft_versions
        WHERE user_id = ? AND book_id = ? ORDER BY updated_at DESC LIMIT -1 OFFSET 20)`, user.id, bookId)
    }
    const now = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)).toISOString()
    return writeDraft(user, bookId, title, content, now, illustrations)
  })
}

function writeDraft(user: AuthUser, bookId: string, title: string, content: string, now: string, illustrations: Illustration[]) {
  run(
    `INSERT INTO drafts(id, user_id, book_id, title, content, illustrations, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, book_id) DO UPDATE SET title = excluded.title, content = excluded.content, illustrations = excluded.illustrations, updated_at = excluded.updated_at`,
    uid('draft'),
    user.id,
    bookId,
    String(title ?? '').slice(0, 80),
    String(content ?? ''),
    JSON.stringify(illustrations),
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
