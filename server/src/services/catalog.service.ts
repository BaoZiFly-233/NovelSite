import { all, count, get, json, run, transaction } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { dayKey, jsonArray, nowIso, uid, type PageInput } from '../lib/utils.ts'
import { accountRole, type AuthUser, type BookRow, type ChapterRow } from '../types.ts'
import { levelOf, rewardDaily, voteQuota } from './level.service.ts'
import { notifyActor } from './notification.service.ts'
import { recordChapterView } from '../lib/chapter-views.ts'
import { siteDisplay } from './site-display.service.ts'
import { activeSlides } from './hero.service.ts'
import type { CategoryCount, GuideCharacter, ReadingGuide } from '../../../shared/contracts/guide.ts'
import { categorySettings, featuredLists } from './curation.service.ts'

export interface BookDto {
  id: string
  title: string
  author: string
  authorId: string
  category: string
  tags: string[]
  status: string
  wordCount: number
  format: BookRow['format']
  pageCount: number
  chapters: number
  views: number
  rating: number
  ratingCount: number
  votes: number
  likes: number
  followers: number
  synopsis: string
  hue: number
  updatedAt: string
  createdAt: string
  featured: string | null
  hot: number
  trend: number
  tagline: string | null
  coverUrl: string | null
  coverThumbUrl?: string | null
  hero?: string | null
  place?: string | null
  item?: string | null
  authorInfo?: PublicAuthor
  liked?: boolean
  inShelf?: boolean
}

export interface PublicAuthor {
  id: string
  name: string
  handle: string
  role: string
  hue: number
  avatarUrl?: string | null
  bio: string
  badges: string[]
  followers: number
  following: number
  location: string | null
  exp: number
  level: number
}

export function authorDto(row: {
  id: string
  name: string
  handle: string
  role: string
  hue: number
  avatar_url?: string | null
  bio: string
  badges: string
  followers_count: number
  following_count: number
  location: string | null
  exp: number
}): PublicAuthor {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    role: accountRole(row.role),
    hue: Number(row.hue),
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio,
    badges: jsonArray(row.badges),
    followers: Number(row.followers_count),
    following: Number(row.following_count),
    location: row.location,
    exp: Number(row.exp),
    level: levelOf(Number(row.exp)).level,
  }
}

export function coverThumbUrl(coverUrl: string | null | undefined): string | null {
  if (!coverUrl || !coverUrl.includes('/uploads/') || !coverUrl.endsWith('.webp') || coverUrl.endsWith('-480.webp')) return null
  return coverUrl.replace(/\.webp$/, '-480.webp')
}

export function bookTags(bookId: string): string[] {
  return all<{ tag: string }>('SELECT tag FROM catalog_tags WHERE book_id = ? ORDER BY tag', bookId).map((r) => r.tag)
}

export function withBookViewer<T extends BookDto>(books: T[], viewer?: AuthUser | null): T[] {
  if (!viewer || !books.length) return books
  const placeholders = books.map(() => '?').join(',')
  const ids = books.map((book) => book.id)
  const liked = new Set(all<{ book_id: string }>(`SELECT book_id FROM book_likes WHERE user_id = ? AND book_id IN (${placeholders})`, viewer.id, ...ids).map((row) => row.book_id))
  const shelf = new Set(all<{ book_id: string }>(`SELECT book_id FROM shelf_items WHERE user_id = ? AND book_id IN (${placeholders})`, viewer.id, ...ids).map((row) => row.book_id))
  return books.map((book) => ({ ...book, liked: liked.has(book.id), inShelf: shelf.has(book.id) }))
}

export function bookDtos(rows: BookRow[], viewer?: AuthUser | null): BookDto[] {
  if (!rows.length) return []
  const authors = [...new Set(rows.map((row) => row.author_id))]
  const authorMap = new Map(all<Parameters<typeof authorDto>[0]>(
    `SELECT * FROM users WHERE id IN (${authors.map(() => '?').join(',')})`, ...authors,
  ).map((row) => [row.id, authorDto(row)]))
  const tags = new Map<string, string[]>()
  for (const row of all<{ book_id: string; tag: string }>(
    `SELECT book_id, tag FROM catalog_tags WHERE book_id IN (${rows.map(() => '?').join(',')}) ORDER BY tag`, ...rows.map((row) => row.id),
  )) {
    const list = tags.get(row.book_id) ?? []
    list.push(row.tag)
    tags.set(row.book_id, list)
  }
  return withBookViewer(rows.map((row): BookDto => ({
    id: row.id,
    title: row.title,
    author: row.author,
    authorId: row.author_id,
    category: row.category,
    tags: tags.get(row.id) ?? [],
    status: row.status,
    wordCount: Number(row.word_count),
    format: row.format,
    pageCount: row.page_count,
    chapters: Number(row.chapters_count),
    views: Number(row.views),
    rating: Number(row.rating),
    ratingCount: Number(row.rating_count),
    votes: Number(row.votes),
    likes: Number(row.likes),
    followers: Number(row.followers),
    synopsis: row.synopsis,
    hue: Number(row.hue),
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    featured: row.featured,
    hot: Number(row.hot),
    trend: Number(row.trend),
    tagline: row.tagline,
    coverUrl: row.cover_url,
    coverThumbUrl: coverThumbUrl(row.cover_url),
    hero: row.hero,
    place: row.place,
    item: row.item,
    authorInfo: authorMap.get(row.author_id),
  })), viewer)
}

export function bookDto(row: BookRow, viewer?: AuthUser | null): BookDto {
  return bookDtos([row], viewer)[0]!
}

const hotOrder = 'b.hot DESC, b.views DESC'

function bookSearchClause(query: string, params: unknown[]): string {
  const words = [...new Set(query.replaceAll('\0', '').trim().split(/\s+/).filter(Boolean))]
  if (words.length > 16) throw new HttpError(400, '请将搜索词精简到 16 个以内', 'TOO_MANY_WORDS')
  return words.map(word => keywordClause(word, params)).join(' AND ') || '1'
}

function keywordClause(key: string, params: unknown[]): string {
  if ([...key].length >= 3) {
    params.push(`"${key.replaceAll('"', '""')}"`)
    return 'b.rowid IN (SELECT rowid FROM books_fts WHERE books_fts MATCH ?)'
  }
  const like = `%${key.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
  params.push(like, like, like, like, like)
  return `(b.title LIKE ? ESCAPE '\\' OR b.author LIKE ? ESCAPE '\\' OR b.synopsis LIKE ? ESCAPE '\\' OR b.category LIKE ? ESCAPE '\\'
    OR EXISTS (SELECT 1 FROM book_tags t WHERE t.book_id = b.id AND t.tag LIKE ? ESCAPE '\\'))`
}

export type BookSort = 'hot' | 'new' | 'votes' | 'rating' | 'words' | 'updated' | 'random' | 'chapters' | 'relevance'

export interface BookQuery {
  q?: string
  category?: string
  format?: string
  status?: string
  tag?: string
  tags?: string[]
  excludeTags?: string[]
  tagMode?: string
  route?: string
  heroines?: number
  trait?: string
  featured?: string
  authorId?: string
  minWords?: number
  maxWords?: number
  words?: string
  sort?: BookSort
  page: PageInput
}

function categoryClause(category: string, params: unknown[]) {
  params.push(category, category)
  return '(category=? OR category IN (SELECT id FROM categories WHERE parent_id=?))'
}

export function categoryCounts(): CategoryCount[] {
  return categorySettings().filter(item => item.count > 0).map(({ id, parent, count }) => ({ id, parent, count }))
}

function expandTags(tags: string[]) {
  if (!tags.length) return []
  const pairs = all<{ alias: string; tag: string }>('SELECT alias,tag FROM tag_aliases')
  const aliases = new Map(pairs.map(row => [row.alias, row.tag]))
  return [...new Set(tags.map(tag => aliases.get(tag) ?? tag))].map(tag => [tag, ...pairs.filter(item => item.tag === tag).map(item => item.alias)])
}

export function listBooks(query: BookQuery, viewer?: AuthUser | null) {
  const where: string[] = ["b.visibility = 'public'"]
  const params: unknown[] = []
  if (query.q) {
    where.push(bookSearchClause(query.q.trim(), params))
  }
  if (query.category && query.category !== '全部') {
    where.push(categoryClause(query.category, params))
  }
  if (query.format === 'novel') where.push("b.format IN ('novel', 'illustrated')")
  if (query.format === 'comic') where.push("b.format = 'comic'")
  if (query.status === 'serial' || query.status === 'done') {
    where.push('b.status = ?')
    params.push(query.status)
  }
  if (query.featured) {
    where.push('b.featured = ?')
    params.push(query.featured)
  }
  if (query.authorId) {
    where.push('b.author_id = ?')
    params.push(query.authorId)
  }
  if (query.minWords !== undefined) {
    where.push('b.word_count >= ?')
    params.push(query.minWords)
  }
  if (query.maxWords !== undefined) {
    where.push('b.word_count <= ?')
    params.push(query.maxWords)
  }
  if (query.words === 'lt30') where.push('b.word_count < 30')
  if (query.words === '30-60') where.push('b.word_count BETWEEN 30 AND 60')
  if (query.words === 'gt60') where.push('b.word_count > 60')
  const groups = expandTags(query.tags ?? (query.tag ? [query.tag] : []))
  for (const tags of query.tagMode === 'any' && groups.length ? [groups.flat()] : groups) {
    where.push(`EXISTS (SELECT 1 FROM book_tags t WHERE t.book_id = b.id AND t.tag IN (SELECT value FROM json_each(?)))`)
    params.push(JSON.stringify(tags))
  }
  const trait = query.trait?.trim()
  if (query.route || query.heroines !== undefined || trait) {
    const conditions = ['guide.book_id = b.id', 'guide.checked = 1']
    if (query.route) {
      conditions.push('guide.route = ?')
      params.push(query.route)
    }
    if (query.heroines !== undefined) {
      conditions.push('guide.heroine_count = ?')
      params.push(query.heroines)
    }
    if (trait) {
      conditions.push(`(instr(guide.pace, ?) OR instr(guide.relations, ?) OR EXISTS (
        SELECT 1 FROM guide_characters person JOIN chapters chapter ON person.chapter_id = chapter.id AND chapter.book_id = person.book_id
        WHERE person.book_id = guide.book_id AND chapter.status = 'published' AND instr(person.traits, ?)))`)
      params.push(trait, trait, trait)
    }
    where.push(`EXISTS (SELECT 1 FROM reading_guides guide WHERE ${conditions.join(' AND ')})`)
  }
  if (query.excludeTags?.length) {
    where.push('NOT EXISTS (SELECT 1 FROM book_tags t WHERE t.book_id = b.id AND t.tag IN (SELECT value FROM json_each(?)))')
    params.push(JSON.stringify(expandTags(query.excludeTags).flat()))
  }
  const clause = where.join(' AND ')
  const order: Record<BookSort, string> = {
    hot: hotOrder,
    new: 'b.created_at DESC',
    votes: 'b.votes DESC',
    rating: 'b.rating DESC, b.rating_count DESC',
    words: 'b.word_count DESC',
    updated: 'b.updated_at DESC',
    chapters: 'b.chapters_count DESC, b.updated_at DESC',
    relevance: 'b.updated_at DESC',
    random: 'RANDOM()',
  }
  const countParams = [...params]
  if (query.sort === 'relevance' && query.q?.trim()) {
    const terms = [...new Set(query.q.trim().split(/\s+/))]
    order.relevance = `(${terms.map(term => {
      params.push(term, term, term)
      return 'CASE WHEN b.title = ? COLLATE NOCASE THEN 8 WHEN instr(lower(b.title), lower(?)) THEN 4 WHEN instr(lower(b.author), lower(?)) THEN 2 ELSE 0 END'
    }).join(' + ')}) DESC, b.updated_at DESC`
  }
  const orderClause = `${Object.hasOwn(order, query.sort ?? 'hot') ? order[query.sort ?? 'hot'] : order.hot}, b.id`
  // 搜索路径（FTS/LIKE）每次 COUNT 都要重跑匹配；用窗口计数省一次扫描。普通列表用索引顺序 + 覆盖索引 COUNT。
  if (query.q?.trim()) {
    const rows = all<BookRow & { total_count?: number }>(
      `SELECT b.*, COUNT(*) OVER() AS total_count FROM books b WHERE ${clause}
       ORDER BY ${orderClause} LIMIT ? OFFSET ?`,
      ...params,
      query.page.pageSize,
      query.page.offset,
    )
    const total = rows.length ? Number(rows[0]!.total_count ?? 0) : count(`SELECT COUNT(*) AS n FROM books b WHERE ${clause}`, ...countParams)
    return { items: bookDtos(rows, viewer), total, page: query.page }
  }
  const total = count(`SELECT COUNT(*) AS n FROM books b WHERE ${clause}`, ...countParams)
  const rows = all<BookRow>(
    `SELECT b.* FROM books b WHERE ${clause} ORDER BY ${orderClause} LIMIT ? OFFSET ?`,
    ...params,
    query.page.pageSize,
    query.page.offset,
  )
  return { items: bookDtos(rows, viewer), total, page: query.page }
}

export function getBook(id: string, viewer?: AuthUser | null): BookDto {
  const row = get<BookRow>('SELECT * FROM books WHERE id = ? AND visibility = ?', id, 'public')
  if (!row) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  return bookDto(row, viewer)
}

export function publicGuide(bookId: string): ReadingGuide | undefined {
  const guide = get<Omit<ReadingGuide, 'cast'>>(`SELECT route, source, heroine_count AS count, pace, relations
    FROM reading_guides WHERE book_id = ? AND checked = 1`, bookId)
  if (!guide) return
  const cast = all<GuideCharacter>(`SELECT person.id, person.name, person.traits, chapter.id AS chapterId, chapter.chapter_index AS chapterIndex
    FROM guide_characters person JOIN chapters chapter ON chapter.id = person.chapter_id AND chapter.book_id = person.book_id
    WHERE person.book_id = ? AND chapter.status = 'published' ORDER BY chapter.chapter_index, person.id`, bookId)
  return { ...guide, cast }
}

export function characterBallot(bookId: string, viewer?: AuthUser | null) {
  const rows = all<{ id: string; votes: number; selected: number }>(`SELECT person.id, COUNT(v.user_id) AS votes, MAX(v.user_id = ?) AS selected
    FROM guide_characters person JOIN reading_guides guide ON guide.book_id = person.book_id
    JOIN books book ON book.id = person.book_id
    JOIN chapters chapter ON person.chapter_id = chapter.id AND chapter.book_id = person.book_id
    LEFT JOIN character_votes v ON v.character_id = person.id AND v.book_id = person.book_id
    WHERE person.book_id = ? AND guide.checked = 1 AND chapter.status = 'published' AND book.visibility = 'public'
    GROUP BY person.id`, viewer?.id ?? null, bookId)
  return { selected: rows.find(row => row.selected)?.id ?? null, votes: Object.fromEntries(rows.map(row => [row.id, row.votes])) }
}

export function setCharacterVote(bookId: string, characterId: unknown, viewer: AuthUser) {
  return transaction(() => {
    if (characterId === null) {
      run('DELETE FROM character_votes WHERE book_id = ? AND user_id = ?', bookId, viewer.id)
    } else {
      if (typeof characterId !== 'string' || !Object.hasOwn(characterBallot(bookId).votes, characterId)) {
        throw new HttpError(400, '人物未公开或不属于这部作品', 'INVALID_CHARACTER')
      }
      run(`INSERT INTO character_votes(book_id, user_id, character_id) VALUES(?,?,?)
        ON CONFLICT(book_id, user_id) DO UPDATE SET character_id = excluded.character_id
        WHERE character_id != excluded.character_id`, bookId, viewer.id, characterId)
    }
    return characterBallot(bookId, viewer)
  })
}

export function bookDetail(id: string, viewer?: AuthUser | null) {
  const dto = getBook(id, viewer)
  const recentChapters = all<ChapterRow>(
    'SELECT * FROM chapters WHERE book_id = ? AND status = ? ORDER BY chapter_index DESC LIMIT 6',
    id,
    'published',
  ).map(chapterMetaDto)
  const stats = {
    comments: count('SELECT COUNT(*) AS n FROM comments WHERE book_id = ? AND status = ?', id, 'visible'),
    paragraphComments: count(
      "SELECT COUNT(*) AS n FROM comments WHERE book_id = ? AND target_type = 'paragraph' AND status = ?",
      id,
      'visible',
    ),
    reviews: count('SELECT COUNT(*) AS n FROM reviews WHERE book_id = ? AND status = ?', id, 'visible'),
    shelf: count('SELECT COUNT(*) AS n FROM shelf_items WHERE book_id = ?', id),
    ratingBuckets: all<{ rating: number; n: number }>(
      'SELECT rating, COUNT(*) AS n FROM reviews WHERE book_id = ? AND status = ? GROUP BY rating',
      id,
      'visible',
    ),
  }
  const tagRows = all<{ tag: string }>('SELECT tag FROM book_tags WHERE book_id = ?', id)
  const categoryPeers = all<BookRow>(
    `SELECT * FROM books WHERE category = ? AND id != ? AND visibility = 'public' ORDER BY hot DESC LIMIT 6`,
    dto.category,
    id,
  )
  const tagPeers =
    tagRows.length === 0
      ? []
      : all<BookRow>(
          `SELECT DISTINCT b.* FROM books b
           JOIN book_tags t ON t.book_id = b.id
           WHERE t.tag IN (${tagRows.map(() => '?').join(',')}) AND b.id != ? AND b.visibility = 'public'
           ORDER BY b.hot DESC LIMIT 6`,
          ...tagRows.map((t) => t.tag),
          id,
        )
  const related = new Map<string, BookRow>()
  for (const b of [...categoryPeers, ...tagPeers]) if (!related.has(b.id)) related.set(b.id, b)
  return {
    book: { ...dto, readingGuide: publicGuide(id) },
    recentChapters,
    stats,
    related: bookDtos([...related.values()].slice(0, 6), viewer),
    adjacent: {
      prev: dto.id,
      next: null,
    },
  }
}

export function chapterMetaDto(row: ChapterRow) {
  return {
    id: row.id,
    bookId: row.book_id,
    index: Number(row.chapter_index),
    title: row.title,
    ...(row.volume && { volume: row.volume }),
    ...(row.page_count && { pageCount: row.page_count }),
    wordCount: Number(row.word_count),
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    isDemo: !!row.is_demo,
    views: Number(row.views),
  }
}

export function listChapters(bookId: string, page: PageInput, order: 'asc' | 'desc' = 'asc', query = '', anchor = '') {
  getBook(bookId)
  if (anchor && !query) {
    const before = count(`SELECT COUNT(*) AS n FROM chapters WHERE book_id=? AND status='published'
      AND chapter_index ${order === 'asc' ? '<' : '>'} (SELECT chapter_index FROM chapters WHERE book_id=? AND id=? AND status='published')`, bookId, bookId, anchor)
    const pageIndex = Math.floor(before / page.pageSize)
    page = { page: pageIndex + 1, pageSize: page.pageSize, offset: pageIndex * page.pageSize }
  }
  const filter = query ? " AND (title LIKE ? ESCAPE '\\' OR volume LIKE ? ESCAPE '\\')" : ''
  const pattern = `%${query.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
  const params = query ? [bookId, pattern, pattern] : [bookId]
  const total = count(`SELECT COUNT(*) AS n FROM chapters WHERE book_id = ? AND status = 'published'${filter}`, ...params)
  const rows = all<ChapterRow>(
    `SELECT * FROM chapters WHERE book_id = ? AND status = 'published'${filter}
     ORDER BY chapter_index ${order === 'desc' ? 'DESC' : 'ASC'} LIMIT ? OFFSET ?`,
    ...params,
    page.pageSize,
    page.offset,
  )
  return { items: rows.map(chapterMetaDto), total, page }
}

export function chapterParagraphs(chapterId: string): string[] {
  return all<{ content: string }>(
    'SELECT content FROM paragraphs WHERE chapter_id = ? ORDER BY para_index',
    chapterId,
  ).map((r) => r.content)
}

export function getChapter(chapterId: string, viewer?: AuthUser | null): import('../../../shared/contracts/reader.ts').ChapterResponse {
  const row = get<ChapterRow>('SELECT * FROM chapters WHERE id = ? AND status = ?', chapterId, 'published')
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const book = get<BookRow>('SELECT * FROM books WHERE id = ?', row.book_id)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  if (book.visibility !== 'public' && viewer?.id !== book.author_id && viewer?.role !== 'admin') {
    throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  }
  const prev = get<ChapterRow>(
    'SELECT * FROM chapters WHERE book_id = ? AND chapter_index < ? AND status = ? ORDER BY chapter_index DESC LIMIT 1',
    row.book_id,
    row.chapter_index,
    'published',
  )
  const next = get<ChapterRow>(
    'SELECT * FROM chapters WHERE book_id = ? AND chapter_index > ? AND status = ? ORDER BY chapter_index ASC LIMIT 1',
    row.book_id,
    row.chapter_index,
    'published',
  )
  const paragraphs = chapterParagraphs(chapterId)
  const art = get<{ pictures: string }>('SELECT pictures FROM chapter_art WHERE chapter_id = ?', chapterId)
  const paraStats = all<{ para_index: number; n: number }>(
    `SELECT para_index, COUNT(*) AS n FROM comments
     WHERE chapter_id = ? AND target_type = 'paragraph' AND status = 'visible'
     GROUP BY para_index`,
    chapterId,
  )
  const rating = get<{ good: number; normal: number; bad: number }>(
    'SELECT good, normal, bad FROM chapter_ratings WHERE chapter_id = ?',
    chapterId,
  )
  const mine = viewer
    ? get<{ value: 'good' | 'normal' | 'bad' }>('SELECT value FROM chapter_rating_votes WHERE chapter_id = ? AND user_id = ?', chapterId, viewer.id)
    : undefined
  const progress = viewer
    ? get<{ chapter_index: number; percent: number }>(
        'SELECT chapter_index, percent FROM reading_progress WHERE user_id = ? AND book_id = ?',
        viewer.id,
        row.book_id,
      )
    : undefined
  const bookmarked = viewer
    ? !!get('SELECT 1 FROM bookmarks WHERE user_id = ? AND chapter_id = ?', viewer.id, chapterId)
    : false
  return {
    chapter: {
      ...chapterMetaDto(row),
      version: row.updated_at,
      bookTitle: book.title,
      authorId: book.author_id,
      paragraphs,
      ...(art && { illustrations: JSON.parse(art.pictures) }),
      hot: json<Record<string, string[]>>(row.hot, {}),
    },
    book: {
      id: book.id,
      title: book.title,
      format: book.format,
      pageCount: book.page_count,
      author: book.author,
      authorId: book.author_id,
      category: book.category,
      hue: book.hue,
      coverUrl: book.cover_url,
    },
    navigation: {
      prev: prev ? chapterMetaDto(prev) : null,
      next: next ? chapterMetaDto(next) : null,
      total: Number(book.chapters_count),
    },
    stats: {
      paragraphComments: paraStats.map((p) => ({ index: Number(p.para_index), count: Number(p.n) })),
      chapterComments: count(
        "SELECT COUNT(*) AS n FROM comments WHERE chapter_id = ? AND target_type = 'chapter' AND status = 'visible'",
        chapterId,
      ),
      danmaku: count("SELECT COUNT(*) AS n FROM danmaku WHERE chapter_id = ? AND status = 'visible'", chapterId),
    },
    rating: {
      good: Number(rating?.good ?? 0),
      normal: Number(rating?.normal ?? 0),
      bad: Number(rating?.bad ?? 0),
      mine: mine?.value ?? null,
    },
    progress: progress ? { chapterIndex: Number(progress.chapter_index), percent: Number(progress.percent) } : null,
    bookmarked,
  }
}

export function trackChapterView(chapter: ChapterRow, viewer?: AuthUser | null) {
  recordChapterView(chapter.id, chapter.book_id)
  if (!viewer) return
  transaction(() => recordReaderVisit(chapter, viewer))
}

function recordReaderVisit(chapter: ChapterRow, viewer: AuthUser) {
  const now = nowIso()
  run(`INSERT INTO chapter_reads(user_id,chapter_id,read_at,seen_version)
    SELECT ?,c.id,?,COALESCE(pub.revision_id,c.updated_at) FROM chapters c JOIN books b ON c.book_id=b.id
    LEFT JOIN chapter_publications pub ON pub.chapter_id=c.id
    WHERE c.id=? AND c.status='published' AND b.visibility='public'
    ON CONFLICT(user_id,chapter_id) DO UPDATE SET read_at=excluded.read_at,seen_version=excluded.seen_version`,
    viewer.id, now, chapter.id)
  run(
    `INSERT INTO history_items(user_id, book_id, chapter_id, chapter_index, chapter_title, read_at)
     VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, book_id) DO UPDATE SET
       chapter_id = excluded.chapter_id, chapter_index = excluded.chapter_index,
       chapter_title = excluded.chapter_title, read_at = excluded.read_at`,
    viewer.id,
    chapter.book_id,
    chapter.id,
    chapter.chapter_index,
    chapter.title,
    now,
  )
  run(
    `INSERT INTO reading_progress(user_id, book_id, chapter_id, chapter_index, percent, updated_at)
     VALUES(?, ?, ?, ?, 0, ?)
     ON CONFLICT(user_id, book_id) DO UPDATE SET
       percent = CASE WHEN chapter_id = excluded.chapter_id THEN percent ELSE 0 END,
       chapter_id = excluded.chapter_id, chapter_index = excluded.chapter_index, updated_at = excluded.updated_at`,
    viewer.id,
    chapter.book_id,
    chapter.id,
    chapter.chapter_index,
    now,
  )
  rewardDaily(viewer.id, 'read', '阅读章节')
}

export function chapterByIndex(bookId: string, index: number) {
  const row = get<ChapterRow>(
    'SELECT * FROM chapters WHERE book_id = ? AND chapter_index = ? AND status = ?',
    bookId,
    index,
    'published',
  )
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  return row
}

function rankBookRows(type: string, category: string | undefined, limit: number) {
  const where = ["visibility = 'public'"]
  const params: unknown[] = []
  if (category && category !== '全部') {
    where.push(categoryClause(category, params))
  }
  let order = 'hot DESC'
  if (type === 'rise') order = 'trend DESC, hot DESC'
  else if (type === 'new') order = 'created_at DESC'
  else if (type === 'votes') order = 'votes DESC'
  else if (type === 'done') {
    where.push("status = 'done'")
    order = 'rating DESC, rating_count DESC'
  } else if (type === 'likes') order = 'likes DESC'
  else if (type === 'views') order = 'views DESC'
  return all<BookRow>(
    `SELECT * FROM books WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`,
    ...params,
    Math.min(100, Math.max(1, limit)),
  )
}

export function rankBooks(type: string, category: string | undefined, limit: number, viewer?: AuthUser | null) {
  return bookDtos(rankBookRows(type, category, limit), viewer).map((book, index) => ({ rank: index + 1, ...book }))
}

export function similarBooks(bookId: string, limit = 6, viewer?: AuthUser | null) {
  const book = get<BookRow>("SELECT * FROM books WHERE id=? AND visibility='public'", bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const safeLimit = Number.isFinite(limit) ? Math.min(50, Math.max(1, Math.trunc(limit))) : 6
  const tags = bookTags(bookId)
  const rows = all<BookRow>(
    `SELECT DISTINCT b.*,
      (CASE WHEN b.category = ? THEN 3 ELSE 0 END
       + (SELECT COUNT(*) FROM book_tags t WHERE t.book_id = b.id AND t.tag IN (${tags.length ? tags.map(() => '?').join(',') : "''"}))
       + (CASE WHEN b.author_id = ? THEN 4 ELSE 0 END)
       + b.hot / 100.0) AS score
     FROM books b WHERE b.id != ? AND b.visibility = 'public'
     ORDER BY score DESC LIMIT ?`,
    book.category,
    ...tags,
    book.author_id,
    bookId,
    safeLimit,
  )
  return bookDtos(rows, viewer)
}

export interface SearchResult {
  books: BookDto[]
  posts: Array<Record<string, unknown>>
  users: PublicAuthor[]
  topics: Array<Record<string, unknown>>
  total: number
}

export function searchAll(q: string, viewer?: AuthUser | null, limit = 10): SearchResult {
  const key = q.trim()
  if (!key) return { books: [], posts: [], users: [], topics: [], total: 0 }
  const like = `%${key}%`
  const params: unknown[] = []
  const clause = bookSearchClause(key, params)
  const books = bookDtos(all<BookRow>(
    `SELECT b.* FROM books b WHERE b.visibility = 'public' AND ${clause} ORDER BY ${hotOrder}, b.id LIMIT ?`,
    ...params,
    limit,
  ), viewer)
  const users = all<Parameters<typeof authorDto>[0]>(
    `SELECT * FROM users WHERE status = 'active' AND (name LIKE ? OR handle LIKE ? OR bio LIKE ?)
     ORDER BY followers_count DESC LIMIT ?`,
    like,
    like,
    like,
    limit,
  ).map(authorDto)
  return { books, users, posts: [], topics: [], total: books.length + users.length }
}

export function logSearch(query: string, resultCount: number, userId?: string | null) {
  if (!query.trim()) return
  run(
    'INSERT INTO search_logs(id, user_id, query, result_count, created_at) VALUES(?, ?, ?, ?, ?)',
    uid('q'),
    userId ?? null,
    query.trim(),
    resultCount,
    nowIso(),
  )
}

export function hotSearches(limit = 10): Array<{ query: string; count: number }> {
  return all<{ query: string; count: number }>(
    `SELECT query, COUNT(*) AS count FROM search_logs
     WHERE created_at >= ? GROUP BY query ORDER BY count DESC LIMIT ?`,
    new Date(Date.now() - 30 * 86_400_000).toISOString(),
    limit,
  )
}

export function voteBook(user: AuthUser, bookId: string) {
  const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility = 'public'", bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const quota = voteQuota(user.id)
  if (quota.remain <= 0) throw new HttpError(409, '今日推荐票已用完', 'VOTE_QUOTA_EXCEEDED', quota)
  transaction(() => {
    run(
      'INSERT INTO votes(id, user_id, book_id, day, amount, created_at) VALUES(?, ?, ?, ?, 1, ?)',
      uid('vote'),
      user.id,
      bookId,
      dayKey(),
      nowIso(),
    )
    run('UPDATE books SET votes = votes + 1 WHERE id = ?', bookId)
  })
  const got = rewardDaily(user.id, 'vote', '投推荐票')
  notifyActor(user, book.author_id, {
    type: 'like',
    title: `${user.name} 给《${book.title}》投了推荐票`,
    content: '每一张推荐票都是继续写下去的理由。',
    link: `/book/${bookId}`,
    bookId,
  })
  return { votes: Number(book.votes) + 1, remaining: Math.max(0, quota.remain - 1), exp: got }
}

export function toggleBookLike(user: AuthUser, bookId: string) {
  const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility = 'public'", bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const liked = !!get('SELECT 1 FROM book_likes WHERE book_id = ? AND user_id = ?', bookId, user.id)
  transaction(() => {
    if (liked) {
      run('DELETE FROM book_likes WHERE book_id = ? AND user_id = ?', bookId, user.id)
      run('UPDATE books SET likes = MAX(0, likes - 1) WHERE id = ?', bookId)
    } else {
      run('INSERT INTO book_likes(book_id, user_id, created_at) VALUES(?, ?, ?)', bookId, user.id, nowIso())
      run('UPDATE books SET likes = likes + 1 WHERE id = ?', bookId)
    }
  })
  if (!liked) {
    rewardDaily(user.id, 'like', '赞赏作品')
    notifyActor(user, book.author_id, {
      type: 'like',
      title: `${user.name} 赞赏了《${book.title}》`,
      content: '你的作品收到了一次赞赏。',
      link: `/book/${bookId}`,
      bookId,
    })
  }
  return { liked: !liked, likes: Number(book.likes) + (liked ? -1 : 1) }
}

export function urgeBook(user: AuthUser, bookId: string) {
  const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility = 'public'", bookId)
  if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const used = Number(
    get<{ n: number }>('SELECT COUNT(*) AS n FROM book_urges WHERE user_id = ? AND book_id = ? AND day = ?', user.id, bookId, dayKey())
      ?.n ?? 0,
  )
  if (used >= 3) throw new HttpError(429, '今天已经催过三次了', 'URGE_LIMIT', { used, limit: 3 })
  run(
    'INSERT INTO book_urges(id, user_id, book_id, day, created_at) VALUES(?, ?, ?, ?, ?)',
    uid('urge'),
    user.id,
    bookId,
    dayKey(),
    nowIso(),
  )
  notifyActor(user, book.author_id, {
    type: 'update',
    title: `${user.name} 催更了《${book.title}》`,
    content: used + 1 >= 3 ? '这位读者今天已经催了三次，看来是真爱。' : '读者在等下一章。',
    link: `/book/${bookId}`,
    bookId,
  })
  return { used: used + 1, remaining: 2 - used }
}

interface HomeHeroSlide {
  design?: import('../../../shared/contracts/hero.ts').HeroSlide
  id: string
  kind: string
  badge: string
  title: string
  subtitle: string
  desc: string | null
  cta: string
  href: string
  icon: string
  bookId: string | null
  image: string | null
}

function homePromoData() {
  const now = nowIso()
  const display = siteDisplay()
  const configured = display.hero?.slides ?? []
  if (display.hero) display.hero = { ...display.hero, slides: [] }
  const hero: HomeHeroSlide[] = configured.length ? activeSlides(configured, now).map(design => ({
    id: design.id, design, kind: design.bookIds.length ? 'book' : 'notice', icon: 'BookOpen',
    badge: design.badge, title: design.title, subtitle: design.subtitle, desc: null,
    cta: design.cta, href: design.href, bookId: design.bookIds[0] ?? null, image: design.image,
  })) : all<{
    id: string
    kind: string
    badge: string
    title: string
    subtitle: string
    description: string | null
    cta: string
    href: string
    icon: string
    book_id: string | null
    image: string | null
  }>(
    `SELECT * FROM promos WHERE active = 1 AND position = 'hero' AND href NOT LIKE '/promote%'
      AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at >= ?)
      ORDER BY sort_order, created_at DESC`,
    now,
    now,
  ).map((p) => ({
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
  }))
  const promos = all(
    `SELECT * FROM promos WHERE active = 1 AND position = 'sidebar' AND href NOT LIKE '/promote%' ORDER BY sort_order LIMIT 8`,
  ).map((p) => ({
    id: p.id,
    kind: p.kind,
    badge: p.badge,
    title: p.title,
    subtitle: p.subtitle,
    cta: p.cta,
    href: p.href,
    icon: p.icon,
    bookId: p.book_id,
  }))
  const announcements = all("SELECT * FROM announcements WHERE active = 1 AND COALESCE(href, '') NOT LIKE '/promote%' ORDER BY sort_order, created_at DESC")
  return { hero, promos, announcements, display }
}

/** 各区段先只取 BookRow，随后合并去重并只做一次 bookDtos。 */
function homeBookRows(hero: HomeHeroSlide[]) {
  const featuredRows = all<BookRow>("SELECT * FROM books WHERE visibility = 'public' AND status = 'serial' ORDER BY hot DESC LIMIT 12")
  const freshRows = all<BookRow>("SELECT * FROM books WHERE visibility = 'public' ORDER BY created_at DESC LIMIT 6")
  const updatedRows = all<BookRow>("SELECT * FROM books WHERE visibility = 'public' ORDER BY updated_at DESC LIMIT 10")
  const doneRows = rankBookRows('done', undefined, 6)
  const hotRows = rankBookRows('hot', undefined, 10)
  const riseRows = rankBookRows('rise', undefined, 10)
  const newRows = rankBookRows('new', undefined, 10)
  const included = new Set([featuredRows, freshRows, updatedRows, doneRows, hotRows, riseRows, newRows].flat().map(book => book.id))
  const missing = [...new Set(hero.flatMap(slide => slide.design?.bookIds ?? (slide.bookId ? [slide.bookId] : [])).filter(id => !included.has(id)))]
  const heroRows = missing.length ? all<BookRow>(
    "SELECT * FROM books WHERE visibility = 'public' AND id IN (SELECT value FROM json_each(?))",
    JSON.stringify(missing),
  ) : []
  const uniqueRows = [...new Map([
    ...featuredRows, ...freshRows, ...updatedRows, ...heroRows, ...doneRows, ...hotRows, ...riseRows, ...newRows,
  ].map(row => [row.id, row])).values()]
  return { featuredRows, freshRows, updatedRows, doneRows, hotRows, riseRows, newRows, heroRows, uniqueRows }
}

export function homeFeed(viewer?: AuthUser | null) {
  const { hero, promos, announcements, display } = homePromoData()
  const rows = homeBookRows(hero)
  const dtoById = new Map(bookDtos(rows.uniqueRows, viewer).map(book => [book.id, book]))
  const pick = (list: BookRow[]) => list.flatMap(row => dtoById.has(row.id) ? [dtoById.get(row.id)!] : [])
  const ranked = (list: BookRow[]) => list.flatMap((row, index) => dtoById.has(row.id) ? [{ rank: index + 1, ...dtoById.get(row.id)! }] : [])
  const stats = {
    books: count("SELECT COUNT(*) AS n FROM books WHERE visibility = 'public'"),
    chapters: count("SELECT COUNT(*) AS n FROM chapters WHERE status = 'published'"),
    words: Number(get<{ n: number }>('SELECT COALESCE(SUM(word_count), 0) AS n FROM books')?.n ?? 0),
    authors: count("SELECT COUNT(*) AS n FROM users WHERE role = 'author'"),
    readers: count('SELECT COUNT(*) AS n FROM users'),
    comments: count("SELECT COUNT(*) AS n FROM comments WHERE status = 'visible'"),
    reviews: count("SELECT COUNT(*) AS n FROM reviews WHERE status = 'visible'"),
  }
  const hotComments = all<{
    id: string
    content: string
    likes: number
    created_at: string
    book_id: string
    chapter_id: string
    para_index: number
    author_id: string
    author_name: string
    author_hue: number
    book_title: string
  }>(
    `SELECT c.id, c.content, c.likes, c.created_at, c.book_id, c.chapter_id, c.para_index,
            u.id AS author_id, u.name AS author_name, u.hue AS author_hue, b.title AS book_title
     FROM comments c JOIN users u ON u.id = c.author_id JOIN books b ON b.id = c.book_id
     JOIN chapters ch ON ch.id=c.chapter_id AND ch.status='published'
     WHERE b.visibility='public' AND c.target_type = 'paragraph' AND c.status = 'visible' AND c.reply_to_id IS NULL
     ORDER BY c.likes DESC LIMIT 8`,
  ).map((c) => ({
    id: c.id,
    content: c.content,
    likes: c.likes,
    createdAt: c.created_at,
    bookId: c.book_id,
    chapterId: c.chapter_id,
    paraIndex: c.para_index,
    author: { id: c.author_id, name: c.author_name, hue: c.author_hue },
    bookTitle: c.book_title,
  }))
  return {
    display,
    hero,
    heroBooks: pick(rows.heroRows),
    promos,
    announcements: announcements.map((a) => ({
      id: a.id,
      tag: a.tag,
      text: a.text,
      href: a.href,
    })),
    stats,
    featured: pick(rows.featuredRows),
    fresh: pick(rows.freshRows),
    updated: pick(rows.updatedRows),
    done: ranked(rows.doneRows),
    rankings: {
      hot: ranked(rows.hotRows),
      rise: ranked(rows.riseRows),
      new: ranked(rows.newRows),
    },
    hotComments,
    categories: categoryCounts(),
  }
}

/** 首页归一化响应：书籍/作者实体只出现一次，各区块仅保留引用与名次，避免重复查询与重复序列化。 */
export function homeFeedNormalized() {
  const { hero, promos, announcements, display } = homePromoData()
  const rows = homeBookRows(hero)
  const dtoById = new Map(bookDtos(rows.uniqueRows).map(book => [book.id, book]))
  const books = new Map<string, BookDto>()
  const users = new Map<string, PublicAuthor>()
  const add = (id: string) => {
    const book = dtoById.get(id)
    if (!book || books.has(id)) return
    const { authorInfo, ...rest } = book as BookDto & { rank?: number }
    if (authorInfo && !users.has(authorInfo.id)) users.set(authorInfo.id, authorInfo)
    books.set(id, rest)
  }
  for (const list of [rows.featuredRows, rows.freshRows, rows.updatedRows, rows.heroRows, rows.doneRows, rows.hotRows, rows.riseRows, rows.newRows]) {
    for (const row of list) add(row.id)
  }
  return {
    display,
    hero,
    promos,
    announcements: announcements.map((a) => ({
      id: a.id,
      tag: a.tag,
      text: a.text,
      href: a.href,
    })),
    categories: categoryCounts(),
    selections: featuredLists(),
    entities: { books: [...books.values()], users: [...users.values()] },
    sections: {
      featured: rows.featuredRows.map(row => row.id),
      fresh: rows.freshRows.map(row => row.id),
      updated: rows.updatedRows.map(row => row.id),
      done: rows.doneRows.map((row, index) => ({ id: row.id, rank: index + 1 })),
      rankings: {
        hot: rows.hotRows.map((row, index) => ({ id: row.id, rank: index + 1 })),
        rise: rows.riseRows.map((row, index) => ({ id: row.id, rank: index + 1 })),
        new: rows.newRows.map((row, index) => ({ id: row.id, rank: index + 1 })),
      },
    },
  }
}

export function overviewStats() {
  return {
    users: count('SELECT COUNT(*) AS n FROM users'),
    activeUsers: count("SELECT COUNT(*) AS n FROM users WHERE status = 'active'"),
    books: count("SELECT COUNT(*) AS n FROM books WHERE visibility = 'public'"),
    chapters: count("SELECT COUNT(*) AS n FROM chapters WHERE status = 'published'"),
    words: Number(get<{ n: number }>('SELECT COALESCE(SUM(word_count), 0) AS n FROM books')?.n ?? 0),
    comments: count("SELECT COUNT(*) AS n FROM comments WHERE status = 'visible'"),
    posts: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'visible'"),
    reviews: count("SELECT COUNT(*) AS n FROM reviews WHERE status = 'visible'"),
    booklists: count("SELECT COUNT(*) AS n FROM booklists WHERE status = 'visible'"),
    votes: count('SELECT COUNT(*) AS n FROM votes'),
    checkedInToday: count('SELECT COUNT(*) AS n FROM checkins WHERE day = ?', dayKey()),
    newUsers7d: count('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', new Date(Date.now() - 7 * 86_400_000).toISOString()),
    newBooks7d: count('SELECT COUNT(*) AS n FROM books WHERE created_at >= ?', new Date(Date.now() - 7 * 86_400_000).toISOString()),
  }
}

export function userRanking(limit = 20) {
  const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.trunc(limit))) : 20
  return all<Parameters<typeof authorDto>[0]>(
    "SELECT * FROM users WHERE status = 'active' ORDER BY exp DESC LIMIT ?",
    safeLimit,
  ).map((u, i) => ({ rank: i + 1, ...authorDto(u) }))
}

export function topicList() {
  return all<{ id: string; name: string; description: string; posts_count: number; heat: number }>(
    'SELECT * FROM topics ORDER BY heat DESC, posts_count DESC',
  ).map((t) => ({ id: t.id, name: t.name, desc: t.description, posts: Number(t.posts_count), heat: Number(t.heat) }))
}

export function topBooksByViews(limit = 10) {
  return bookDtos(all<BookRow>('SELECT * FROM books ORDER BY views DESC LIMIT ?', limit))
}

/** 供其它服务检查数据是否存在 */
export function assertBook(id: string): BookRow {
  const row = get<BookRow>('SELECT * FROM books WHERE id = ?', id)
  if (!row) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  return row
}

export function assertChapter(id: string, viewer?: AuthUser | null): ChapterRow {
  const row = get<ChapterRow>(`SELECT c.* FROM chapters c JOIN books b ON b.id=c.book_id
    WHERE c.id=? AND c.status='published' AND (b.visibility='public' OR b.author_id=? OR ?='admin')`,
    id, viewer?.id ?? '', viewer?.role ?? '')
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  return row
}
