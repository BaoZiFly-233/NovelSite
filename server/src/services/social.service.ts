import { createHash } from 'node:crypto'
import { afterCommit, all, count, get, json, run, transaction } from '../db/client.ts'
import { checkPublication, recordPublication } from './publication.service.ts'
import { arrangeIllustrations, writeChapterArt } from './illustration.service.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'
import { HttpError } from '../lib/http.ts'
import { excerpt, jsonArray, nowIso, splitParagraphs, uid } from '../lib/utils.ts'
import { accountRole, type AuthUser, type BookRow, type ChapterRow, type CommentRow } from '../types.ts'
import { assertBook, assertChapter, coverThumbUrl, getChapter } from './catalog.service.ts'
import { awardExp, completeGrowth, levelOf, rewardDaily } from './level.service.ts'
import { emitNotificationBatch, notifyActor, pushNotifications, type PreparedNotification, type PushInput } from './notification.service.ts'
import { logger } from '../lib/logger.ts'
import { chapterContentError } from '../../../shared/contracts/content-rules.ts'
import { attachMedia, parseMedia } from './comment-media.service.ts'
import { emailRequired, hasVerifiedEmail } from './email.service.ts'
import { circleSearchLimit, circleTopics, replyPreviewSize, stickerSlot, type CommentMedia, type CircleDiscussion, type DiscussionPage } from '../../../shared/contracts/comment.ts'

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
  return new Map(rows.map((row) => [row.id, { id: row.id, title: row.title, author: row.author, authorId: row.author_id, category: row.category, hue: row.hue, coverUrl: row.cover_url, coverThumbUrl: coverThumbUrl(row.cover_url) }]))
}

function likedIdSet(table: 'comment_likes' | 'post_likes' | 'review_likes' | 'booklist_likes' | 'booklist_saves', column: 'comment_id' | 'post_id' | 'review_id' | 'list_id', ids: string[], viewerId?: string) {
  if (!viewerId || !ids.length) return new Set<string>()
  return new Set(all<{ id: string }>(`SELECT ${column} AS id FROM ${table} WHERE user_id = ? AND ${column} IN (${ids.map(() => '?').join(',')})`, viewerId, ...ids).map((row) => row.id))
}

function bookBrief(id: string | null) {
  if (!id) return null
  const row = get<BookRow>("SELECT id, title, author, author_id, category, hue, cover_url FROM books WHERE id = ? AND visibility = 'public'", id)
  return row ? { id: row.id, title: row.title, author: row.author, authorId: row.author_id, category: row.category, hue: row.hue, coverUrl: row.cover_url, coverThumbUrl: coverThumbUrl(row.cover_url) } : null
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
  media?: CommentMedia[]
  pinned?: boolean
  originalParagraph?: number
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

const mediaColumn = `(SELECT json_group_array(json_object('url', m.url, 'kind', m.kind) ORDER BY m.position) FROM all_comment_media m WHERE m.comment_id = c.id) AS media_json`

function commentDtos(rows: (CommentRow & { is_pinned?: number; media_json?: string })[], viewer?: AuthUser | null) {
  const authors = authorBriefMap(rows.map((row) => row.author_id))
  const liked = likedIdSet('comment_likes', 'comment_id', rows.map((row) => row.id), viewer?.id)
  const ids = rows.filter(row => row.target_type === 'paragraph' && row.is_pinned === undefined).map(row => row.id)
  const pinned = new Set(ids.length ? all<{ comment_id: string }>(`SELECT comment_id FROM paragraph_comment_pins WHERE comment_id IN (${ids.map(() => '?').join(',')})`, ...ids).map(row => row.comment_id) : [])
  return rows.map((row): CommentDto => ({
    ...commentDto(row, viewer, liked.has(row.id), authors.get(row.author_id)!),
    media: row.media_json && row.media_json !== '[]' ? JSON.parse(row.media_json) : undefined,
    pinned: Boolean(row.is_pinned) || pinned.has(row.id),
  }))
}

function targetExists(targetType: string, targetId: string, chapterId?: string, paraIndex?: number, chapterVersion?: unknown) {
  if (targetType === 'post') {
    const p = get('SELECT 1 FROM posts WHERE id = ? AND status = ?', targetId, 'visible')
    if (!p) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
    return { bookId: null as string | null, chapterId: null as string | null, paraIndex: null as number | null, ownerId: get<{ author_id: string }>('SELECT author_id FROM posts WHERE id = ?', targetId)?.author_id }
  }
  if (targetType === 'review') {
    const r = get<{ author_id: string; book_id: string }>("SELECT r.author_id,r.book_id FROM reviews r JOIN books b ON b.id=r.book_id WHERE r.id=? AND r.status='visible' AND b.visibility='public'", targetId)
    if (!r) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
    return { bookId: r.book_id, chapterId: null, paraIndex: null, ownerId: r.author_id }
  }
  if (targetType === 'chapter') {
    const cid = chapterId ?? targetId
    const c = get<ChapterRow>('SELECT * FROM chapters WHERE id = ? AND status = ?', cid, 'published')
    if (!c) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    const b = get<BookRow>("SELECT * FROM books WHERE id=? AND visibility='public'", c.book_id)
    if (!b) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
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
    if (chapterVersion !== undefined && chapterVersion !== c.updated_at) throw new HttpError(409, '正文已修订，请刷新并核对段落后再发送，草稿已保留', 'PARAGRAPH_CHANGED')
    const para = get('SELECT 1 FROM paragraphs WHERE chapter_id = ? AND para_index = ?', cid, index)
    if (!para) throw new HttpError(404, '段落不存在', 'PARAGRAPH_NOT_FOUND')
    const b = get<BookRow>("SELECT * FROM books WHERE id=? AND visibility='public'", c.book_id)
    if (!b) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    return { bookId: c.book_id, chapterId: c.id, paraIndex: index, ownerId: b?.author_id }
  }
  throw new HttpError(400, '不支持的评论目标类型', 'INVALID_TARGET_TYPE')
}

type DiscussionRow = CommentRow & { reply_count: number; media_json: string; original_index: number | null }

const discussionColumns = `c.*, ${mediaColumn},
  (SELECT original_index FROM detached_paragraph_comments WHERE comment_id = c.id) AS original_index,
  (SELECT COUNT(*) FROM comments child WHERE child.target_type = c.target_type AND child.target_id = c.target_id
    AND child.reply_to_id = c.id AND child.status = 'visible') AS reply_count`

export function discussionPage(targetType: string, targetId: string, viewer: AuthUser | null | undefined, options: {
  parent?: string; focus?: string; sort: 'new' | 'hot'; limit: number; offset: number
}): DiscussionPage<CommentDto> {
  const target = targetExists(targetType, targetId)
  if (target.bookId && !get(`SELECT 1 FROM books WHERE id = ? AND (visibility = 'public' OR author_id = ? OR ? = 'admin')`, target.bookId, viewer?.id ?? '', viewer?.role ?? '')) {
    throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  }
  const { parent, focus, limit, offset } = options
  const scope = `c.target_type = ? AND c.target_id = ? AND c.status = 'visible'`
  const context = parent || (offset === 0 && focus)
  const ancestors = context ? all<DiscussionRow>(`WITH RECURSIVE chain(id, parent, depth) AS (
    SELECT c.id, c.reply_to_id, 1 FROM comments c WHERE c.id = ? AND ${scope}
    UNION ALL SELECT c.id, c.reply_to_id, chain.depth + 1 FROM comments c JOIN chain ON c.id = chain.parent
    WHERE ${scope} AND chain.depth < 64
  ) SELECT ${discussionColumns} FROM chain JOIN comments c ON chain.id = c.id ORDER BY chain.depth DESC`,
  context, targetType, targetId, targetType, targetId) : []
  const complete = ancestors.length > 0 && ancestors[0].reply_to_id == null
  if (parent && !complete) throw new HttpError(404, '回复目标不存在', 'REPLY_TARGET_NOT_FOUND')
  const path = !parent && complete ? ancestors : []
  const order = parent ? 'c.created_at, c.id' : [
    targetType === 'paragraph' && 'EXISTS(SELECT 1 FROM paragraph_comment_pins pin WHERE pin.comment_id = c.id) DESC',
    options.sort === 'hot' && 'c.likes DESC', 'c.created_at DESC', 'c.id DESC',
  ].filter(Boolean).join(', ')
  const items = all<DiscussionRow>(`SELECT ${discussionColumns} FROM comments c WHERE ${scope}
    AND ${parent ? 'c.reply_to_id = ?' : 'c.reply_to_id IS NULL'} ORDER BY ${order} LIMIT ? OFFSET ?`,
  targetType, targetId, ...(parent ? [parent] : []), limit + 1, offset)
  const hasMore = items.length > limit
  if (hasMore) items.pop()
  const previews: DiscussionRow[] = []
  let frontier = items.filter(item => item.reply_count > 0)
  const budget = items.length * replyPreviewSize + 32
  for (let depth = 0; depth < 6 && frontier.length && previews.length < budget; depth++) {
    const batch = all<DiscussionRow>(`SELECT ${discussionColumns} FROM json_each(?) parent
      CROSS JOIN comments c ON c.id IN (SELECT reply.id FROM comments reply WHERE reply.target_type = ? AND reply.target_id = ?
        AND reply.status = 'visible' AND reply.reply_to_id = parent.value ORDER BY reply.created_at, reply.id LIMIT ?)
      ORDER BY parent.key, c.created_at, c.id LIMIT ?`, JSON.stringify(frontier.map(row => row.id)), targetType, targetId,
    replyPreviewSize, budget - previews.length)
    previews.push(...batch)
    frontier = batch.filter(item => item.reply_count > 0)
  }
  const rows = [...items, ...previews, ...path]
  const result = commentDtos(rows, viewer).map((item, index) => ({ ...item, replyCount: rows[index].reply_count, originalParagraph: rows[index].original_index ?? undefined }))
  const total = parent ? ancestors[ancestors.length - 1].reply_count : count(`SELECT COUNT(*) AS n FROM comments c WHERE ${scope}`, targetType, targetId)
  return { items: result.slice(0, items.length), previews: result.slice(items.length, items.length + previews.length), path: result.slice(items.length + previews.length), total, hasMore }
}

function visibleTargetClause(targetType: string): string | null {
  if (targetType === 'post') return "EXISTS(SELECT 1 FROM posts pt WHERE pt.id = c.target_id AND pt.status = 'visible')"
  if (targetType === 'review') return "EXISTS(SELECT 1 FROM reviews rv JOIN books bk ON bk.id = rv.book_id WHERE rv.id = c.target_id AND rv.status = 'visible' AND bk.visibility = 'public')"
  if (targetType === 'chapter') return "EXISTS(SELECT 1 FROM chapters ch JOIN books bk ON bk.id = ch.book_id WHERE ch.id = c.target_id AND ch.status = 'published' AND bk.visibility = 'public')"
  if (targetType === 'paragraph') return "EXISTS(SELECT 1 FROM chapters ch JOIN books bk ON bk.id = ch.book_id WHERE ch.id = c.chapter_id AND ch.status = 'published' AND bk.visibility = 'public')"
  return null
}

const visibleCommentParentClause = `(
  (c.target_type = 'post' AND EXISTS(SELECT 1 FROM posts pt WHERE pt.id = c.target_id AND pt.status = 'visible'))
  OR (c.target_type = 'review' AND EXISTS(SELECT 1 FROM reviews rv JOIN books bk ON bk.id = rv.book_id WHERE rv.id = c.target_id AND rv.status = 'visible' AND bk.visibility = 'public'))
  OR (c.target_type = 'chapter' AND EXISTS(SELECT 1 FROM chapters ch JOIN books bk ON bk.id = ch.book_id WHERE ch.id = c.target_id AND ch.status = 'published' AND bk.visibility = 'public'))
  OR (c.target_type = 'paragraph' AND EXISTS(SELECT 1 FROM chapters ch JOIN books bk ON bk.id = ch.book_id WHERE ch.id = c.chapter_id AND ch.status = 'published' AND bk.visibility = 'public'))
)`

export function listComments(
  targetType: string,
  targetId: string,
  viewer: AuthUser | null | undefined,
  opts: { sort: 'hot' | 'new'; limit: number; offset: number; flat?: boolean },
) {
  const targetClause = visibleTargetClause(targetType)
  if (!targetClause) return { items: [], total: 0, replyTotal: 0 }
  const pinOrder = targetType === 'paragraph' ? 'EXISTS(SELECT 1 FROM paragraph_comment_pins p WHERE p.comment_id = c.id) DESC, ' : ''
  const order = pinOrder + (opts.sort === 'hot' ? 'c.likes DESC, ' : '') + 'c.created_at DESC, c.id DESC'
  if (opts.flat) {
    const total = count(
      `SELECT COUNT(*) AS n FROM comments c WHERE c.target_type = ? AND c.target_id = ? AND c.status = ? AND ${targetClause}`,
      targetType,
      targetId,
      'visible',
    )
    const rows = all<CommentRow>(
      `SELECT c.*, ${mediaColumn} FROM comments c WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'visible' AND ${targetClause}
       ORDER BY ${order} LIMIT ? OFFSET ?`,
      targetType,
      targetId,
      opts.limit,
      opts.offset,
    )
    return { items: commentDtos(rows, viewer), total }
  }
  const roots = all<CommentRow & { root_total: number }>(
    `SELECT c.*, ${mediaColumn}, COUNT(*) OVER() AS root_total FROM comments c
     WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'visible' AND c.reply_to_id IS NULL AND ${targetClause}
     ORDER BY ${order} LIMIT ? OFFSET ?`,
    targetType,
    targetId,
    opts.limit,
    opts.offset,
  )
  const total = roots[0]?.root_total ?? count(`SELECT COUNT(*) AS n FROM comments c WHERE c.target_type = ? AND c.target_id = ? AND c.status = 'visible' AND c.reply_to_id IS NULL AND ${targetClause}`, targetType, targetId)
  const ids = roots.map((r) => r.id)
  const replies = ids.length
    ? all<CommentRow>(
        `WITH RECURSIVE branch(id) AS (
           SELECT id FROM comments WHERE status = 'visible' AND target_type = ? AND target_id = ? AND reply_to_id IN (${ids.map(() => '?').join(',')})
           UNION ALL SELECT c.id FROM comments c JOIN branch ON c.reply_to_id = branch.id
           WHERE c.status = 'visible' AND c.target_type = ? AND c.target_id = ?
         ) SELECT c.*, ${mediaColumn} FROM branch JOIN comments c ON c.id = branch.id ORDER BY c.created_at, c.id`,
        targetType, targetId, ...ids, targetType, targetId,
      )
    : []
  const dtos = new Map(commentDtos([...roots, ...replies], viewer).map((item) => [item.id, item]))
  for (const reply of replies) {
    const parent = dtos.get(reply.reply_to_id!)!
    parent.replies ??= []
    parent.replies.push(dtos.get(reply.id)!)
  }
  return {
    items: roots.map(row => ({ replies: [], ...dtos.get(row.id)! })),
    total,
    replyTotal: replies.length,
  }
}

export interface CreateCommentInput {
  topic?: unknown
  targetType: string
  targetId: string
  content: string
  replyToId?: string
  replyToUserId?: string
  media?: unknown
  requestId?: unknown
  chapterVersion?: unknown
  bookId?: string
  chapterId?: string
  paraIndex?: number
}

function commentLink(row: CommentRow) {
  const focus = `comment=${encodeURIComponent(row.id)}`
  if (row.book_id && row.chapter_id) return `/read/${row.book_id}/${row.chapter_id}?${row.para_index == null ? '' : `p=${row.para_index}&`}${focus}`
  if (row.target_type === 'review') return `/book/${row.book_id}?review=${encodeURIComponent(row.target_id)}&${focus}`
  return '/community'
}

function commentBody(targetType: string, text: unknown, attachments: unknown) {
  const content = String(text ?? '').trim()
  const media = parseMedia(attachments, targetType, content)
  if (!content && !media.length) throw new HttpError(400, '评论不能为空', 'EMPTY_COMMENT')
  if (content.length > 1000) throw new HttpError(400, '评论最多 1000 字', 'COMMENT_TOO_LONG')
  return { content, media }
}

export function circleDiscussions(topic: string | undefined, offset: number, limit: number, q = '') {
  const keyword = q.trim()
  if (keyword.length > circleSearchLimit) throw new HttpError(400, `搜索词最多 ${circleSearchLimit} 字`, 'INVALID_CIRCLE_QUERY')
  let clause = `FROM circle_comments share JOIN comments c ON share.comment_id = c.id
    JOIN chapters chapter ON chapter.id = c.chapter_id JOIN books book ON book.id = chapter.book_id
    JOIN users author ON author.id = c.author_id
    WHERE book.visibility = 'public' AND chapter.status = 'published' AND c.status = 'visible'
    AND author.status = 'active' AND c.target_type = 'chapter' AND c.reply_to_id IS NULL ${topic ? 'AND share.topic = ?' : ''}`
  const values = topic ? [topic] : []
  if (keyword) {
    const fields = ['book.title', 'chapter.title', 'c.content']
    clause += ' AND (' + fields.map(field => `instr(lower(${field}), lower(?)) > 0`).join(' OR ') + ')'
    values.push(...fields.map(() => keyword))
  }
  const items = all<CircleDiscussion>(`SELECT c.id, share.topic, c.created_at AS createdAt, author.name,
    book.id AS bookId, book.title, book.author_id AS ownerId, chapter.id AS chapterId, chapter.title AS chapterTitle, c.content
    ${clause} ORDER BY share.created_at DESC, share.comment_id LIMIT ? OFFSET ?`, ...values, limit, offset)
  return { items: items.map(item => ({ ...item, content: item.content.replaceAll(stickerSlot, '[表情]') || '[图片]' })),
    total: count(`SELECT COUNT(*) AS n ${clause}`, ...values) }
}

export function createComment(user: AuthUser, input: CreateCommentInput): CommentDto {
  if (emailRequired && user.role === 'reader' && !hasVerifiedEmail(user.id)) {
    throw new HttpError(403, '请先在设置的账号安全中验证邮箱，再发表评论', 'EMAIL_VERIFICATION_REQUIRED')
  }
  const { content, media } = commentBody(input.targetType, input.content, input.media)
  const target = targetExists(input.targetType, input.targetId, input.chapterId, input.paraIndex, input.chapterVersion)
  const targetId = input.targetType === 'paragraph' ? `${target.chapterId}:${target.paraIndex}` : target.chapterId ?? input.targetId
  const requestId = input.requestId
  const topic = input.topic
  if (topic !== undefined && (input.targetType !== 'chapter' || input.replyToId || !circleTopics.some(value => value === topic))) {
    throw new HttpError(400, '只有章评主评论可选择公开话题', 'INVALID_TOPIC')
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([input.targetType, targetId, input.replyToId, content, media, ...(topic ? [topic] : [])])).digest('hex')
  if (requestId !== undefined) {
    if (typeof requestId !== 'string' || !/^[\w-]{8,80}$/.test(requestId)) throw new HttpError(400, '提交编号无效', 'INVALID_REQUEST_ID')
    const prior = get<CommentRow & { fingerprint: string }>(`SELECT c.*, ${mediaColumn}, s.fingerprint FROM comment_submissions s JOIN comments c ON s.comment_id = c.id WHERE s.user_id = ? AND s.request_id = ?`, user.id, requestId)
    if (prior) {
      if (prior.status !== 'visible' || prior.fingerprint !== fingerprint) throw new HttpError(409, '提交编号已使用', 'COMMENT_CONFLICT')
      return commentDtos([prior], user)[0]!
    }
  }
  let replyAuthor: string | null = null
  if (input.replyToId) {
    const parent = get<CommentRow>('SELECT * FROM comments WHERE id = ? AND status = ?', input.replyToId, 'visible')
    if (!parent || parent.target_type !== input.targetType || parent.target_id !== targetId) throw new HttpError(404, '被回复的评论不存在', 'REPLY_TARGET_NOT_FOUND')
    replyAuthor = parent.author_id
    const depth = count(`WITH RECURSIVE parents(id, depth) AS (SELECT ?, 1 UNION ALL SELECT c.reply_to_id, depth + 1 FROM comments c JOIN parents ON c.id = parents.id WHERE c.reply_to_id IS NOT NULL AND depth < 64) SELECT MAX(depth) AS n FROM parents`, parent.id)
    if (depth >= 64) throw new HttpError(400, '讨论过长，请另开一条评论', 'THREAD_TOO_DEEP')
  }
  const now = nowIso()
  const row: CommentRow = {
    id: uid('cm'),
    target_type: input.targetType,
    target_id: targetId,
    author_id: user.id,
    content,
    created_at: now,
    updated_at: now,
    likes: 0,
    reply_to_id: input.replyToId ?? null,
    reply_to_user_id: replyAuthor,
    book_id: target.bookId,
    chapter_id: target.chapterId,
    para_index: target.paraIndex,
    status: 'visible',
    deleted_at: null,
  }
  transaction(() => {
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
    attachMedia(user.id, row.id, media)
    if (topic) run('INSERT INTO circle_comments(comment_id,topic,created_at) VALUES(?,?,?)', row.id, topic, now)
    if (input.replyToId) run(`INSERT INTO detached_paragraph_comments(comment_id, chapter_id, text_hash, original_index)
      SELECT ?, chapter_id, text_hash, original_index FROM detached_paragraph_comments WHERE comment_id = ?`, row.id, input.replyToId)
    if (requestId) run('INSERT INTO comment_submissions(user_id, request_id, comment_id, fingerprint) VALUES(?, ?, ?, ?)', user.id, requestId, row.id, fingerprint)
  })
  const got = rewardDaily(user.id, 'comment', '发表评论')
  const link = commentLink(row)
  const preview = excerpt(content.replaceAll(stickerSlot, '[表情]'), 60) || (media[0]?.kind === 'sticker' ? '[表情]' : '[图片]')
  if (target.ownerId) {
    notifyActor(user, target.ownerId, {
      type: 'comment',
      title: `${user.name} 评论了你的${input.targetType === 'post' ? '动态' : input.targetType === 'review' ? '书评' : '作品'}`,
      content: preview,
      link,
      bookId: target.bookId,
    })
  }
  if (replyAuthor && replyAuthor !== target.ownerId) {
    notifyActor(user, replyAuthor, {
      type: 'comment',
      title: `${user.name} 回复了你`,
      content: preview,
      link,
      bookId: target.bookId,
    })
  }
  return { ...commentDto(row, user), media, expGained: got } as CommentDto
}

export function editComment(user: AuthUser, id: string, input: Record<string, unknown>) {
  return transaction(() => {
    const row = get<CommentRow & { media_json: string }>(`SELECT c.*, ${mediaColumn} FROM comments c WHERE c.id = ? AND c.status = 'visible'`, id)
    if (!row) throw new HttpError(404, '评论不存在', 'COMMENT_NOT_FOUND')
    if (row.author_id !== user.id) throw new HttpError(403, '只能编辑自己的评论', 'FORBIDDEN')
    if (input.updatedAt !== row.updated_at || (input.targetId !== undefined && input.targetId !== row.target_id)) {
      throw new HttpError(409, '评论已变更，请刷新后核对再编辑', 'COMMENT_CONFLICT')
    }
    targetExists(row.target_type, row.target_id, undefined, undefined, input.chapterVersion)
    const { content, media } = commentBody(row.target_type, input.content ?? row.content, input.media ?? JSON.parse(row.media_json))
    if (row.content === content && row.media_json === JSON.stringify(media)) return commentDtos([row], user)[0]!
    const version = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString()
    run('UPDATE comments SET content = ?, updated_at = ? WHERE id = ?', content, version, id)
    run('DELETE FROM comment_media WHERE comment_id = ?', id)
    run('DELETE FROM comment_faces WHERE comment_id = ?', id)
    attachMedia(user.id, id, media)
    return commentDtos([{ ...row, content, updated_at: version, media_json: JSON.stringify(media) }], user)[0]!
  })
}

export function deleteComment(user: AuthUser, id: string) {
  const row = get<CommentRow>('SELECT * FROM comments WHERE id = ?', id)
  if (!row || (row.status !== 'visible' && user.role !== 'admin')) throw new HttpError(404, '评论不存在', 'COMMENT_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该评论', 'FORBIDDEN')
  }
  if (row.status === 'deleted') return { deleted: true }
  const now = nowIso()
  transaction(() => {
    run("UPDATE comments SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?", now, now, id)
    run('UPDATE comments SET reply_to_id = ? WHERE reply_to_id = ?', row.reply_to_id, id)
    run('DELETE FROM paragraph_comment_pins WHERE comment_id = ?', id)
  })
  return { deleted: true }
}

export function setParagraphCommentPin(user: AuthUser, id: string, pinned: boolean) {
  const comment = get<CommentRow>('SELECT * FROM comments WHERE id = ? AND status = ?', id, 'visible')
  if (!comment || comment.target_type !== 'paragraph' || comment.reply_to_id || comment.para_index == null || !comment.chapter_id) {
    throw new HttpError(400, '只能置顶可见的段评主评论', 'INVALID_PARAGRAPH_PIN')
  }
  const owner = get<{ author_id: string }>('SELECT b.author_id FROM chapters c JOIN books b ON b.id = c.book_id WHERE c.id = ?', comment.chapter_id)
  if (owner?.author_id !== user.id) throw new HttpError(403, '仅作品作者可置顶段评', 'FORBIDDEN')
  if (pinned) run(`INSERT INTO paragraph_comment_pins(chapter_id, para_index, comment_id) VALUES(?, ?, ?)
    ON CONFLICT(chapter_id, para_index) DO UPDATE SET comment_id = excluded.comment_id`, comment.chapter_id, comment.para_index, id)
  else run('DELETE FROM paragraph_comment_pins WHERE comment_id = ?', id)
  return { id, pinned, chapterId: comment.chapter_id, paraIndex: comment.para_index }
}

export function toggleCommentLike(user: AuthUser, id: string, desired: unknown = null) {
  const row = get<CommentRow>('SELECT * FROM comments WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '评论不存在', 'COMMENT_NOT_FOUND')
  targetExists(row.target_type, row.target_id, row.chapter_id ?? undefined, row.para_index ?? undefined)
  const liked = !!get('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?', id, user.id)
  if (desired !== null && typeof desired !== 'boolean') throw new HttpError(400, '点赞状态无效', 'INVALID_LIKE')
  if (desired === liked) return { liked, likes: Number(row.likes) }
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
      link: commentLink(row),
      bookId: row.book_id,
    })
  }
  return { liked: !liked, likes: Number(row.likes) + (liked ? -1 : 1) }
}

export function paraStats(chapterId: string) {
  const rows = all<{ para_index: number; n: number; author_replied: number; top_id: string | null; top_content: string; top_likes: number; top_author: string; pinned: number }>(
    `WITH visible AS (
      SELECT c.*, b.author_id AS owner_id, CASE WHEN p.comment_id = c.id THEN 1 ELSE 0 END AS pinned
      FROM comments c JOIN chapters ch ON ch.id = c.chapter_id JOIN books b ON b.id = ch.book_id
      LEFT JOIN paragraph_comment_pins p ON p.chapter_id = c.chapter_id AND p.para_index = c.para_index
      WHERE c.chapter_id = ? AND c.target_type = 'paragraph' AND c.status = 'visible' AND ch.status = 'published' AND b.visibility = 'public'
    ), totals AS (
      SELECT para_index, COUNT(*) AS n, MAX(CASE WHEN author_id = owner_id AND reply_to_id IS NOT NULL THEN 1 ELSE 0 END) AS author_replied
      FROM visible GROUP BY para_index
    ), ranked AS (
      SELECT *, ROW_NUMBER() OVER(PARTITION BY para_index ORDER BY pinned DESC, likes DESC, created_at DESC, id) AS rank
      FROM visible WHERE reply_to_id IS NULL
    )
    SELECT t.*, r.id AS top_id, r.content AS top_content, r.likes AS top_likes, r.author_id AS top_author, r.pinned
    FROM totals t LEFT JOIN ranked r ON r.para_index = t.para_index AND r.rank = 1`, chapterId)
  const out: Record<number, { count: number; authorReplied: boolean; top: { id: string; content: string; likes: number; authorId: string; pinned: boolean } | null }> = {}
  for (const r of rows) {
    out[Number(r.para_index)] = {
      count: Number(r.n),
      authorReplied: !!r.author_replied,
      top: r.top_id ? { id: r.top_id, content: r.top_content, likes: Number(r.top_likes), authorId: r.top_author, pinned: !!r.pinned } : null,
    }
  }
  return out
}

export function hotParaComments(bookId: string, limit = 8) {
  if (assertBook(bookId).visibility !== 'public') throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const safeLimit = Number.isFinite(limit) ? Math.min(50, Math.max(1, Math.trunc(limit))) : 8
  const rows = all<CommentRow & { chapter_title?: string | null; para_content?: string | null }>(
    `SELECT c.*, ${mediaColumn}, ch.title AS chapter_title, p.content AS para_content
     FROM comments c
     JOIN chapters ch ON ch.id = c.chapter_id AND ch.status = 'published'
     LEFT JOIN paragraphs p ON p.chapter_id = c.chapter_id AND p.para_index = c.para_index
     WHERE c.book_id = ? AND c.target_type = 'paragraph' AND c.status = 'visible'
       AND c.reply_to_id IS NULL
     ORDER BY c.likes DESC LIMIT ?`,
    bookId,
    safeLimit,
  )
  const books = bookBriefMap([bookId])
  return commentDtos(rows).map((row, index) => ({
    ...row,
    bookTitle: books.get(row.bookId ?? '')?.title,
    chapterTitle: rows[index]?.chapter_title ?? undefined,
    paragraphExcerpt: rows[index]?.para_content ? excerpt(rows[index]!.para_content!, 140) : undefined,
  }))
}

/** 某章节下全部评论（章评 + 段评），供阅读页 SSR / 客户端一次性水合。 */
export function listChapterComments(chapterId: string, limit = 500) {
  const safeLimit = Number.isFinite(limit) ? Math.min(1000, Math.max(1, Math.trunc(limit))) : 500
  const rows = all<CommentRow>(
    `SELECT c.*, ${mediaColumn}, EXISTS(SELECT 1 FROM paragraph_comment_pins p WHERE p.comment_id = c.id) AS is_pinned
     FROM comments c
     JOIN chapters ch ON ch.id = c.chapter_id
     JOIN books bk ON bk.id = ch.book_id
     WHERE c.chapter_id = ? AND c.status = 'visible' AND ch.status = 'published' AND bk.visibility = 'public'
     ORDER BY c.created_at DESC LIMIT ?`,
    chapterId,
    safeLimit,
  )
  return commentDtos(rows)
}

/** 某用户发表的评论，供个人主页 SSR。 */
export function listCommentsByAuthor(authorId: string, limit = 100, offset = 0) {
  const safeLimit = Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.trunc(limit))) : 100
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0
  const total = count(
    `SELECT COUNT(*) AS n FROM comments c WHERE c.author_id = ? AND c.status = 'visible' AND ${visibleCommentParentClause}`,
    authorId,
  )
  const rows = all<CommentRow>(
    `SELECT c.*, ${mediaColumn} FROM comments c
     WHERE c.author_id = ? AND c.status = 'visible' AND ${visibleCommentParentClause}
     ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
    authorId,
    safeLimit,
    safeOffset,
  )
  return { items: commentDtos(rows), total }
}

/* ───────────────────────── 动态 ───────────────────────── */

function postDto(row: Record<string, unknown>, viewer?: AuthUser | null) {
  const id = String(row.id)
  const authorId = String(row.author_id)
  const quote = json<Record<string, unknown> | null>(row.quote, null)
  let quoteText: string | null = null
  let visibleQuote: Record<string, unknown> | null = quote
  if (quote && typeof quote.chapterId === 'string' && typeof quote.paraIndex === 'number' && Number.isInteger(quote.paraIndex) && quote.paraIndex >= 0) {
    const publicPara = get<{ content: string }>(
      `SELECT p.content FROM paragraphs p
       JOIN chapters c ON c.id = p.chapter_id
       JOIN books b ON b.id = c.book_id
       WHERE p.chapter_id = ? AND p.para_index = ? AND c.status = 'published' AND b.visibility = 'public'`,
      quote.chapterId,
      quote.paraIndex,
    )
    if (publicPara) {
      quoteText = publicPara.content
    } else {
      visibleQuote = null
    }
  } else if (quote && typeof quote.text === 'string') {
    quoteText = quote.text
  }
  const repostOf = row.repost_of
    ? (() => {
        const origin = get<Record<string, unknown>>("SELECT * FROM posts WHERE id = ? AND status = 'visible'", String(row.repost_of))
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
    quote: visibleQuote ? { ...visibleQuote, text: quoteText } : null,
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
  if (input.bookId && assertBook(input.bookId).visibility !== 'public') {
    throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  }
  let sanitizedQuote: Record<string, unknown> | null = null
  if (input.quote !== undefined && input.quote !== null) {
    if (typeof input.quote !== 'object' || Array.isArray(input.quote)) {
      throw new HttpError(400, '引用格式无效', 'INVALID_QUOTE')
    }
    const rawQuote = input.quote
    if (typeof rawQuote.chapterId === 'string') {
      const chapter = assertChapter(rawQuote.chapterId)
      const paraIndex = Number(rawQuote.paraIndex)
      if (!Number.isInteger(paraIndex) || paraIndex < 0) {
        throw new HttpError(400, '引用段落无效', 'INVALID_QUOTE')
      }
      const para = get<{ content: string }>('SELECT content FROM paragraphs WHERE chapter_id = ? AND para_index = ?', chapter.id, paraIndex)
      if (!para) throw new HttpError(404, '引用段落不存在', 'PARAGRAPH_NOT_FOUND')
      sanitizedQuote = {
        bookId: chapter.book_id,
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        paraIndex,
      }
    } else if (typeof rawQuote.text === 'string' && rawQuote.text.trim()) {
      sanitizedQuote = { text: rawQuote.text.trim().slice(0, 500) }
    } else {
      throw new HttpError(400, '引用内容无效', 'INVALID_QUOTE')
    }
  }
  if (input.topics !== undefined && !Array.isArray(input.topics)) {
    throw new HttpError(400, '话题列表格式无效', 'INVALID_TOPICS')
  }
  const now = nowIso()
  const id = uid('p')
  run(
    `INSERT INTO posts(id, author_id, content, book_id, quote, created_at, updated_at, likes, reposts, status)
     VALUES(?, ?, ?, ?, ?, ?, ?, 0, 0, 'visible')`,
    id,
    user.id,
    content,
    input.bookId ?? null,
    sanitizedQuote ? JSON.stringify(sanitizedQuote) : null,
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
  if (patch.topics !== undefined && !Array.isArray(patch.topics)) {
    throw new HttpError(400, '话题列表格式无效', 'INVALID_TOPICS')
  }
  transaction(() => {
    if (patch.content !== undefined) {
      const content = String(patch.content).trim()
      if (!content) throw new HttpError(400, '动态内容不能为空', 'EMPTY_POST')
      run('UPDATE posts SET content = ?, updated_at = ? WHERE id = ?', content.slice(0, 3000), nowIso(), id)
    }
    if (patch.topics) {
      const prev = all<{ topic: string }>('SELECT topic FROM post_topics WHERE post_id = ?', id).map((t) => t.topic)
      for (const oldTopic of prev) {
        run('UPDATE topics SET posts_count = MAX(0, posts_count - 1) WHERE name = ?', oldTopic)
      }
      run('DELETE FROM post_topics WHERE post_id = ?', id)
      for (const rawTopic of [...new Set(patch.topics)].slice(0, 5)) {
        const name = String(rawTopic).trim().slice(0, 30)
        if (!name) continue
        run('INSERT OR IGNORE INTO topics(id, name, description, posts_count, heat) VALUES(?, ?, ?, 0, 60)', uid('t'), name, '')
        run('INSERT OR IGNORE INTO post_topics(post_id, topic) VALUES(?, ?)', id, name)
        run('UPDATE topics SET posts_count = posts_count + 1 WHERE name = ?', name)
      }
    }
  })
  return getPost(id, user)
}

export function deletePost(user: AuthUser, id: string) {
  const row = get<{ author_id: string; repost_of: string | null }>('SELECT author_id, repost_of FROM posts WHERE id = ? AND status = ?', id, 'visible')
  if (!row) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该动态', 'FORBIDDEN')
  }
  const topics = all<{ topic: string }>('SELECT topic FROM post_topics WHERE post_id = ?', id)
  transaction(() => {
    run("UPDATE posts SET status = 'deleted', deleted_at = ? WHERE id = ?", nowIso(), id)
    for (const t of topics) {
      run('UPDATE topics SET posts_count = MAX(0, posts_count - 1) WHERE name = ?', t.topic)
    }
    if (row.repost_of) {
      run('UPDATE posts SET reposts = MAX(0, reposts - 1) WHERE id = ?', row.repost_of)
    }
  })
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
  if (levelOf(user.exp).level < 2) throw new HttpError(403, 'LV2 才能转发动态', 'LEVEL_TOO_LOW')
  const origin = get<Record<string, unknown>>('SELECT * FROM posts WHERE id = ? AND status = ?', id, 'visible')
  if (!origin) throw new HttpError(404, '动态不存在', 'POST_NOT_FOUND')
  const now = nowIso()
  const newId = uid('p')
  const content = String(comment ?? '').trim() || '转发'
  transaction(() => {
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
    for (const t of topics) {
      run('INSERT OR IGNORE INTO post_topics(post_id, topic) VALUES(?, ?)', newId, t.topic)
      run('UPDATE topics SET posts_count = posts_count + 1 WHERE name = ?', t.topic)
    }
    run('UPDATE posts SET reposts = reposts + 1 WHERE id = ?', id)
  })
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
  const where = ["r.status = 'visible'", "EXISTS(SELECT 1 FROM books pub WHERE pub.id=r.book_id AND pub.visibility='public')"]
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

export function recalculateBookRating(bookId: string): void {
  const agg = get<{ avg: number | null; n: number }>(
    "SELECT ROUND(AVG(rating), 2) AS avg, COUNT(*) AS n FROM reviews WHERE book_id = ? AND status = 'visible'",
    bookId,
  )
  run('UPDATE books SET rating = ?, rating_count = ? WHERE id = ?', Number(agg?.avg ?? 0), Number(agg?.n ?? 0), bookId)
}

export function createReview(user: AuthUser, input: { bookId: string; title: string; content: string; rating: number }) {
  const book = assertBook(input.bookId)
  if (book.visibility !== 'public') throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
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
  transaction(() => {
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
    recalculateBookRating(input.bookId)
  })
  const got = rewardDaily(user.id, 'comment', '发布书评')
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
  const row = get<{ author_id: string; book_id: string }>("SELECT author_id, book_id FROM reviews WHERE id = ? AND status = 'visible'", id)
  if (!row) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限编辑该书评', 'FORBIDDEN')
  }
  let ratingToSave: number | undefined
  if (patch.rating !== undefined) {
    const rating = Math.round(Number(patch.rating))
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, '评分需要在 1-5 之间', 'INVALID_RATING')
    ratingToSave = rating
  }
  let contentToSave: string | undefined
  if (patch.content !== undefined) {
    const content = String(patch.content).trim()
    if (content.length < 10) throw new HttpError(400, '书评正文至少 10 个字', 'REVIEW_TOO_SHORT')
    if (content.length > 10_000) throw new HttpError(400, '书评最多 10000 字', 'REVIEW_TOO_LONG')
    contentToSave = content
  }
  transaction(() => {
    const now = nowIso()
    if (patch.title !== undefined) run('UPDATE reviews SET title = ?, updated_at = ? WHERE id = ?', String(patch.title).slice(0, 80), now, id)
    if (contentToSave !== undefined) run('UPDATE reviews SET content = ?, updated_at = ? WHERE id = ?', contentToSave, now, id)
    if (ratingToSave !== undefined) {
      run('UPDATE reviews SET rating = ?, updated_at = ? WHERE id = ?', ratingToSave, now, id)
      recalculateBookRating(row.book_id)
    }
  })
  return reviewDto(get<Record<string, unknown>>('SELECT * FROM reviews WHERE id = ?', id)!, user)
}

export function deleteReview(user: AuthUser, id: string) {
  const row = get<{ author_id: string; book_id: string }>("SELECT author_id, book_id FROM reviews WHERE id = ? AND status = 'visible'", id)
  if (!row) throw new HttpError(404, '书评不存在', 'REVIEW_NOT_FOUND')
  if (row.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该书评', 'FORBIDDEN')
  }
  transaction(() => {
    run("UPDATE reviews SET status = 'deleted', deleted_at = ? WHERE id = ?", nowIso(), id)
    recalculateBookRating(row.book_id)
  })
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

type ListBook = { id: string; title: string; author: string; category: string; hue: number; coverUrl: string | null; coverThumbUrl?: string | null; rating: number; recommendation: string }

const listEntries = `SELECT i.list_id, i.recommendation, b.id, b.title, b.author, b.category, b.hue, b.cover_url AS coverUrl, b.rating
  FROM booklist_items i JOIN books b ON b.id = i.book_id WHERE b.visibility = 'public'`

function booklistDto(row: Record<string, unknown>, viewer?: AuthUser | null, batch?: { authors: ReturnType<typeof authorBriefMap>; books: Map<string, ListBook[]>; liked: Set<string>; saved: Set<string> }) {
  const id = String(row.id)
  const books = batch ? batch.books.get(id) ?? [] : all<ListBook>(
    `${listEntries} AND i.list_id = ? ORDER BY i.position`,
    id,
  )
  return {
    id,
    title: row.title,
    description: row.description,
    creatorId: row.creator_id,
    creator: batch ? batch.authors.get(String(row.creator_id))! : authorBrief(String(row.creator_id)),
    bookIds: books.map((b) => b.id),
    recommendations: Object.fromEntries(books.filter(book => book.recommendation).map(book => [book.id, book.recommendation])),
    books: books.map(({ id, title, author, category, hue, coverUrl, rating }) => ({ id, title, author, category, hue, coverUrl, coverThumbUrl: coverThumbUrl(coverUrl), rating })),
    likes: Number(row.likes),
    saves: Number(row.saves),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tags: jsonArray(row.tags),
    liked: batch ? batch.liked.has(id) : viewer ? !!get('SELECT 1 FROM booklist_likes WHERE list_id = ? AND user_id = ?', id, viewer.id) : false,
    saved: batch ? batch.saved.has(id) : viewer ? !!get('SELECT 1 FROM booklist_saves WHERE list_id = ? AND user_id = ?', id, viewer.id) : false,
  }
}

export function listBooklists(opts: { q?: string; tag?: string; creatorId?: string; bookId?: string; sort: 'hot' | 'new' | 'saves'; limit: number; offset: number; viewer?: AuthUser | null }) {
  const where = ["l.status = 'visible'"]
  const params: unknown[] = []
  if (opts.q) {
    const escaped = opts.q.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')
    where.push("(l.title LIKE ? ESCAPE '\\' OR l.description LIKE ? ESCAPE '\\')")
    params.push(`%${escaped}%`, `%${escaped}%`)
  }
  if (opts.tag) {
    where.push('EXISTS (SELECT 1 FROM json_each(l.tags) WHERE value = ?)')
    params.push(opts.tag)
  }
  if (opts.creatorId) {
    where.push('l.creator_id = ?')
    params.push(opts.creatorId)
  }
  if (opts.bookId) {
    where.push(`l.id IN (SELECT i.list_id FROM booklist_items i JOIN books b ON b.id = i.book_id
      WHERE i.book_id = ? AND b.visibility = 'public')`)
    params.push(opts.bookId)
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
     WHERE ${clause} ORDER BY ${order}, l.id LIMIT ? OFFSET ?`,
    opts.viewer?.id ?? '', opts.viewer?.id ?? '',
    ...params,
    opts.limit,
    opts.offset,
  )
  const ids = rows.map((row) => String(row.id))
  const books = new Map<string, ListBook[]>()
  const entries = ids.length ? all<ListBook & { list_id: string }>(`${listEntries} AND i.list_id IN (${ids.map(() => '?').join(',')}) ORDER BY i.position`, ...ids) : []
  for (const entry of entries) {
    const list = books.get(entry.list_id) ?? []
    list.push({ ...entry, coverThumbUrl: coverThumbUrl(entry.coverUrl) })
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
  input: { title: string; description?: string; bookIds?: string[]; tags?: string[]; recommendations?: unknown },
) {
  const title = String(input.title ?? '').trim()
  if (title.length < 2) throw new HttpError(400, '书单标题至少 2 个字', 'INVALID_TITLE')
  const id = uid('bl')
  const now = nowIso()
  const ids = [...new Set(input.bookIds ?? [])]
  if (ids.length > 100) throw new HttpError(400, '书单最多收录 100 本', 'LIST_LIMIT')
  const notes = input.recommendations && typeof input.recommendations === 'object' ? input.recommendations as Record<string, unknown> : {}
  const found = new Map(ids.length ? all<{ id: string; visibility: string }>(
    `SELECT id, visibility FROM books WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids,
  ).map(row => [row.id, row.visibility]) : [])
  const items = ids.map((bookId, position) => {
    if (!found.has(bookId)) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
    if (found.get(bookId) !== 'public') throw new HttpError(404, '作品未公开', 'BOOK_NOT_FOUND')
    const note = Object.hasOwn(notes, bookId) ? notes[bookId] : ''
    if (typeof note !== 'string' || note.length > 200) throw new HttpError(400, '推荐语最多 200 字', 'INVALID_RECOMMENDATION')
    return { list_id: id, book_id: bookId, position, recommendation: note.trim() }
  })
  transaction(() => {
    run(`INSERT INTO booklists(id, title, description, creator_id, likes, saves, created_at, updated_at, tags, status)
      VALUES(?, ?, ?, ?, 0, 0, ?, ?, ?, 'visible')`, id, title.slice(0, 60), String(input.description ?? '').slice(0, 500), user.id, now, now,
      JSON.stringify((input.tags ?? []).slice(0, 8).map(tag => String(tag).slice(0, 20))))
    if (items.length) {
      run(`INSERT INTO booklist_items(list_id, book_id, position, recommendation)
        SELECT json_extract(value, '$.list_id'), json_extract(value, '$.book_id'),
               json_extract(value, '$.position'), json_extract(value, '$.recommendation')
        FROM json_each(?)`, JSON.stringify(items))
    }
  })
  completeGrowth(user.id, 'list')
  return getBooklist(id, user)
}

export function updateBooklist(
  user: AuthUser,
  id: string,
  patch: { title?: string; description?: string; tags?: string[] },
) {
  const row = get<{ creator_id: string }>("SELECT creator_id FROM booklists WHERE id = ? AND status = 'visible'", id)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限编辑该书单', 'FORBIDDEN')
  }
  if (patch.tags !== undefined && !Array.isArray(patch.tags)) {
    throw new HttpError(400, '标签列表格式无效', 'INVALID_TAGS')
  }
  if (patch.title !== undefined) run('UPDATE booklists SET title = ?, updated_at = ? WHERE id = ?', String(patch.title).slice(0, 60), nowIso(), id)
  if (patch.description !== undefined) run('UPDATE booklists SET description = ?, updated_at = ? WHERE id = ?', String(patch.description).slice(0, 500), nowIso(), id)
  if (patch.tags !== undefined) {
    const cleanTags = patch.tags.slice(0, 8).map((tag) => String(tag).trim().slice(0, 20)).filter(Boolean)
    run('UPDATE booklists SET tags = ?, updated_at = ? WHERE id = ?', JSON.stringify(cleanTags), nowIso(), id)
  }
  return getBooklist(id, user)
}

export function deleteBooklist(user: AuthUser, id: string) {
  const row = get<{ creator_id: string }>("SELECT creator_id FROM booklists WHERE id = ? AND status = 'visible'", id)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '没有权限删除该书单', 'FORBIDDEN')
  }
  run("UPDATE booklists SET status = 'deleted' WHERE id = ?", id)
  return { deleted: true }
}

export function toggleBooklistLike(user: AuthUser, id: string) {
  const row = get<{ likes: number; creator_id: string; title: string }>("SELECT likes, creator_id, title FROM booklists WHERE id = ? AND status = 'visible'", id)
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
  const row = get<{ saves: number; creator_id: string; title: string }>("SELECT saves, creator_id, title FROM booklists WHERE id = ? AND status = 'visible'", id)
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
  const row = get<{ creator_id: string }>("SELECT creator_id FROM booklists WHERE id = ? AND status = 'visible'", listId)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id) throw new HttpError(403, '只能编辑自己的书单', 'FORBIDDEN')
  if (assertBook(bookId).visibility !== 'public') throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const pos = Number(get<{ n: number }>('SELECT COUNT(*) AS n FROM booklist_items WHERE list_id = ?', listId)?.n ?? 0)
  if (pos >= 100 && !get('SELECT 1 FROM booklist_items WHERE list_id = ? AND book_id = ?', listId, bookId)) {
    throw new HttpError(400, '书单最多收录 100 本', 'LIST_LIMIT')
  }
  run('INSERT OR IGNORE INTO booklist_items(list_id, book_id, position) VALUES(?, ?, ?)', listId, bookId, pos)
  return getBooklist(listId, user)
}

export function removeBookFromList(user: AuthUser, listId: string, bookId: string) {
  const row = get<{ creator_id: string }>("SELECT creator_id FROM booklists WHERE id = ? AND status = 'visible'", listId)
  if (!row) throw new HttpError(404, '书单不存在', 'BOOKLIST_NOT_FOUND')
  if (row.creator_id !== user.id) throw new HttpError(403, '只能编辑自己的书单', 'FORBIDDEN')
  run('DELETE FROM booklist_items WHERE list_id = ? AND book_id = ?', listId, bookId)
  return getBooklist(listId, user)
}

/* ───────────────────────── 弹幕 ───────────────────────── */

export function listDanmaku(chapterId: string, limit = 300) {
  assertChapter(chapterId)
  const safeLimit = Number.isFinite(limit) ? Math.min(1000, Math.max(1, Math.trunc(limit))) : 300
  return all<{ id: string; para_index: number; text: string; color: string | null; author_id: string; created_at: string }>(
    "SELECT id, para_index, text, color, author_id, created_at FROM danmaku WHERE chapter_id = ? AND status = 'visible' ORDER BY created_at DESC LIMIT ?",
    chapterId,
    safeLimit,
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
  const safeColor = color ? String(color).trim() : null
  if (safeColor && !/^#[0-9a-fA-F]{3,8}$/.test(safeColor)) {
    throw new HttpError(400, '弹幕颜色格式无效', 'INVALID_COLOR')
  }
  const max = Number(get<{ n: number }>('SELECT COUNT(*) AS n FROM paragraphs WHERE chapter_id = ?', chapterId)?.n ?? 0)
  const index = Math.max(0, Math.min(max - 1, Math.round(Number(paraIndex) || 0)))
  const id = uid('dm')
  run(
    'INSERT INTO danmaku(id, chapter_id, para_index, text, color, author_id, created_at, status) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    chapter.id,
    index,
    value,
    safeColor,
    user.id,
    nowIso(),
    'visible',
  )
  return { id, chapterId, paraIndex: index, text: value, color: safeColor, authorId: user.id, createdAt: nowIso() }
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
  if (input.targetType === 'comment') {
    if (!get("SELECT 1 FROM comments WHERE id = ? AND status = 'visible'", input.targetId)) throw new HttpError(404, '评论不存在', 'COMMENT_NOT_FOUND')
    const existing = get<{ id: string; status: string }>(`SELECT id, status FROM reports WHERE reporter_id = ? AND target_type = 'comment' AND target_id = ? AND status IN ('pending','reviewing')`, user.id, input.targetId)
    if (existing) return existing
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
  input: { title: string; content: string; index?: number; requestId?: string; pages?: unknown; illustrations?: unknown },
  manuscriptId?: string,
  expectedSchedule?: { version: string; dueAt: string },
  revisionId?: string,
) {
  if ((user.role !== 'author' && user.role !== 'admin') || user.status !== 'active') {
    throw new HttpError(403, '请先通过作者身份审核', 'AUTHOR_REQUIRED')
  }
  if (!input.title.trim() || input.title.trim().length > 80) throw new HttpError(400, '章节标题需要 1-80 个字符', 'INVALID_TITLE')
  const book = assertBook(bookId)
  if (book.author_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, '只能给自己的作品发布章节', 'FORBIDDEN')
  }
  if (book.visibility === 'deleted') throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
  const { requestId } = input
  if (requestId !== undefined && (!/^[\w-]{8,80}$/.test(requestId) || (!revisionId && !manuscriptId && /^(approved|manuscript)-/.test(requestId)))) {
    throw new HttpError(400, '发布请求编号无效', 'INVALID_REQUEST_ID')
  }
  const comic = book.format === 'comic'
  if (comic && (!requestId || input.content || input.illustrations !== undefined || !Array.isArray(input.pages) || !input.pages.length || input.pages.length > 100)) {
    throw new HttpError(400, '漫画每话需要上传 1 至 100 页，并提供发布编号', 'INVALID_COMIC')
  }
  if (!comic && input.pages !== undefined) throw new HttpError(400, '只有漫画可以按页发布', 'INVALID_FORMAT')
  const pages: unknown[] = Array.isArray(input.pages) ? input.pages : []
  const pageUrls = pages.filter((value): value is string => typeof value === 'string')
  const uploadedPages = pageUrls.length ? new Map(all<{ url: string; width: number; height: number }>(
    `SELECT url, width, height FROM comic_uploads WHERE user_id = ? AND url IN (${pageUrls.map(() => '?').join(',')})`,
    user.id, ...pageUrls,
  ).map(row => [row.url, row])) : new Map<string, { url: string; width: number; height: number }>()
  const pictures: Illustration[] = comic ? pages.map((url, anchor) => {
    const image = typeof url === 'string' ? uploadedPages.get(url) : undefined
    if (!image || typeof url !== 'string') throw new HttpError(400, `第 ${anchor + 1} 页未上传或已过期`, 'INVALID_PAGE')
    return { anchor, ...image, position: 'after', sizePercent: 100, align: 'center', caption: '' }
  }) : arrangeIllustrations(user.id, input.content, input.illustrations)
  const paragraphs = comic ? pictures.map(page => `第 ${page.anchor + 1} 页`) : splitParagraphs(String(input.content ?? ''))
  const contentMessage = !comic && chapterContentError(String(input.content ?? ''))
  if (contentMessage) throw new HttpError(400, contentMessage, 'EMPTY_CHAPTER')
  const wordCount = comic ? 0 : paragraphs.join('').replace(/\s+/g, '').length
  const fingerprint = createHash('sha256').update(JSON.stringify([bookId, input.title, comic ? pages : input.content, input.index,
    ...(!comic && pictures.length ? [pictures] : [])])).digest('hex')
  const notificationInputs: PushInput[] = []
  const preparedNotifications: PreparedNotification[] = []
  const result = transaction(() => {
    const liveAuthor = get<{ role: string; status: string }>('SELECT role, status FROM users WHERE id = ?', user.id)
    if (!liveAuthor || !['author', 'admin'].includes(liveAuthor.role) || liveAuthor.status !== 'active') {
      throw new HttpError(403, '请先通过作者身份审核', 'AUTHOR_REQUIRED')
    }
    const liveBook = assertBook(bookId)
    if (liveBook.visibility === 'deleted' || (liveBook.author_id !== user.id && liveAuthor.role !== 'admin')) {
      throw new HttpError(403, '作品已删除或作者已变更', 'FORBIDDEN')
    }
    if (manuscriptId) {
      const manuscript = get<{ status: string; updated_at: string; scheduled_at: string | null }>('SELECT status, updated_at, scheduled_at FROM creator_manuscripts WHERE id = ? AND user_id = ?', manuscriptId, user.id)
      if (!manuscript || !['draft', 'scheduled', 'failed', 'published'].includes(manuscript.status)) {
        throw new HttpError(409, '存稿状态已变化', 'MANUSCRIPT_CONFLICT')
      }
      if (expectedSchedule && (manuscript.status !== 'scheduled' || manuscript.updated_at !== expectedSchedule.version || !manuscript.scheduled_at || manuscript.scheduled_at > expectedSchedule.dueAt)) {
        throw new HttpError(409, '定时计划已取消或变更', 'MANUSCRIPT_CONFLICT')
      }
    }
    if (requestId) {
      const receipt = get<{ fingerprint: string; chapter_id: string }>(
        'SELECT fingerprint, chapter_id FROM publication_receipts WHERE user_id = ? AND request_id = ?', user.id, requestId,
      )
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw new HttpError(409, '发布内容与原请求不一致', 'PUBLICATION_CONFLICT')
        return { chapter: getChapter(receipt.chapter_id, user).chapter, replayed: true }
      }
    }
    checkPublication(bookId, revisionId)
    const maxIndex = Number(
      get<{ n: number }>('SELECT COALESCE(MAX(chapter_index), -1) AS n FROM chapters WHERE book_id = ?', bookId)?.n ?? -1,
    )
    if (input.index !== undefined && (!Number.isSafeInteger(input.index) || input.index < 0)) {
      throw new HttpError(400, '章节序号不正确', 'INVALID_INDEX')
    }
    const index = input.index ?? maxIndex + 1
    const existing = get<{ id: string }>('SELECT id FROM chapters WHERE book_id = ? AND chapter_index = ?', bookId, index)
    if (existing) throw new HttpError(409, '该序号已有章节', 'CHAPTER_INDEX_TAKEN', { chapterId: existing.id })
    const id = `${bookId}-u${uid('x').slice(-10)}`
    const now = nowIso()
    const title = String(input.title ?? '').trim().slice(0, 80) || `第 ${index + 1} 章`
    run(
      `INSERT INTO chapters(id, book_id, chapter_index, title, word_count, published_at, updated_at, is_demo, status, page_count)
       VALUES(?, ?, ?, ?, ?, ?, ?, 0, 'published', ?)`,
      id, bookId, index, title, wordCount, now, now, comic ? pictures.length : 0,
    )
    if (pictures.length) writeChapterArt(id, pictures)
    if (comic) run('UPDATE books SET page_count = page_count + ? WHERE id = ?', pictures.length, bookId)
    if (paragraphs.length) {
      run(`INSERT INTO paragraphs(chapter_id, para_index, content)
        SELECT ?, json_extract(value, '$.index'), json_extract(value, '$.content') FROM json_each(?)`,
        id, JSON.stringify(paragraphs.map((content, paraIndex) => ({ index: paraIndex, content }))))
    }
    run(
      "UPDATE books SET chapters_count = (SELECT COUNT(*) FROM chapters WHERE book_id = ? AND status = 'published'), word_count = ROUND((SELECT COALESCE(SUM(word_count), 0) FROM chapters WHERE book_id = ? AND status = 'published') / 10000.0, 2), updated_at = ? WHERE id = ?",
      bookId, bookId, now, bookId,
    )
    if (requestId) {
      run('INSERT INTO publication_receipts(user_id, request_id, fingerprint, chapter_id) VALUES (?, ?, ?, ?)',
        user.id, requestId, fingerprint, id)
    }
    recordPublication(id, revisionId)
    if (!manuscriptId && !revisionId && !comic) run('DELETE FROM drafts WHERE user_id = ? AND book_id = ? AND trim(title) = ? AND content = ? AND illustrations = ?', user.id, bookId, input.title.trim(), input.content, JSON.stringify(pictures))
    if (manuscriptId) {
      run("UPDATE creator_manuscripts SET status = 'published', published_chapter_id = ?, last_error = NULL, updated_at = ? WHERE id = ?", id, now, manuscriptId)
      notificationInputs.push({ userId: user.id, type: 'system', title: '存稿已发布', content: `《${book.title}》· ${input.title}`, link: `/read/${bookId}/${id}`, bookId })
    }
    if (book.visibility === 'public') {
      const followers = all<{ user_id: string }>(
        `SELECT user_id FROM shelf_items WHERE book_id = ? UNION SELECT follower_id FROM follows WHERE following_id = ?
         EXCEPT SELECT user_id FROM shelf_preferences WHERE book_id = ? AND notify = 0`,
        bookId, book.author_id, bookId,
      )
      for (const follower of followers) {
        if (follower.user_id === user.id) continue
        notificationInputs.push({
          userId: follower.user_id,
          actorId: user.id,
          type: 'update',
          title: `《${book.title}》更新了`,
          content: `第 ${index + 1} 章 · ${String(input.title ?? '').trim() || '无题'}`,
          link: `/read/${bookId}/${id}`,
          bookId,
        })
      }
    }
    if (notificationInputs.length) {
      const notifications = pushNotifications(notificationInputs, { emit: false })
      notificationInputs.forEach((item, itemIndex) => preparedNotifications.push({ userId: item.userId, notification: notifications[itemIndex]! }))
    }
    return { chapter: { id, bookId, index, title: input.title.trim(), paragraphs, wordCount, publishedAt: now, isDemo: false,
      ...(pictures.length && { illustrations: pictures }), ...(comic && { pageCount: pictures.length }) }, replayed: false }
  })
  if (!result.replayed) afterCommit(() => {
    try {
      completeGrowth(user.id, 'publish')
      awardExp(user.id, '发布章节', 10)
    } catch (error) { logger.error('publication.reward.failed', { err: String(error) }) }
    try {
      emitNotificationBatch(preparedNotifications)
    } catch (error) { logger.error('publication.event.failed', { err: String(error) }) }
  })
  return result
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
