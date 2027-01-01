import type { Bookmark, BookmarkPosition } from '../../../shared/contracts/reader.ts'
import { all, count, get, json, run, transaction } from '../db/client.ts'
import { isProfileBanner } from '../../../shared/contracts/profile.ts'
import { bookmarkSearchLimit, groupNameLimit, historySearchLimit, noteSearchLimit, noteThoughtLimit, readingStates, type PersonalDiscovery, type ReadingSuggestion, type ShelfItem } from '../../../shared/contracts/library.ts'
import { verifyPassword } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { dayKey, nowIso, uid, type PageInput } from '../lib/utils.ts'
import type { AuthUser, BookRow } from '../types.ts'
import { bookDtos } from './catalog.service.ts'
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

const shelfColumns = `s.book_id AS bookId, s.added_at AS addedAt, s.pinned,
  COALESCE(pref.group_name, '') AS groupName, COALESCE(pref.notify, 1) AS notify,
  COALESCE(pref.reading_state, CASE WHEN prog.chapter_id IS NULL THEN 'planned' ELSE 'reading' END) AS readingState`
const shelfFrom = `FROM shelf_items s JOIN books b ON b.id=s.book_id
  LEFT JOIN shelf_preferences pref ON pref.book_id=s.book_id AND pref.user_id=s.user_id
  LEFT JOIN reading_progress prog ON prog.book_id=s.book_id AND prog.user_id=s.user_id`
const shelfOrder = 'ORDER BY s.pinned DESC,s.added_at DESC,s.book_id'

function shelfData(userId: string, details = false, bookId?: string, page?: PageInput) {
  const rows = all<ShelfItem>(`SELECT ${shelfColumns} ${shelfFrom}
    WHERE s.user_id=? AND b.visibility='public' ${bookId ? 'AND s.book_id=?' : ''} ${shelfOrder}
    ${page ? 'LIMIT ? OFFSET ?' : ''}`, userId, ...(bookId ? [bookId] : []), ...(page ? [page.pageSize,page.offset] : []))
  const changes = new Map<string, {unread:number; revised:number; revisedChapterId:string|null}>()
  if (details && rows.length) {
    const progress = all<{bookId:string; chapters:number; opened:number; revised:number; revisedChapterId:string|null}>(`
      SELECT b.id AS bookId,b.chapters_count AS chapters,COUNT(seen.chapter_id) AS opened,
        COUNT(*) FILTER (WHERE seen.seen_version != COALESCE(pub.revision_id,c.updated_at)) AS revised,
        MAX(CASE WHEN seen.seen_version != COALESCE(pub.revision_id,c.updated_at) THEN c.id END) AS revisedChapterId
      FROM chapter_reads seen JOIN chapters c ON c.id=seen.chapter_id
      JOIN books b ON b.id=c.book_id LEFT JOIN chapter_publications pub ON pub.chapter_id=c.id
      WHERE seen.user_id=? AND c.status='published' AND b.id IN (SELECT value FROM json_each(?)) GROUP BY b.id`,
      userId, JSON.stringify(rows.map(item => item.bookId)))
    for (const entry of progress) changes.set(entry.bookId, { unread: Math.max(0,entry.chapters-entry.opened), revised: entry.revised, revisedChapterId: entry.revisedChapterId })
  }
  return rows.map(row => ({ ...row, pinned: !!row.pinned, notify: !!row.notify, ...changes.get(row.bookId) }))
}

export function listShelf(userId: string, viewer: AuthUser | null, page: PageInput) {
  const from = "FROM shelf_items s JOIN books b ON s.book_id=b.id WHERE s.user_id=? AND b.visibility='public'"
  const total = count(`SELECT COUNT(*) AS n ${from}`, userId)
  const rows = all<BookRow>(`SELECT b.* ${from} ${shelfOrder} LIMIT ? OFFSET ?`, userId, page.pageSize, page.offset)
  const shelf = shelfData(userId, true, undefined, page)
  const items = bookDtos(rows, viewer).map((book, index) => ({ ...book, ...shelf[index] }))
  return { items, total, page }
}

export function setShelf(user: AuthUser, bookId: string, inShelf: boolean) {
  const book = get<{ id: string; title: string; author_id: string }>("SELECT id, title, author_id FROM books WHERE id=? AND (visibility='public' OR ?=0)", bookId, Number(inShelf))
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
  return { inShelf, item: inShelf ? shelfData(user.id,true,bookId)[0] : undefined, followers: get<{ followers: number }>('SELECT followers FROM books WHERE id = ?', bookId)!.followers }
}

export function updateShelf(user: AuthUser, bookId: string, input: Record<string, unknown>) {
  const { groupName, readingState, notify } = input
  if (Object.keys(input).length === 0 || Object.keys(input).some(key => !['groupName','readingState','notify'].includes(key)) ||
      (groupName !== undefined && (typeof groupName !== 'string' || groupName.trim().length > groupNameLimit || /[\r\n\t]/.test(groupName))) ||
      (readingState !== undefined && (typeof readingState !== 'string' || !Object.hasOwn(readingStates,readingState))) ||
      (notify !== undefined && typeof notify !== 'boolean')) throw new HttpError(400, '请检查书架分组、阅读状态和提醒设置', 'INVALID_SHELF_PREFS')
  return transaction(() => {
    if (!get(`SELECT 1 FROM shelf_items s JOIN books b ON s.book_id=b.id WHERE s.user_id=? AND s.book_id=? AND b.visibility='public'`, user.id,bookId)) {
      throw new HttpError(404, '书架中没有这本书', 'SHELF_ITEM_NOT_FOUND')
    }
    run('INSERT OR IGNORE INTO shelf_preferences(user_id,book_id) VALUES(?,?)', user.id,bookId)
    run(`UPDATE shelf_preferences SET group_name=COALESCE(?,group_name),reading_state=COALESCE(?,reading_state),notify=COALESCE(?,notify)
      WHERE user_id=? AND book_id=?`, typeof groupName === 'string' ? groupName.trim() : null, readingState ?? null,
      notify === undefined ? null : Number(notify), user.id,bookId)
    return shelfData(user.id,false,bookId)[0]
  })
}

export function pinShelf(user: AuthUser, bookId: string, pinned: boolean) {
  return transaction(() => {
    const res = run('UPDATE shelf_items SET pinned = ? WHERE user_id = ? AND book_id = ?', pinned ? 1 : 0, user.id, bookId)
    if (!Number(res.changes)) throw new HttpError(404, '书架中没有这本书', 'SHELF_ITEM_NOT_FOUND')
    if (pinned && count('SELECT COUNT(*) AS n FROM shelf_items WHERE user_id = ? AND pinned = 1', user.id) > 8) {
      throw new HttpError(409, '最多置顶 8 本书', 'PIN_LIMIT')
    }
    return { pinned }
  })
}

const historyFrom = `FROM history_items h JOIN books b ON h.book_id=b.id
  LEFT JOIN chapters c ON c.id=h.chapter_id AND c.book_id=b.id AND c.status='published'
  WHERE h.user_id=? AND b.visibility='public'`

export function listHistory(userId: string, viewer: AuthUser | null, page: PageInput, q = '') {
  const keyword = q.trim()
  if (keyword.length > historySearchLimit) throw new HttpError(400, `搜索词最多 ${historySearchLimit} 字`, 'INVALID_HISTORY_QUERY')
  const params = [userId]
  let from = historyFrom
  if (keyword) {
    // 仅匹配当前可见的章节名，不能用历史快照搜到已撤回的章节。
    const fields = ['b.title', 'b.author', 'c.title']
    from += ' AND (' + fields.map(field => `instr(lower(${field}), lower(?)) > 0`).join(' OR ') + ')'
    params.push(...fields.map(() => keyword))
  }
  const total = count(`SELECT COUNT(*) AS n ${from}`, ...params)
  const rows = all<BookRow & { chapter_id: string | null; chapter_index: number; chapter_title: string; read_at: string }>(
    `SELECT b.*,c.id AS chapter_id,h.chapter_index,COALESCE(c.title,'该章节暂不可读') AS chapter_title,h.read_at ${from} ORDER BY h.read_at DESC,h.book_id LIMIT ? OFFSET ?`,
    ...params, page.pageSize, page.offset)
  const items = bookDtos(rows, viewer).map((book, index) => {
    const row = rows[index]
    return { book, chapterId: row.chapter_id, chapterIndex: row.chapter_index, chapterTitle: row.chapter_title, at: row.read_at }
  })
  return { items, total, page }
}

export function clearHistory(userId: string) {
  return transaction(() => {
    run('DELETE FROM chapter_reads WHERE user_id=?', userId)
    return { deleted: Number(run('DELETE FROM history_items WHERE user_id = ?', userId).changes) }
  })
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
  FROM reading_progress p LEFT JOIN reading_anchors a USING(user_id, book_id, chapter_id)
  JOIN chapters c ON c.id=p.chapter_id AND c.book_id=p.book_id AND c.status='published'
  JOIN books b ON b.id=p.book_id AND b.visibility='public'`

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

export function library(userId: string, { countNotesOnly = false, countBookmarksOnly = false } = {}) {
  const notes = listNotes(userId, { countOnly: countNotesOnly })
  const bookmarks = countBookmarksOnly
    ? { items: [], total: count(`SELECT COUNT(*) AS n ${bookmarkFrom} WHERE bm.user_id=?`, userId) }
    : listBookmarks(userId)
  return {
    bookmarks: bookmarks.items,
    bookmarkCount: bookmarks.total,
    notes: notes.items,
    noteCount: notes.total,
    readingLog: Object.fromEntries(readingStats(userId, 7).days.map((item) => [item.date, item.minutes])),
    shelf: shelfData(userId, true),
    history: all(`SELECT h.book_id AS bookId, c.id AS chapterId, h.chapter_index AS chapterIndex,
      COALESCE(c.title,'该章节暂不可读') AS chapterTitle, h.read_at AS at ${historyFrom} ORDER BY h.read_at DESC,h.book_id LIMIT 60`, userId),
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
    shelf: shelfData(userId),
    notifications: {
      unread: count('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', userId),
      prefs: getPrefs(userId),
    },
  }
}

export function libraryBooks(userId: string) {
  return all<{tags:string}>(`SELECT id, title, author, category, cover_url AS coverUrl,
    (SELECT json_group_array(tag) FROM catalog_tags WHERE book_id=books.id) AS tags,
    CASE WHEN cover_url LIKE '%/uploads/%.webp' AND cover_url NOT LIKE '%-480.webp' THEN replace(cover_url, '.webp', '-480.webp') ELSE NULL END AS coverThumbUrl,
    status, format, word_count AS wordCount, page_count AS pageCount, chapters_count AS chapters, updated_at AS updatedAt,
    (SELECT id FROM chapters WHERE book_id = books.id AND status = 'published' ORDER BY chapter_index LIMIT 1) AS firstChapterId
    FROM books WHERE visibility = 'public' AND id IN (
      SELECT book_id FROM shelf_items WHERE user_id = ? UNION SELECT book_id FROM history_items WHERE user_id = ?
      UNION SELECT book_id FROM bookmarks WHERE user_id = ? UNION SELECT book_id FROM notes WHERE user_id = ?
    )`, userId, userId, userId, userId).map(row => ({ ...row, tags: json<string[]>(row.tags,[]) }))
}

export function personalDiscovery(userId: string): PersonalDiscovery {
  const columns = `b.id,b.title,b.author,b.category,b.cover_url AS coverUrl`
  const resume = get<NonNullable<PersonalDiscovery['resume']>>(`SELECT ${columns},
    c.id AS chapterId,c.title AS chapterTitle,h.read_at AS at ${historyFrom} AND c.id IS NOT NULL
    ORDER BY h.read_at DESC,h.book_id LIMIT 1`, userId) ?? null
  const picks = all<ReadingSuggestion>(`WITH recent AS (
      SELECT book_id FROM history_items WHERE user_id=? ORDER BY read_at DESC LIMIT 20
    ), interests AS (
      SELECT book_id FROM recent UNION SELECT book_id FROM shelf_items WHERE user_id=?
    ), favorites AS (
      SELECT category, COUNT(*) AS weight FROM books WHERE id IN (SELECT book_id FROM interests) AND visibility='public'
      GROUP BY category ORDER BY weight DESC,category LIMIT 4
    ) SELECT ${columns} FROM books b JOIN favorites f ON b.category=f.category
    WHERE b.visibility='public' AND b.chapters_count>0 AND NOT EXISTS(SELECT 1 FROM shelf_items WHERE user_id=? AND book_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM history_items WHERE user_id=? AND book_id=b.id)
    ORDER BY f.weight DESC,b.hot DESC,b.updated_at DESC,b.id LIMIT 4`, userId,userId,userId,userId)
  return { resume, picks }
}

/* ───────────────────────── 书签 ───────────────────────── */

const bookmarkFrom = `FROM bookmarks bm
  JOIN chapters c ON c.id = bm.chapter_id AND c.book_id = bm.book_id AND c.status = 'published'
  JOIN books bk ON bk.id = c.book_id AND bk.visibility = 'public'
  LEFT JOIN bookmark_anchors a ON a.bookmark_id = bm.id`
const bookmarkSelect = `SELECT bm.id, bm.book_id, bk.title AS book_title, bm.chapter_id, c.chapter_index,
  c.title AS chapter_title, bm.excerpt, bm.created_at, c.updated_at,
  a.kind, a.item_index, a.text_offset, a.chapter_version ${bookmarkFrom}`

interface BookmarkRow {
  id: string
  book_id: string
  book_title: string
  chapter_id: string
  chapter_index: number
  chapter_title: string
  excerpt: string
  created_at: string
  updated_at: string
  kind: BookmarkPosition['kind'] | null
  item_index: number
  text_offset: number
  chapter_version: string
}

function bookmarkDto(row: BookmarkRow): Bookmark {
  return {
    id: row.id, bookId: row.book_id, bookTitle: row.book_title,
    chapterId: row.chapter_id, chapterIndex: row.chapter_index, chapterTitle: row.chapter_title,
    excerpt: row.excerpt, createdAt: row.created_at,
    position: row.kind ? { kind: row.kind, index: row.item_index, offset: row.text_offset, version: row.chapter_version } : null,
    outdated: !!row.kind && row.chapter_version !== row.updated_at,
  }
}

export function listBookmarks(userId: string, bookId?: string, page?: PageInput, chapterId?: string, q = '') {
  const keyword = q.trim()
  if (keyword.length > bookmarkSearchLimit) throw new HttpError(400, `搜索词最多 ${bookmarkSearchLimit} 字`, 'INVALID_BOOKMARK_QUERY')
  const params = [userId]
  let clause = 'WHERE bm.user_id = ?'
  if (bookId) { clause += ' AND bm.book_id = ?'; params.push(bookId) }
  if (chapterId) { clause += ' AND bm.chapter_id = ?'; params.push(chapterId) }
  if (keyword) {
    const fields = ['bk.title', 'c.title', 'bm.excerpt']
    clause += ' AND (' + fields.map(field => `instr(lower(${field}), lower(?)) > 0`).join(' OR ') + ')'
    params.push(...fields.map(() => keyword))
  }
  const total = count(`SELECT COUNT(*) AS n ${bookmarkFrom} ${clause}`, ...params)
  const paging = page ?? { page: 1, pageSize: 200, offset: 0 }
  const items = all<BookmarkRow>(
    `${bookmarkSelect} ${clause} ORDER BY bm.created_at DESC, bm.id DESC LIMIT ? OFFSET ?`,
    ...params, paging.pageSize, paging.offset,
  ).map(bookmarkDto)
  return { items, total, page: paging }
}

function bookmarkLocation(raw: unknown, chapter: { id: string; format: string; updated_at: string; page_count: number }) {
  const invalid = new HttpError(400, '书签位置无效', 'INVALID_BOOKMARK_POSITION')
  if (!raw || typeof raw !== 'object') throw invalid
  const { kind, index, offset, version } = raw as Partial<BookmarkPosition>
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 ||
      typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || typeof version !== 'string') throw invalid
  if (version !== chapter.updated_at) throw new HttpError(409, '章节已更新，请刷新后重新添加书签', 'BOOKMARK_VERSION_CHANGED')
  let excerpt: string
  if (chapter.format === 'comic') {
    if (kind !== 'comic' || index >= chapter.page_count || offset !== 0) throw invalid
    excerpt = `第 ${index + 1} 页`
  } else if (kind === 'start' && index === 0 && offset === 0) {
    excerpt = '章节开头'
  } else {
    if (kind !== 'text') throw invalid
    const text = get<{ content: string }>('SELECT content FROM paragraphs WHERE chapter_id=? AND para_index=?', chapter.id, index)?.content
    if (text === undefined || offset >= Math.max(1, text.length) || /[\uDC00-\uDFFF]/.test(text.charAt(offset))) throw invalid
    excerpt = Array.from(text.slice(offset, offset + 120)).slice(0, 60).join('').trim() || `第 ${index + 1} 段`
  }
  return { kind, index, offset, version, excerpt }
}

export function addBookmark(user: AuthUser, input: { bookId: string; chapterId: string; excerpt: string; position?: unknown }) {
  return transaction(() => {
    const chapter = get<{ id: string; chapter_index: number; title: string; updated_at: string; format: string; page_count: number }>(
      `SELECT c.id, c.chapter_index, c.title, c.updated_at, b.format, c.page_count
       FROM chapters c JOIN books b ON b.id = c.book_id
       WHERE c.id = ? AND c.book_id = ? AND c.status = 'published' AND b.visibility = 'public'`,
      input.chapterId, input.bookId,
    )
    if (!chapter) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    const position = input.position === undefined ? null : bookmarkLocation(input.position, chapter)
    const match = position
      ? 'a.kind=? AND a.item_index=? AND a.text_offset=? AND a.chapter_version=?'
      : 'a.bookmark_id IS NULL'
    const existing = get<BookmarkRow>(
      `${bookmarkSelect} WHERE bm.user_id=? AND bm.book_id=? AND bm.chapter_id=? AND ${match}`,
      user.id, input.bookId, chapter.id, ...(position ? [position.kind, position.index, position.offset, position.version] : []),
    )
    if (existing) {
      // Retried position writes are idempotent. Legacy clients toggle only chapter-level rows.
      if (position) return { ...bookmarkDto(existing), created: false }
      removeBookmark(user.id, existing.id)
      return { deleted: true, id: existing.id }
    }
    const id = uid('bm')
    run(`INSERT INTO bookmarks(id, user_id, book_id, chapter_id, chapter_index, chapter_title, excerpt, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)`, id, user.id, input.bookId, chapter.id, chapter.chapter_index,
      chapter.title, position?.excerpt ?? input.excerpt.slice(0, 300), nowIso())
    if (position) {
      run('INSERT INTO bookmark_anchors(bookmark_id,kind,item_index,text_offset,chapter_version) VALUES(?,?,?,?,?)',
        id, position.kind, position.index, position.offset, position.version)
    }
    rewardDaily(user.id, 'read', '记录书签')
    return { ...bookmarkDto(get<BookmarkRow>(`${bookmarkSelect} WHERE bm.id=?`, id)!), created: true }
  })
}

export function removeBookmark(userId: string, id: string) {
  const res = run('DELETE FROM bookmarks WHERE id = ? AND user_id = ?', id, userId)
  if (!Number(res.changes)) throw new HttpError(404, '书签不存在', 'BOOKMARK_NOT_FOUND')
  return { deleted: true }
}

/* ───────────────────────── 笔记 ───────────────────────── */

const noteFrom = `FROM notes n
  JOIN chapters c ON c.id = n.chapter_id AND c.book_id = n.book_id AND c.status = 'published'
  JOIN books bk ON bk.id = n.book_id AND bk.visibility = 'public'`
const noteSelect = `SELECT n.id, n.user_id, n.book_id, n.chapter_id, c.chapter_index, c.title AS chapter_title,
  n.para_index, n.text, n.thought, n.created_at, n.updated_at, a.start_offset, a.end_offset,
  bk.title AS book_title, bk.author AS book_author
  ${noteFrom} LEFT JOIN note_anchors a ON a.note_id = n.id`

function noteDto(row: Record<string, unknown>, includeBook = false) {
  return {
    id: row.id,
    bookId: row.book_id,
    ...(includeBook && { bookTitle: row.book_title, bookAuthor: row.book_author }),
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

interface NoteFilters {
  bookId?: string
  chapterId?: string
  q?: string
  page?: PageInput
  countOnly?: boolean
}

export function listNotes(userId: string, { bookId, chapterId, q, page, countOnly }: NoteFilters = {}) {
  const where = ['n.user_id = ?']
  const params = [userId]
  if (bookId) {
    where.push('n.book_id = ?')
    params.push(bookId)
  }
  if (chapterId) {
    where.push('n.chapter_id = ?')
    params.push(chapterId)
  }
  const keyword = q?.trim()
  if (keyword) {
    if (keyword.length > noteSearchLimit) throw new HttpError(400, `搜索词最多 ${noteSearchLimit} 字`, 'INVALID_NOTE_QUERY')
    const fields = ['bk.title', 'bk.author', 'c.title', 'n.text', 'n.thought']
    where.push('(' + fields.map(field => `instr(lower(${field}), lower(?)) > 0`).join(' OR ') + ')')
    params.push(...fields.map(() => keyword))
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n ${noteFrom} WHERE ${clause}`, ...params)
  const paging = page ?? { page: 1, pageSize: 200, offset: 0 }
  return {
    items: countOnly || paging.offset >= total ? [] : all(
      `${noteSelect} WHERE ${clause} ORDER BY n.created_at DESC, n.id DESC LIMIT ? OFFSET ?`,
      ...params,
      paging.pageSize,
      paging.offset,
    ).map(row => noteDto(row, q !== undefined)),
    total,
    page: paging,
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
    `SELECT c.id, c.chapter_index, c.title, c.book_id
     FROM chapters c JOIN books b ON b.id = c.book_id
     WHERE c.id = ? AND c.status = 'published' AND b.visibility = 'public'`,
    input.chapterId,
  )
  if (!chapter) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  if (!Number.isFinite(input.paraIndex) || input.paraIndex < 0) throw new HttpError(400, '段落序号无效', 'INVALID_PARA_INDEX')
  const paraIndex = Math.trunc(input.paraIndex)
  const chapterIndex = input.chapterIndex === undefined
    ? chapter.chapter_index
    : (Number.isFinite(input.chapterIndex) && input.chapterIndex >= 0 ? Math.trunc(input.chapterIndex) : chapter.chapter_index)
  const thought = String(input.thought ?? '').trim()
  if (!thought && !input.text.trim()) throw new HttpError(400, '划线或笔记内容不能为空', 'EMPTY_NOTE')
  if (thought.length > noteThoughtLimit) throw new HttpError(400, `笔记最多 ${noteThoughtLimit} 字`, 'NOTE_TOO_LONG')
  const hasAnchor = input.startOffset != null || input.endOffset != null
  if (hasAnchor) {
    const paragraph = get<{ content: string }>('SELECT content FROM paragraphs WHERE chapter_id = ? AND para_index = ?', chapter.id, paraIndex)
    if (!Number.isSafeInteger(input.startOffset) || !Number.isSafeInteger(input.endOffset) ||
      input.startOffset! < 0 || input.endOffset! <= input.startOffset! || !paragraph ||
      input.endOffset! > paragraph.content.length || paragraph.content.slice(input.startOffset, input.endOffset) !== input.text || input.text.length > 1000) {
      throw new HttpError(400, '划线位置已变化，请重新选择文字', 'INVALID_NOTE_ANCHOR')
    }
  }
  const id = uid('note')
  const now = nowIso()
  const note = transaction(() => {
    run(
      `INSERT INTO notes(id, user_id, book_id, chapter_id, chapter_index, chapter_title, para_index, text, thought, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      user.id,
      chapter.book_id,
      chapter.id,
      chapterIndex,
      input.chapterTitle ?? chapter.title,
      paraIndex,
      String(input.text ?? '').slice(0, 1000),
      thought,
      now,
      now,
    )
    if (hasAnchor) run('INSERT INTO note_anchors(note_id, start_offset, end_offset) VALUES(?, ?, ?)', id, input.startOffset!, input.endOffset!)
    const row = get(`${noteSelect} WHERE n.id = ?`, id)
    if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    return noteDto(row)
  })
  rewardDaily(user.id, 'note', '写划线笔记')
  return note
}

export function updateNote(userId: string, id: string, thought: string, expectedUpdatedAt?: string) {
  const value = thought.trim()
  if (!value) throw new HttpError(400, '笔记内容不能为空', 'EMPTY_NOTE')
  if (value.length > noteThoughtLimit) throw new HttpError(400, `笔记最多 ${noteThoughtLimit} 字`, 'NOTE_TOO_LONG')
  return transaction(() => {
    const row = get(`${noteSelect} WHERE n.id = ?`, id)
    if (!row) throw new HttpError(404, '笔记不存在', 'NOTE_NOT_FOUND')
    if (row.user_id !== userId) throw new HttpError(403, '只能编辑自己的笔记', 'FORBIDDEN')
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== row.updated_at) {
      throw new HttpError(409, '这条笔记已更新，请刷新后再编辑', 'NOTE_CHANGED')
    }
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(String(row.updated_at)) + 1 || 0)).toISOString()
    run('UPDATE notes SET thought = ?, updated_at = ? WHERE id = ? AND user_id = ?', value, updatedAt, id, userId)
    return noteDto({ ...row, thought: value, updated_at: updatedAt }, true)
  })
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
  const since = new Date(today)
  since.setDate(since.getDate() - requestedDays + 1)
  since.setHours(0,0,0,0)
  const activity = get<{ openedChapters:number; openedWords:number; minutes:string }>(`SELECT COUNT(*) AS openedChapters,
    COALESCE(SUM(c.word_count),0) AS openedWords,
    (SELECT json_group_object(day,minutes) FROM reading_logs WHERE user_id=? AND day BETWEEN ? AND ?) AS minutes
    FROM chapter_reads r JOIN chapters c ON c.id=r.chapter_id JOIN books b ON b.id=c.book_id
    WHERE r.user_id=? AND r.read_at>=? AND c.status='published' AND b.visibility='public'`,
    userId,dayKey(first),dayKey(today),userId,since.toISOString())!
  const byDay = new Map(Object.entries(json<Record<string, number>>(activity.minutes, {})))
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
    openedChapters: activity.openedChapters,
    openedWords: activity.openedWords,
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
  const readerJson = JSON.stringify(reader)
  const uiJson = JSON.stringify(ui)
  if (Buffer.byteLength(readerJson) + Buffer.byteLength(uiJson) > 32_768) {
    throw new HttpError(400, '设置数据过大', 'SETTINGS_TOO_LARGE')
  }
  const now = nowIso()
  run(
    `INSERT INTO user_settings(user_id, reader_settings, ui_settings, updated_at) VALUES(?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET reader_settings = excluded.reader_settings,
       ui_settings = excluded.ui_settings, updated_at = excluded.updated_at`,
    userId,
    readerJson,
    uiJson,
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
    shelfPreferences: safe('shelf_preferences'),
    chapterReads: safe('chapter_reads'),
    history: safe('history_items'),
    progress: safe('reading_progress'),
    bookmarks: safe('bookmarks'),
    bookmarkAnchors: all('SELECT a.* FROM bookmark_anchors a JOIN bookmarks b ON b.id=a.bookmark_id WHERE b.user_id=?', user.id),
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
