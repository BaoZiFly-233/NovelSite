import { createHash } from 'node:crypto'
import { all, count, get, json, run, transaction } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { excerpt, jsonArray, nowIso, splitParagraphs, uid } from '../lib/utils.ts'
import { accountRole, type AuthUser, type BookRow, type ChapterRow, type CommentRow } from '../types.ts'
import { assertBook, assertChapter, getChapter } from './catalog.service.ts'
import { awardExp, completeGrowth, levelOf, rewardDaily } from './level.service.ts'
import { notifyActor } from './notification.service.ts'
import { chapterContentError } from '../../../src/lib/content-rules.ts'

/* ───────────────────────── 通用作者信息 ───────────────────────── */

type BriefAuthorRow = {
    id: string
    name: string
    handle: string
    hue: number
    avatar_url: string | null
    role: string
    bio: string
    badges: string
    exp: number
  }

function authorValue(id: string, row?: BriefAuthorRow) {
  if (!row) return { id, name: '已注销用户', handle: 'deleted', hue: 0, avatarUrl: null, role: 'reader', bio: '', badges: [], level: 0 }
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    hue: Number(row.hue),
    avatarUrl: row.avatar_url,
    role: accountRole(row.role),
    bio: row.bio,
    badges: jsonArray(row.badges),
    level: levelOf(Number(row.exp)).level,
  }
}

function authorBriefMap(ids: string[], supplied?: BriefAuthorRow[]) {
  const unique = [...new Set(ids)]
  const rows = supplied ?? (unique.length ? all<BriefAuthorRow>(`SELECT id, name, handle, hue, avatar_url, role, bio, badges, exp FROM users WHERE id IN (${unique.map(() => '?').join(',')})`, ...unique) : [])
  const found = new Map(rows.map((row) => [row.id, row]))
  return new Map(unique.map((id) => [id, authorValue(id, found.get(id))]))
}

function authorBrief(id: string) {
  return authorBriefMap([id]).get(id)!
}

function bookBriefMap(ids: string[], supplied?: BookRow[]) {
  const unique = [...new Set(ids)]
  const rows = supplied ?? (unique.length ? all<BookRow>(`SELECT id, title, author, author_id, category, hue, cover_url FROM books WHERE id IN (${unique.map(() => '?').join(',')})`, ...unique) : [])
  return new Map(rows.map((row) => [row.id, { id: row.id, title: row.title, author: row.author, authorId: row.author_id, category: row.category, hue: row.hue, coverUrl: row.cover_url }]))
}

function likedIdSet(table: 'comment_likes' | 'review_likes' | 'booklist_likes' | 'booklist_saves', column: 'comment_id' | 'review_id' | 'list_id', ids: string[], viewerId?: string) {
  if (!viewerId || !ids.length) return new Set<string>()
  return new Set(all<{ id: string }>(`SELECT ${column} AS id FROM ${table} WHERE user_id = ? AND ${column} IN (${ids.map(() => '?').join(',')})`, viewerId, ...ids).map((row) => row.id))
}

function bookBrief(id: string | null) {
  if (!id) return null
  const row = get<BookRow>('SELECT id, title, author, author_id, category, hue, cover_url FROM books WHERE id = ?', id)
  return row ? { id: row.id, title: row.title, author: row.author, authorId: row.author_id, category: row.category, hue: row.hue, coverUrl: row.cover_url } : null
}

/* ───────────────────────── 评论 ───────────────────────── */

export interface CommentDto {
  id: string
  targetType: string
  targetId: string
  authorId: string
  author: ReturnType<typeof authorBrief>
  content: string
  createdAt: string
  updatedAt: string
  likes: number
  liked: boolean
  replyToId: string | null
  replyToUserId: string | null
  bookId: string | null
  chapterId: string | null
  paraIndex: number | null
  status: string
  replies?: CommentDto[]
}

export function commentDto(row: CommentRow, viewer?: AuthUser | null, liked?: boolean, author = authorBrief(row.author_id)): CommentDto {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    authorId: row.author_id,
    author,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    likes: Number(row.likes),
    liked: liked ?? (viewer ? !!get('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?', row.id, viewer.id) : false),
    replyToId: row.reply_to_id,
    replyToUserId: row.reply_to_user_id,
    bookId: row.book_id,
    chapterId: row.chapter_id,
    paraIndex: row.para_index,
    status: row.status,
  }
}

function commentDtos(rows: CommentRow[], viewer?: AuthUser | null) {
  const authors = authorBriefMap(rows.map((row) => row.author_id))
  const liked = likedIdSet('comment_likes', 'comment_id', rows.map((row) => row.id), viewer?.id)
  return rows.map((row) => commentDto(row, viewer, liked.has(row.id), authors.get(row.author_id)!))
}

function targetExists(targetType: string, targetId: string, chapterId?: string, paraIndex?: number) {
  if (targetType === 'post') {
    const p = get('SELECT 1 FROM posts WHERE id = ? AND status = ?', targetId, 'visible')
    if (!p) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
    return { bookId: null as string | null, chapterId: null as string | null, paraIndex: null as number | null, ownerId: get<{ author_id: string }>('SELECT author_id FROM posts WHERE id = ?', targetId)?.author_id }
  }
  if (targetType === 'review') {
    const r = get<{ author_id: string; book_id: string }>('SELECT author_id, book_id FROM reviews WHERE id = ? AND status = ?', targetId, 'visible')
    if (!r) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
    return { bookId: r.book_id, chapterId: null, paraIndex: null, ownerId: r.author_id }
  }
  if (targetType === 'chapter') {
    const cid = chapterId ?? targetId
    const c = get<ChapterRow>('SELECT * FROM chapters WHERE id = ? AND status = ?', cid, 'published')
    if (!c) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    const b = get<BookRow>('SELECT * FROM books WHERE id = ?', c.book_id)
    return { bookId: c.book_id, chapterId: c.id, paraIndex: null as number | null, ownerId: b?.author_id }
  }
  if (targetType === 'paragraph') {
    const [cid, indexRaw] = targetId.includes(':') ? targetId.split(':') : [chapterId, String(paraIndex ?? 0)]
    const index = Number(indexRaw)
    if (!cid || !Number.isInteger(index) || index < 0) {
      throw new HttpError(400, '段落定位参数不完整', 'INVALID_TARGET')
    }
    const c = get<ChapterRow>('SELECT * FROM chapters WHERE id = ? AND status = ?', cid, 'published')
    if (!c) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    const para = get('SELECT 1 FROM paragraphs WHERE chapter_id = ? AND para_index = ?', cid, index)
    if (!para) throw new HttpError(404, '段落不存在', 'PARAGRAPH_NOT_FOUND')
    const b = get<BookRow>('SELECT * FROM books WHERE id = ?', c.book_id)
    return { bookId: c.book_id, chapterId: c.id, paraIndex: index, ownerId: b?.author_id }
  }
  throw new HttpError(400, '不支持的评论目标类型', 'INVALID_TARGET_TYPE')
}

export function listComments(
  targetType: string,
  targetId: string,
  viewer: AuthUser | null | undefined,
  opts: { sort: 'hot' | 'new'; limit: number; offset: number; flat?: boolean },
) {
  const order = opts.sort === 'hot' ? 'c.likes DESC, c.created_at DESC' : 'c.created_at DESC'
  if (opts.flat) {
    const total = count(
      'SELECT COUNT(*) AS n FROM comments c WHERE c.target_type = ? AND c.target_id = ? AND c.status = ?',
      targetType,
      targetId,
      'visible',
    )
    const rows = all<CommentRow>(
      `SELECT c.* FROM comments c WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'visible'
       ORDER BY ${order} LIMIT ? OFFSET ?`,
      targetType,
      targetId,
      opts.limit,
      opts.offset,
    )
    return { items: commentDtos(rows, viewer), total }
  }
  const roots = all<CommentRow & { root_total: number }>(
    `SELECT c.*, COUNT(*) OVER() AS root_total FROM comments c
     WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'visible' AND c.reply_to_id IS NULL
     ORDER BY ${order} LIMIT ? OFFSET ?`,
    targetType,
    targetId,
    opts.limit,
    opts.offset,
  )
  const total = roots[0]?.root_total ?? count("SELECT COUNT(*) AS n FROM comments WHERE target_type = ? AND target_id = ? AND status = 'visible' AND reply_to_id IS NULL", targetType, targetId)
  const ids = roots.map((r) => r.id)
  const replies = ids.length
    ? all<CommentRow>(
        `SELECT * FROM comments WHERE status = 'visible' AND reply_to_id IN (${ids.map(() => '?').join(',')})
         ORDER BY created_at ASC`,
        ...ids,
      )
    : []
  const replyMap = new Map<string, CommentRow[]>()
  for (const r of replies) {
    const arr = replyMap.get(r.reply_to_id!) ?? []
    arr.push(r)
    replyMap.set(r.reply_to_id!, arr)
  }
  const dtos = new Map(commentDtos([...roots, ...replies], viewer).map((item) => [item.id, item]))
  return {
    items: roots.map((row) => ({ ...dtos.get(row.id)!, replies: (replyMap.get(row.id) ?? []).map((reply) => dtos.get(reply.id)!) })),
    total,
    replyTotal: replies.length,
  }
}

export interface CreateCommentInput {
  targetType: string
  targetId: string
  content: string
  replyToId?: string
  replyToUserId?: string
  bookId?: string
  chapterId?: string
  paraIndex?: number
}

export function createComment(user: AuthUser, input: CreateCommentInput): CommentDto {
  const content = String(input.content ?? '').trim()
  if (!content) throw new HttpError(400, '评论不能为空', 'EMPTY_COMMENT')
  if (content.length > 1000) throw new HttpError(400, '评论最多 1000 字', 'COMMENT_TOO_LONG')
  if (levelOf(user.exp).level < 1) throw new HttpError(403, 'LV1 才能发布评论，去签到或阅读涨经验吧', 'LEVEL_TOO_LOW')
  const target = targetExists(input.targetType, input.targetId, input.chapterId, input.paraIndex)
  if (input.replyToId) {
    const parent = get<CommentRow>('SELECT * FROM comments WHERE id = ? AND status = ?', input.replyToId, 'visible')
    if (!parent) throw new HttpError(404, '被回复的评论不存在', 'REPLY_TARGET_NOT_FOUND')
  }
  const now = nowIso()
  const row: CommentRow = {
    id: uid('cm'),
    target_type: input.targetType,
    target_id: input.targetType === 'paragraph' && input.chapterId && input.paraIndex !== undefined
      ? `${input.chapterId}:${input.paraIndex}`
      : input.targetId,
    author_id: user.id,
    content,
    created_at: now,
    updated_at: now,
    likes: 0,
    reply_to_id: input.replyToId ?? null,
    reply_to_user_id: input.replyToUserId ?? null,
    book_id: target.bookId,
    chapter_id: target.chapterId,
    para_index: target.paraIndex,
    status: 'visible',
    deleted_at: null,
  }
  run(
    `INSERT INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at, likes,
      reply_to_id, reply_to_user_id, book_id, chapter_id, para_index, status)
     VALUES(?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'visible')`,
    row.id,
    row.target_type,
    row.target_id,
    row.author_id,
    row.content,
    row.created_at,
    row.updated_at,
    row.reply_to_id,
    row.reply_to_user_id,
    row.book_id,
    row.chapter_id,
    row.para_index,
  )
  const got = rewardDaily(user.id, 'comment', '发表评论')
  const link = target.bookId && target.chapterId ? `/read/${target.bookId}/${target.chapterId}` : '/community'
  if (target.ownerId) {
    notifyActor(user, target.ownerId, {
      type: 'comment',
      title: `${user.name} 评论了你的${input.targetType === 'post' ? '动态' : input.targetType === 'review' ? '书评' : '作品'}`,
      content: excerpt(content, 60),
      link,
      bookId: target.bookId,
    })
  }
  if (input.replyToUserId && input.replyToUserId !== target.ownerId) {
    notifyActor(user, input.replyToUserId, {
      type: 'comment',
      title: `${user.name} 回复了你`,
      content: excerpt(content, 60),
      link,
      bookId: target.bookId,
    })
  }
  return { ...commentDto(row, user), expGained: got } as CommentDto
}

export function deleteComment(user: AuthUser, id: string) {
  const row = get<CommentRow>('SELECT * FROM comments WHERE id = ?', id)
  if (!row) throw new HttpError(404, '评论不存在', 'COMMENT_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该评论', 'FORBIDDEN')
  }
  const now = nowIso()
  run("UPDATE comments SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ? OR reply_to_id = ?", now, now, id, id)
  return { deleted: true }
}

export function toggleCommentLike(user: AuthUser, id: string) {
  const row = get<CommentRow>('SELECT * FROM comments WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '评论不存在', 'COMMENT_NOT_FOUND')
  const liked = !!get('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?', id, user.id)
  transaction(() => {
    if (liked) {
      run('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?', id, user.id)
      run('UPDATE comments SET likes = MAX(0, likes - 1) WHERE id = ?', id)
    } else {
      run('INSERT INTO comment_likes(comment_id, user_id, created_at) VALUES(?, ?, ?)', id, user.id, nowIso())
      run('UPDATE comments SET likes = likes + 1 WHERE id = ?', id)
    }
  })
  if (!liked) {
    rewardDaily(user.id, 'like', '点赞评论')
    notifyActor(user, row.author_id, {
      type: 'like',
      title: `${user.name} 赞了你的评论`,
      content: excerpt(row.content, 60),
      link: row.book_id && row.chapter_id ? `/read/${row.book_id}/${row.chapter_id}` : '/community',
      bookId: row.book_id,
    })
  }
  return { liked: !liked, likes: Number(row.likes) + (liked ? -1 : 1) }
}

export function paraStats(chapterId: string) {
  const rows = all<{ para_index: number; n: number; top_id: string; top_content: string; top_likes: number }>(
    `SELECT c.para_index, COUNT(*) AS n,
       (SELECT id FROM comments x WHERE x.chapter_id = c.chapter_id AND x.para_index = c.para_index
        AND x.status = 'visible' AND x.reply_to_id IS NULL ORDER BY x.likes DESC, x.created_at DESC LIMIT 1) AS top_id,
       (SELECT content FROM comments x WHERE x.chapter_id = c.chapter_id AND x.para_index = c.para_index
        AND x.status = 'visible' AND x.reply_to_id IS NULL ORDER BY x.likes DESC, x.created_at DESC LIMIT 1) AS top_content,
       (SELECT likes FROM comments x WHERE x.chapter_id = c.chapter_id AND x.para_index = c.para_index
        AND x.status = 'visible' AND x.reply_to_id IS NULL ORDER BY x.likes DESC, x.created_at DESC LIMIT 1) AS top_likes
     FROM comments c
     WHERE c.chapter_id = ? AND c.target_type = 'paragraph' AND c.status = 'visible'
     GROUP BY c.para_index`,
    chapterId,
  )
  const out: Record<number, { count: number; top: { id: string; content: string; likes: number } | null }> = {}
  for (const r of rows) {
    out[Number(r.para_index)] = {
      count: Number(r.n),
      top: r.top_id ? { id: r.top_id, content: r.top_content, likes: Number(r.top_likes) } : null,
    }
  }
  return out
}

export function hotParaComments(bookId: string, limit = 8) {
  const rows = all<CommentRow>(
    `SELECT * FROM comments WHERE book_id = ? AND target_type = 'paragraph' AND status = 'visible'
     AND reply_to_id IS NULL ORDER BY likes DESC LIMIT ?`,
    bookId,
    limit,
  )
  const books = bookBriefMap([bookId])
  return commentDtos(rows).map((row) => ({ ...row, bookTitle: books.get(row.bookId ?? '')?.title }))
}

/** 某章节下全部评论（章评 + 段评），供阅读页 SSR / 客户端一次性水合。 */
export function listChapterComments(chapterId: string, limit = 500) {
  const rows = all<CommentRow>(
    "SELECT * FROM comments WHERE chapter_id = ? AND status = 'visible' ORDER BY created_at DESC LIMIT ?",
    chapterId,
    Math.min(1000, Math.max(1, limit)),
  )
  return commentDtos(rows)
}

/** 某用户发表的评论，供个人主页 SSR。 */
export function listCommentsByAuthor(authorId: string, limit = 100, offset = 0) {
  const total = count("SELECT COUNT(*) AS n FROM comments WHERE author_id = ? AND status = 'visible'", authorId)
  const rows = all<CommentRow>(
    "SELECT * FROM comments WHERE author_id = ? AND status = 'visible' ORDER BY created_at DESC LIMIT ? OFFSET ?",
    authorId,
    Math.min(200, Math.max(1, limit)),
    Math.max(0, offset),
  )
  return { items: commentDtos(rows), total }
}

/* ───────────────────────── 动态 ───────────────────────── */

function postDto(row: Record<string, unknown>, viewer?: AuthUser | null) {
  const id = String(row.id)
  const authorId = String(row.author_id)
  const quote = json<Record<string, unknown> | null>(row.quote, null)
  let quoteText: string | null = null
  if (quote && typeof quote.chapterId === 'string' && typeof quote.paraIndex === 'number') {
    quoteText = get<{ content: string }>(
      'SELECT content FROM paragraphs WHERE chapter_id = ? AND para_index = ?',
      quote.chapterId,
      quote.paraIndex,
    )?.content ?? (typeof quote.text === 'string' ? quote.text : null)
  }
  const repostOf = row.repost_of
    ? (() => {
        const origin = get<Record<string, unknown>>('SELECT * FROM posts WHERE id = ?', String(row.repost_of))
        return origin ? { id: origin.id, content: origin.content, author: authorBrief(String(origin.author_id)) } : null
      })()
    : null
  return {
    id,
    authorId,
    author: authorBrief(authorId),
    content: String(row.content),
    topics: all<{ topic: string }>('SELECT topic FROM post_topics WHERE post_id = ?', id).map((t) => t.topic),
    bookId: row.book_id ?? null,
    book: bookBrief(row.book_id as string | null),
    quote: quote ? { ...quote, text: quoteText } : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    likes: Number(row.likes),
    reposts: Number(row.reposts),
    liked: viewer ? !!get('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?', id, viewer.id) : false,
    reposted: viewer ? !!get('SELECT 1 FROM posts WHERE repost_of = ? AND author_id = ? AND status = ?', id, viewer.id, 'visible') : false,
    repostOf,
    status: row.status,
  }
}

export function listPosts(opts: {
  topic?: string
  bookId?: string
  authorId?: string
  sort: 'hot' | 'new'
  limit: number
  offset: number
  viewer?: AuthUser | null
}) {
  const where = ["p.status = 'visible'"]
  const params: unknown[] = []
  if (opts.topic) {
    where.push('EXISTS (SELECT 1 FROM post_topics t WHERE t.post_id = p.id AND t.topic = ?)')
    params.push(opts.topic)
  }
  if (opts.bookId) {
    where.push('p.book_id = ?')
    params.push(opts.bookId)
  }
  if (opts.authorId) {
    where.push('p.author_id = ?')
    params.push(opts.authorId)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM posts p WHERE ${clause}`, ...params)
  const order = opts.sort === 'hot' ? 'p.likes DESC, p.created_at DESC' : 'p.created_at DESC'
  const rows = all<Record<string, unknown>>(
    `SELECT p.* FROM posts p WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  return { items: rows.map((r) => postDto(r, opts.viewer)), total }
}

export function getPost(id: string, viewer?: AuthUser | null) {
  const row = get<Record<string, unknown>>('SELECT * FROM posts WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  return postDto(row, viewer)
}

export function createPost(
  user: AuthUser,
  input: { content: string; topics?: string[]; bookId?: string; quote?: Record<string, unknown> },
) {
  const content = String(input.content ?? '').trim()
  if (!content) throw new HttpError(400, '动态内容不能为空', 'EMPTY_POST')
  if (content.length > 3000) throw new HttpError(400, '动态最多 3000 字', 'POST_TOO_LONG')
  if (levelOf(user.exp).level < 2) throw new HttpError(403, 'LV2 才能发布动态', 'LEVEL_TOO_LOW')
  if (input.bookId) assertBook(input.bookId)
  const now = nowIso()
  const id = uid('p')
  run(
    `INSERT INTO posts(id, author_id, content, book_id, quote, created_at, updated_at, likes, reposts, status)
     VALUES(?, ?, ?, ?, ?, ?, ?, 0, 0, 'visible')`,
    id,
    user.id,
    content,
    input.bookId ?? null,
    input.quote ? JSON.stringify(input.quote) : null,
    now,
    now,
  )
  for (const topic of [...new Set(input.topics ?? [])].slice(0, 5)) {
    const name = String(topic).trim().slice(0, 30)
    if (!name) continue
    run('INSERT OR IGNORE INTO topics(id, name, description, posts_count, heat) VALUES(?, ?, ?, 0, 60)', uid('t'), name, '')
    run('INSERT OR IGNORE INTO post_topics(post_id, topic) VALUES(?, ?)', id, name)
    run('UPDATE topics SET posts_count = posts_count + 1 WHERE name = ?', name)
  }
  const got = rewardDaily(user.id, 'post', '发布动态')
  const row = get<Record<string, unknown>>('SELECT * FROM posts WHERE id = ?', id)!
  return { ...postDto(row, user), expGained: got }
}

export function updatePost(user: AuthUser, id: string, patch: { content?: string; topics?: string[] }) {
  const row = get<{ author_id: string }>('SELECT author_id FROM posts WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限编辑该动态', 'FORBIDDEN')
  }
  if (patch.content !== undefined) {
    const content = String(patch.content).trim()
    if (!content) throw new HttpError(400, '动态内容不能为空', 'EMPTY_POST')
    run('UPDATE posts SET content = ?, updated_at = ? WHERE id = ?', content.slice(0, 3000), nowIso(), id)
  }
  if (patch.topics) {
    run('DELETE FROM post_topics WHERE post_id = ?', id)
    for (const topic of [...new Set(patch.topics)].slice(0, 5)) {
      run('INSERT OR IGNORE INTO post_topics(post_id, topic) VALUES(?, ?)', id, String(topic).slice(0, 30))
    }
  }
  return getPost(id, user)
}

export function deletePost(user: AuthUser, id: string) {
  const row = get<{ author_id: string }>('SELECT author_id FROM posts WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该动态', 'FORBIDDEN')
  }
  const topics = all<{ topic: string }>('SELECT topic FROM post_topics WHERE post_id = ?', id)
  run("UPDATE posts SET status = 'deleted', deleted_at = ? WHERE id = ?", nowIso(), id)
  for (const t of topics) {
    run('UPDATE topics SET posts_count = MAX(0, posts_count - 1) WHERE name = ?', t.topic)
  }
  return { deleted: true }
}

export function togglePostLike(user: AuthUser, id: string) {
  const row = get<{ author_id: string; content: string; likes: number }>(
    'SELECT author_id, content, likes FROM posts WHERE id = ? AND status = ?',
    id,
    'visible',
  )
  if (!row) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  const liked = !!get('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?', id, user.id)
  transaction(() => {
    if (liked) {
      run('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?', id, user.id)
      run('UPDATE posts SET likes = MAX(0, likes - 1) WHERE id = ?', id)
    } else {
      run('INSERT INTO post_likes(post_id, user_id, created_at) VALUES(?, ?, ?)', id, user.id, nowIso())
      run('UPDATE posts SET likes = likes + 1 WHERE id = ?', id)
    }
  })
  if (!liked) {
    rewardDaily(user.id, 'like', '点赞动态')
    notifyActor(user, row.author_id, {
      type: 'like',
      title: `${user.name} 赞了你的动态`,
      content: excerpt(row.content, 60),
      link: '/community',
    })
  }
  return { liked: !liked, likes: Number(row.likes) + (liked ? -1 : 1) }
}

export function repostPost(user: AuthUser, id: string, comment?: string) {
  const origin = get<Record<string, unknown>>('SELECT * FROM posts WHERE id = ? AND status = ?', id, 'visible')
  if (!origin) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  const now = nowIso()
  const newId = uid('p')
  const content = String(comment ?? '').trim() || '转发'
  run(
    `INSERT INTO posts(id, author_id, content, book_id, quote, created_at, updated_at, likes, reposts, repost_of, status)
     VALUES(?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'visible')`,
    newId,
    user.id,
    content.slice(0, 3000),
    origin.book_id ?? null,
    origin.quote ?? null,
    now,
    now,
    id,
  )
  const topics = all<{ topic: string }>('SELECT topic FROM post_topics WHERE post_id = ?', id)
  for (const t of topics) run('INSERT OR IGNORE INTO post_topics(post_id, topic) VALUES(?, ?)', newId, t.topic)
  run('UPDATE posts SET reposts = reposts + 1 WHERE id = ?', id)
  rewardDaily(user.id, 'share', '转发动态')
  notifyActor(user, String(origin.author_id), {
    type: 'mention',
    title: `${user.name} 转发了你的动态`,
    content: excerpt(content, 60),
    link: '/community',
  })
  return getPost(newId, user)
}

/* ───────────────────────── 书评 ───────────────────────── */

function reviewDto(row: Record<string, unknown>, viewer?: AuthUser | null, batch?: { authors: ReturnType<typeof authorBriefMap>; books: ReturnType<typeof bookBriefMap>; liked: Set<string>; replies: Map<string, number> }) {
  return {
    id: row.id,
    bookId: row.book_id,
    book: batch ? batch.books.get(String(row.book_id)) ?? null : bookBrief(String(row.book_id)),
    authorId: row.author_id,
    author: batch ? batch.authors.get(String(row.author_id))! : authorBrief(String(row.author_id)),
    title: row.title,
    content: row.content,
    rating: Number(row.rating),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    likes: Number(row.likes),
    liked: batch ? batch.liked.has(String(row.id)) : viewer ? !!get('SELECT 1 FROM review_likes WHERE review_id = ? AND user_id = ?', String(row.id), viewer.id) : false,
    replies: batch ? batch.replies.get(String(row.id)) ?? 0 : count("SELECT COUNT(*) AS n FROM comments WHERE target_type = 'review' AND target_id = ? AND status = 'visible'", String(row.id)),
  }
}

export function listReviews(opts: {
  bookId?: string
  authorId?: string
  sort: 'hot' | 'new' | 'rating'
  limit: number
  offset: number
  viewer?: AuthUser | null
}) {
  const where = ["r.status = 'visible'"]
  const params: unknown[] = []
  if (opts.bookId) {
    where.push('r.book_id = ?')
    params.push(opts.bookId)
  }
  if (opts.authorId) {
    where.push('r.author_id = ?')
    params.push(opts.authorId)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM reviews r WHERE ${clause}`, ...params)
  const order = opts.sort === 'rating' ? 'r.rating DESC, r.likes DESC' : opts.sort === 'new' ? 'r.created_at DESC' : 'r.likes DESC, r.created_at DESC'
  const rows = all<Record<string, unknown>>(
    `SELECT r.*,
      json_object('id', u.id, 'name', u.name, 'handle', u.handle, 'hue', u.hue, 'avatar_url', u.avatar_url, 'role', u.role, 'bio', u.bio, 'badges', u.badges, 'exp', u.exp) AS brief_author,
      json_object('id', b.id, 'title', b.title, 'author', b.author, 'author_id', b.author_id, 'category', b.category, 'hue', b.hue, 'cover_url', b.cover_url) AS brief_book
     FROM reviews r LEFT JOIN users u ON u.id = r.author_id LEFT JOIN books b ON b.id = r.book_id
     WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  const ids = rows.map((row) => String(row.id))
  const batch = {
    authors: authorBriefMap(rows.map((row) => String(row.author_id)), rows.map((row) => json<BriefAuthorRow>(row.brief_author, {} as BriefAuthorRow)).filter((row) => row.id)),
    books: bookBriefMap(rows.map((row) => String(row.book_id)), rows.map((row) => json<BookRow>(row.brief_book, {} as BookRow)).filter((row) => row.id)),
    liked: likedIdSet('review_likes', 'review_id', ids, opts.viewer?.id),
    replies: new Map(ids.length ? all<{ id: string; n: number }>(`SELECT target_id AS id, COUNT(*) AS n FROM comments WHERE target_type = 'review' AND status = 'visible' AND target_id IN (${ids.map(() => '?').join(',')}) GROUP BY target_id`, ...ids).map((row) => [row.id, Number(row.n)]) : []),
  }
  return { items: rows.map((row) => reviewDto(row, opts.viewer, batch)), total }
}

export function createReview(user: AuthUser, input: { bookId: string; title: string; content: string; rating: number }) {
  const book = assertBook(input.bookId)
  const rating = Math.round(Number(input.rating))
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, '评分需要在 1-5 之间', 'INVALID_RATING')
  }
  const content = String(input.content ?? '').trim()
  if (content.length < 10) throw new HttpError(400, '书评正文至少 10 个字', 'REVIEW_TOO_SHORT')
  if (content.length > 10_000) throw new HttpError(400, '书评最多 10000 字', 'REVIEW_TOO_LONG')
  const id = uid('rv')
  const now = nowIso()
  const title = String(input.title ?? '').trim().slice(0, 80) || '读后感'
  run(
    `INSERT INTO reviews(id, book_id, author_id, title, content, rating, created_at, updated_at, likes, status)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, 0, 'visible')`,
    id,
    input.bookId,
    user.id,
    title,
    content,
    rating,
    now,
    now,
  )
  run(
    `UPDATE books SET
      rating = ROUND(((rating * rating_count) + ?) / (rating_count + 1), 2),
      rating_count = rating_count + 1
     WHERE id = ?`,
    rating,
    input.bookId,
  )
  completeGrowth(user.id, 'author')
  const got = rewardDaily(user.id, 'post', '发布书评')
  notifyActor(user, book.author_id, {
    type: 'comment',
    title: `${user.name} 给《${book.title}》写了书评`,
    content: `「${title}」· ${rating} 星`,
    link: `/book/${book.id}`,
    bookId: book.id,
  })
  const row = get<Record<string, unknown>>('SELECT * FROM reviews WHERE id = ?', id)!
  return { ...reviewDto(row, user), expGained: got }
}

export function updateReview(user: AuthUser, id: string, patch: { title?: string; content?: string; rating?: number }) {
  const row = get<{ author_id: string; book_id: string }>('SELECT author_id, book_id FROM reviews WHERE id = ?', id)
  if (!row) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限编辑该书评', 'FORBIDDEN')
  }
  if (patch.title !== undefined) run('UPDATE reviews SET title = ?, updated_at = ? WHERE id = ?', String(patch.title).slice(0, 80), nowIso(), id)
  if (patch.content !== undefined) {
    const content = String(patch.content).trim()
    if (content.length < 10) throw new HttpError(400, '书评正文至少 10 个字', 'REVIEW_TOO_SHORT')
    run('UPDATE reviews SET content = ?, updated_at = ? WHERE id = ?', content, nowIso(), id)
  }
  if (patch.rating !== undefined) {
    const rating = Math.round(Number(patch.rating))
    if (rating < 1 || rating > 5) throw new HttpError(400, '评分需要在 1-5 之间', 'INVALID_RATING')
    run('UPDATE reviews SET rating = ?, updated_at = ? WHERE id = ?', rating, nowIso(), id)
  }
  return reviewDto(get<Record<string, unknown>>('SELECT * FROM reviews WHERE id = ?', id)!, user)
}

export function deleteReview(user: AuthUser, id: string) {
  const row = get<{ author_id: string }>('SELECT author_id FROM reviews WHERE id = ?', id)
  if (!row) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该书评', 'FORBIDDEN')
  }
  run("UPDATE reviews SET status = 'deleted', deleted_at = ? WHERE id = ?", nowIso(), id)
  return { deleted: true }
}

export function toggleReviewLike(user: AuthUser, id: string) {
  const row = get<{ author_id: string; content: string; likes: number }>(
    'SELECT author_id, content, likes FROM reviews WHERE id = ? AND status = ?',
    id,
    'visible',
  )
  if (!row) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
  const liked = !!get('SELECT 1 FROM review_likes WHERE review_id = ? AND user_id = ?', id, user.id)
  transaction(() => {
    if (liked) {
      run('DELETE FROM review_likes WHERE review_id = ? AND user_id = ?', id, user.id)
      run('UPDATE reviews SET likes = MAX(0, likes - 1) WHERE id = ?', id)
    } else {
      run('INSERT INTO review_likes(review_id, user_id, created_at) VALUES(?, ?, ?)', id, user.id, nowIso())
      run('UPDATE reviews SET likes = likes + 1 WHERE id = ?', id)
    }
  })
  if (!liked) {
    rewardDaily(user.id, 'like', '点赞书评')
    notifyActor(user, row.author_id, {
      type: 'like',
      title: `${user.name} 赞了你的书评`,
      content: excerpt(row.content, 60),
      link: '/community',
    })
  }
  return { liked: !liked, likes: Number(row.likes) + (liked ? -1 : 1) }
}

/* ───────────────────────── 书单 ───────────────────────── */

type ListBook = { id: string; title: string; author: string; category: string; hue: number; coverUrl: string | null; rating: number }

function booklistDto(row: Record<string, unknown>, viewer?: AuthUser | null, batch?: { authors: ReturnType<typeof authorBriefMap>; books: Map<string, ListBook[]>; liked: Set<string>; saved: Set<string> }) {
  const id = String(row.id)
  const books = batch ? batch.books.get(id) ?? [] : all<BookRow>(
    `SELECT b.* FROM booklist_items i JOIN books b ON b.id = i.book_id WHERE i.list_id = ? ORDER BY i.position`,
    id,
  ).map((b) => ({ id: b.id, title: b.title, author: b.author, category: b.category, hue: b.hue, coverUrl: b.cover_url, rating: b.rating }))
  return {
    id,
    title: row.title,
    description: row.description,
    creatorId: row.creator_id,
    creator: batch ? batch.authors.get(String(row.creator_id))! : authorBrief(String(row.creator_id)),
    bookIds: books.map((b) => b.id),
    books,
    likes: Number(row.likes),
    saves: Number(row.saves),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tags: jsonArray(row.tags),
    liked: batch ? batch.liked.has(id) : viewer ? !!get('SELECT 1 FROM booklist_likes WHERE list_id = ? AND user_id = ?', id, viewer.id) : false,
    saved: batch ? batch.saved.has(id) : viewer ? !!get('SELECT 1 FROM booklist_saves WHERE list_id = ? AND user_id = ?', id, viewer.id) : false,
  }
}

export function listBooklists(opts: { q?: string; tag?: string; creatorId?: string; sort: 'hot' | 'new' | 'saves'; limit: number; offset: number; viewer?: AuthUser | null }) {
  const where = ["l.status = 'visible'"]
  const params: unknown[] = []
  if (opts.q) {
    where.push('(l.title LIKE ? OR l.description LIKE ?)')
    params.push(`%${opts.q}%`, `%${opts.q}%`)
  }
  if (opts.tag) {
    where.push('l.tags LIKE ?')
    params.push(`%${opts.tag}%`)
  }
  if (opts.creatorId) {
    where.push('l.creator_id = ?')
    params.push(opts.creatorId)
  }
  const clause = where.join(' AND ')
  const total = count(`SELECT COUNT(*) AS n FROM booklists l WHERE ${clause}`, ...params)
  const order = opts.sort === 'new' ? 'l.created_at DESC' : opts.sort === 'saves' ? 'l.saves DESC' : 'l.likes DESC, l.saves DESC'
  const rows = all<Record<string, unknown>>(
    `SELECT l.*,
      json_object('id', u.id, 'name', u.name, 'handle', u.handle, 'hue', u.hue, 'avatar_url', u.avatar_url, 'role', u.role, 'bio', u.bio, 'badges', u.badges, 'exp', u.exp) AS brief_author,
      liked.list_id AS viewer_liked, saved.list_id AS viewer_saved
     FROM booklists l LEFT JOIN users u ON u.id = l.creator_id
     LEFT JOIN booklist_likes liked ON liked.list_id = l.id AND liked.user_id = ?
     LEFT JOIN booklist_saves saved ON saved.list_id = l.id AND saved.user_id = ?
     WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`,
    opts.viewer?.id ?? '', opts.viewer?.id ?? '',
    ...params,
    opts.limit,
    opts.offset,
  )
  const ids = rows.map((row) => String(row.id))
  const books = new Map<string, ListBook[]>()
  const entries = ids.length ? all<BookRow & { list_id: string }>(`SELECT b.*, i.list_id FROM booklist_items i JOIN books b ON b.id = i.book_id WHERE i.list_id IN (${ids.map(() => '?').join(',')}) ORDER BY i.position`, ...ids) : []
  for (const entry of entries) {
    const list = books.get(entry.list_id) ?? []
    list.push({ id: entry.id, title: entry.title, author: entry.author, category: entry.category, hue: entry.hue, coverUrl: entry.cover_url, rating: entry.rating })
    books.set(entry.list_id, list)
  }
  const batch = {
    authors: authorBriefMap(rows.map((row) => String(row.creator_id)), rows.map((row) => json<BriefAuthorRow>(row.brief_author, {} as BriefAuthorRow)).filter((row) => row.id)),
    books, liked: new Set(rows.filter((row) => row.viewer_liked).map((row) => String(row.id))), saved: new Set(rows.filter((row) => row.viewer_saved).map((row) => String(row.id))),
  }
  return { items: rows.map((row) => booklistDto(row, opts.viewer, batch)), total }
}

export function getBooklist(id: string, viewer?: AuthUser | null) {
  const row = get<Record<string, unknown>>('SELECT * FROM booklists WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  return booklistDto(row, viewer)
}

export function createBooklist(
  user: AuthUser,
  input: { title: string; description?: string; bookIds?: string[]; tags?: string[] },
) {
  const title = String(input.title ?? '').trim()
  if (title.length < 2) throw new HttpError(400, '书单标题至少 2 个字', 'INVALID_TITLE')
  const id = uid('bl')
  const now = nowIso()
  run(
    `INSERT INTO booklists(id, title, description, creator_id, likes, saves, created_at, updated_at, tags, status)
     VALUES(?, ?, ?, ?, 0, 0, ?, ?, ?, 'visible')`,
    id,
    title.slice(0, 60),
    String(input.description ?? '').slice(0, 500),
    user.id,
    now,
    now,
    JSON.stringify((input.tags ?? []).slice(0, 8).map((t) => String(t).slice(0, 20))),
  )
  const ids = [...new Set(input.bookIds ?? [])].slice(0, 100)
  ids.forEach((bookId, i) => {
    assertBook(bookId)
    run('INSERT OR IGNORE INTO booklist_items(list_id, book_id, position) VALUES(?, ?, ?)', id, bookId, i)
  })
  completeGrowth(user.id, 'list')
  return getBooklist(id, user)
}

export function updateBooklist(
  user: AuthUser,
  id: string,
  patch: { title?: string; description?: string; tags?: string[] },
) {
  const row = get<{ creator_id: string }>('SELECT creator_id FROM booklists WHERE id = ?', id)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限编辑该书单', 'FORBIDDEN')
  }
  if (patch.title !== undefined) run('UPDATE booklists SET title = ?, updated_at = ? WHERE id = ?', String(patch.title).slice(0, 60), nowIso(), id)
  if (patch.description !== undefined) run('UPDATE booklists SET description = ?, updated_at = ? WHERE id = ?', String(patch.description).slice(0, 500), nowIso(), id)
  if (patch.tags !== undefined) run('UPDATE booklists SET tags = ?, updated_at = ? WHERE id = ?', JSON.stringify(patch.tags.slice(0, 8)), nowIso(), id)
  return getBooklist(id, user)
}

export function deleteBooklist(user: AuthUser, id: string) {
  const row = get<{ creator_id: string }>('SELECT creator_id FROM booklists WHERE id = ?', id)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该书单', 'FORBIDDEN')
  }
  run("UPDATE booklists SET status = 'deleted' WHERE id = ?", id)
  return { deleted: true }
}

export function toggleBooklistLike(user: AuthUser, id: string) {
  const row = get<{ likes: number; creator_id: string; title: string }>('SELECT likes, creator_id, title FROM booklists WHERE id = ?', id)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  const liked = !!get('SELECT 1 FROM booklist_likes WHERE list_id = ? AND user_id = ?', id, user.id)
  transaction(() => {
    if (liked) {
      run('DELETE FROM booklist_likes WHERE list_id = ? AND user_id = ?', id, user.id)
      run('UPDATE booklists SET likes = MAX(0, likes - 1) WHERE id = ?', id)
    } else {
      run('INSERT INTO booklist_likes(list_id, user_id, created_at) VALUES(?, ?, ?)', id, user.id, nowIso())
      run('UPDATE booklists SET likes = likes + 1 WHERE id = ?', id)
    }
  })
  if (!liked) {
    rewardDaily(user.id, 'like', '点赞书单')
    notifyActor(user, row.creator_id, {
      type: 'like',
      title: `${user.name} 赞了你的书单「${row.title}」`,
      content: '你的选书品味被认可了。',
      link: '/community?tab=lists',
    })
  }
  return { liked: !liked, likes: Number(row.likes) + (liked ? -1 : 1) }
}

export function toggleBooklistSave(user: AuthUser, id: string) {
  const row = get<{ saves: number; creator_id: string; title: string }>('SELECT saves, creator_id, title FROM booklists WHERE id = ?', id)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  const saved = !!get('SELECT 1 FROM booklist_saves WHERE list_id = ? AND user_id = ?', id, user.id)
  transaction(() => {
    if (saved) {
      run('DELETE FROM booklist_saves WHERE list_id = ? AND user_id = ?', id, user.id)
      run('UPDATE booklists SET saves = MAX(0, saves - 1) WHERE id = ?', id)
    } else {
      run('INSERT INTO booklist_saves(list_id, user_id, created_at) VALUES(?, ?, ?)', id, user.id, nowIso())
      run('UPDATE booklists SET saves = saves + 1 WHERE id = ?', id)
    }
  })
  if (!saved) {
    notifyActor(user, row.creator_id, {
      type: 'like',
      title: `${user.name} 收藏了你的书单「${row.title}」`,
      content: '好内容值得被反复打开。',
      link: '/community?tab=lists',
    })
  }
  return { saved: !saved, saves: Number(row.saves) + (saved ? -1 : 1) }
}

export function addBookToList(user: AuthUser, listId: string, bookId: string) {
  const row = get<{ creator_id: string }>('SELECT creator_id FROM booklists WHERE id = ?', listId)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id) throw new HttpError(403, '只能编辑自己的书单', 'FORBIDDEN')
  assertBook(bookId)
  const pos = Number(get<{ n: number }>('SELECT COUNT(*) AS n FROM booklist_items WHERE list_id = ?', listId)?.n ?? 0)
  run('INSERT OR IGNORE INTO booklist_items(list_id, book_id, position) VALUES(?, ?, ?)', listId, bookId, pos)
  return getBooklist(listId, user)
}

export function removeBookFromList(user: AuthUser, listId: string, bookId: string) {
  const row = get<{ creator_id: string }>('SELECT creator_id FROM booklists WHERE id = ?', listId)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id) throw new HttpError(403, '只能编辑自己的书单', 'FORBIDDEN')
  run('DELETE FROM booklist_items WHERE list_id = ? AND book_id = ?', listId, bookId)
  return getBooklist(listId, user)
}

/* ───────────────────────── 弹幕 ───────────────────────── */

export function listDanmaku(chapterId: string, limit = 300) {
  assertChapter(chapterId)
  return all<{ id: string; para_index: number; text: string; color: string | null; author_id: string; created_at: string }>(
    "SELECT id, para_index, text, color, author_id, created_at FROM danmaku WHERE chapter_id = ? AND status = 'visible' ORDER BY created_at DESC LIMIT ?",
    chapterId,
    limit,
  ).map((d) => ({
    id: d.id,
    paraIndex: Number(d.para_index),
    text: d.text,
    color: d.color,
    authorId: d.author_id,
    createdAt: d.created_at,
  }))
}

export function createDanmaku(user: AuthUser, chapterId: string, paraIndex: number, text: string, color?: string) {
  const chapter = assertChapter(chapterId)
  const value = String(text ?? '').trim()
  if (!value) throw new HttpError(400, '弹幕不能为空', 'EMPTY_DANMAKU')
  if (value.length > 50) throw new HttpError(400, '弹幕最多 50 个字', 'DANMAKU_TOO_LONG')
  const max = Number(get<{ n: number }>('SELECT COUNT(*) AS n FROM paragraphs WHERE chapter_id = ?', chapterId)?.n ?? 0)
  const index = Math.max(0, Math.min(max - 1, Math.round(Number(paraIndex) || 0)))
  const id = uid('dm')
  run(
    'INSERT INTO danmaku(id, chapter_id, para_index, text, color, author_id, created_at, status) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    chapter.id,
    index,
    value,
    color ?? null,
    user.id,
    nowIso(),
    'visible',
  )
  return { id, chapterId, paraIndex: index, text: value, color: color ?? null, authorId: user.id, createdAt: nowIso() }
}

/* ───────────────────────── 章节评价 ───────────────────────── */

export function rateChapter(user: AuthUser, chapterId: string, value: string) {
  if (!['good', 'normal', 'bad'].includes(value)) throw new HttpError(400, '评价类型不正确', 'INVALID_RATING')
  assertChapter(chapterId)
  const existing = get<{ value: string }>('SELECT value FROM chapter_rating_votes WHERE chapter_id = ? AND user_id = ?', chapterId, user.id)
  transaction(() => {
    run('INSERT OR IGNORE INTO chapter_ratings(chapter_id) VALUES(?)', chapterId)
    if (existing) {
      if (existing.value === value) {
        run(`UPDATE chapter_ratings SET ${existing.value} = MAX(0, ${existing.value} - 1) WHERE chapter_id = ?`, chapterId)
        run('DELETE FROM chapter_rating_votes WHERE chapter_id = ? AND user_id = ?', chapterId, user.id)
      } else {
        run(`UPDATE chapter_ratings SET ${existing.value} = MAX(0, ${existing.value} - 1), ${value} = ${value} + 1 WHERE chapter_id = ?`, chapterId)
        run('UPDATE chapter_rating_votes SET value = ?, created_at = ? WHERE chapter_id = ? AND user_id = ?', value, nowIso(), chapterId, user.id)
      }
    } else {
      run(`UPDATE chapter_ratings SET ${value} = ${value} + 1 WHERE chapter_id = ?`, chapterId)
      run('INSERT INTO chapter_rating_votes(chapter_id, user_id, value, created_at) VALUES(?, ?, ?, ?)', chapterId, user.id, value, nowIso())
    }
  })
  const rating = get<{ good: number; normal: number; bad: number }>('SELECT good, normal, bad FROM chapter_ratings WHERE chapter_id = ?', chapterId)
  const mine = get<{ value: string }>('SELECT value FROM chapter_rating_votes WHERE chapter_id = ? AND user_id = ?', chapterId, user.id)
  return { ...rating, mine: mine?.value ?? null }
}

/* ───────────────────────── 举报 ───────────────────────── */

export function createReport(user: AuthUser, input: { targetType: string; targetId: string; reason: string; detail?: string }) {
  if (!['post', 'comment', 'review', 'book', 'user'].includes(input.targetType)) {
    throw new HttpError(400, '举报对象类型不正确', 'INVALID_TARGET_TYPE')
  }
  const id = uid('rp')
  run(
    'INSERT INTO reports(id, reporter_id, target_type, target_id, reason, detail, status, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    user.id,
    input.targetType,
    input.targetId,
    String(input.reason).slice(0, 100),
    String(input.detail ?? '').slice(0, 1000),
    'pending',
    nowIso(),
  )
  return { id, status: 'pending' }
}

/* ───────────────────────── 章节发布配套（创作中心） ───────────────────────── */

export function publishChapter(
  user: AuthUser,
  bookId: string,
  input: { title: string; content: string; index?: number; requestId?: string },
) {
  const book = assertBook(bookId)
  if (book.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '只能给自己的作品发布章节', 'FORBIDDEN')
  }
  if (book.visibility === 'deleted') throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const { requestId } = input
  if (requestId !== undefined && !/^[\w-]{8,80}$/.test(requestId)) {
    throw new HttpError(400, '发布请求编号无效', 'INVALID_REQUEST_ID')
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([bookId, input.title, input.content, input.index])).digest('hex')
  if (requestId) {
    const receipt = get<{ fingerprint: string; chapter_id: string }>(
      'SELECT fingerprint, chapter_id FROM publication_receipts WHERE user_id = ? AND request_id = ?', user.id, requestId,
    )
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) throw new HttpError(409, '发布内容与原请求不一致', 'PUBLICATION_CONFLICT')
      return { chapter: getChapter(receipt.chapter_id, user).chapter, replayed: true }
    }
  }
  const paragraphs = splitParagraphs(String(input.content ?? ''))
  const contentMessage = chapterContentError(String(input.content ?? ''))
  if (contentMessage) throw new HttpError(400, contentMessage, 'EMPTY_CHAPTER')
  const maxIndex = Number(
    get<{ n: number }>('SELECT COALESCE(MAX(chapter_index), -1) AS n FROM chapters WHERE book_id = ?', bookId)?.n ?? -1,
  )
  const index = input.index !== undefined ? Math.max(0, Math.round(input.index)) : maxIndex + 1
  const existing = get<{ id: string }>('SELECT id FROM chapters WHERE book_id = ? AND chapter_index = ?', bookId, index)
  if (existing) throw new HttpError(409, '该序号已有章节', 'CHAPTER_INDEX_TAKEN', { chapterId: existing.id })
  const id = `${bookId}-u${uid('x').slice(-10)}`
  const now = nowIso()
  const wordCount = paragraphs.join('').replace(/\s+/g, '').length
  transaction(() => {
    run(
      `INSERT INTO chapters(id, book_id, chapter_index, title, word_count, published_at, updated_at, is_demo, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, 0, 'published')`,
      id,
      bookId,
      index,
      String(input.title ?? '').trim().slice(0, 80) || `第 ${index + 1} 章`,
      wordCount,
      now,
      now,
    )
    paragraphs.forEach((content, i) => {
      run('INSERT INTO paragraphs(chapter_id, para_index, content) VALUES(?, ?, ?)', id, i, content)
    })
    run(
      'UPDATE books SET chapters_count = chapters_count + 1, word_count = ROUND(word_count + ?, 2), updated_at = ? WHERE id = ?',
      wordCount / 10_000,
      now,
      bookId,
    )
    if (requestId) {
      run('INSERT INTO publication_receipts(user_id, request_id, fingerprint, chapter_id) VALUES (?, ?, ?, ?)',
        user.id, requestId, fingerprint, id)
    }
    run('DELETE FROM drafts WHERE user_id = ? AND book_id = ? AND title = ? AND content = ?', user.id, bookId, input.title, input.content)
  })
  completeGrowth(user.id, 'publish')
  awardExp(user.id, '发布章节', 10)
  // 通知收藏者与关注者
  const followers = all<{ user_id: string }>(
    'SELECT user_id FROM shelf_items WHERE book_id = ? UNION SELECT follower_id FROM follows WHERE following_id = ?',
    bookId,
    book.author_id,
  )
  for (const f of followers) {
    if (f.user_id === user.id) continue
    notifyActor(user, f.user_id, {
      type: 'update',
      title: `《${book.title}》更新了`,
      content: `第 ${index + 1} 章 · ${String(input.title ?? '').trim() || '无题'}`,
      link: `/read/${bookId}/${id}`,
      bookId,
    })
  }
  return { chapter: { id, bookId, index, title: input.title, paragraphs, wordCount, publishedAt: now, isDemo: false } }
}

/* ───────────────────────── 主题 ───────────────────────── */

export function listTopics() {
  return all<{ id: string; name: string; description: string; posts_count: number; heat: number }>(
    'SELECT * FROM topics ORDER BY heat DESC, posts_count DESC',
  ).map((t) => ({ id: t.id, name: t.name, desc: t.description, posts: Number(t.posts_count), heat: Number(t.heat) }))
}

export function topicDetail(name: string) {
  const row = get<{ id: string; name: string; description: string; posts_count: number; heat: number }>(
    'SELECT * FROM topics WHERE name = ? OR id = ?',
    name,
    name,
  )
  if (!row) throw new HttpError(404, '话题不存在', 'TOPIC_NOT_FOUND')
  return {
    id: row.id,
    name: row.name,
    desc: row.description,
    posts: Number(row.posts_count),
    heat: Number(row.heat),
    latest: all<{ id: string; content: string; created_at: string; author_id: string }>(
      `SELECT p.id, p.content, p.created_at, p.author_id FROM posts p
       JOIN post_topics t ON t.post_id = p.id
       WHERE t.topic = ? AND p.status = 'visible' ORDER BY p.created_at DESC LIMIT 20`,
      row.name,
    ).map((p) => ({ id: p.id, content: p.content, createdAt: p.created_at, author: authorBrief(p.author_id) })),
  }
}

/** 供搜索等模块复用 */
export { postDto, reviewDto }
