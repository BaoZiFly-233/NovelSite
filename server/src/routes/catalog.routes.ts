import { all, count, get } from '../db/client.ts'
import { cachedResponse } from '../lib/cached-response.ts'
import { HttpError, paginated, type Router } from '../lib/http.ts'
import { body, page, param, query, queryInt, required, stringArray, tagsFromQuery, user } from '../lib/params.ts'
import { readPage } from '../lib/utils.ts'
import type { ChapterRow } from '../types.ts'
import {
  assertChapter,
  bookDetail,
  getChapter,
  homeFeed,
  hotSearches,
  listBooks,
  listChapters,
  logSearch,
  overviewStats,
  rankBooks,
  searchAll,
  similarBooks,
  toggleBookLike,
  trackChapterView,
  urgeBook,
  userRanking,
  voteBook,
  withBookViewer,
} from '../services/catalog.service.ts'
import { createBook, creatorStats, deleteBook, deleteChapter, deleteDraft, getDraft, listDrafts, myBooks, saveDraft, updateBook, updateChapter } from '../services/creator.service.ts'
import { createDanmaku, getBooklist, hotParaComments, listBooklists, listDanmaku, listReviews, publishChapter, rateChapter } from '../services/social.service.ts'
import { CATEGORIES } from '../services/creator.service.ts'

export function registerCatalogRoutes(router: Router): void {
  /* ── 书库 ── */
  router.get(
    '/api/v1/books',
    (ctx) => {
      const p = page(ctx, 24)
      const result = listBooks(
        {
          q: query(ctx, 'q'),
          category: query(ctx, 'category'),
          status: query(ctx, 'status'),
          tags: tagsFromQuery(ctx),
          featured: query(ctx, 'featured'),
          authorId: query(ctx, 'authorId'),
          minWords: queryInt(ctx, 'minWords'),
          maxWords: queryInt(ctx, 'maxWords'),
          words: query(ctx, 'words'),
          sort: (query(ctx, 'sort') as never) ?? 'hot',
          page: p,
        },
        ctx.user,
      )
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '书库列表（筛选 / 排序 / 分页）', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id',
    (ctx) => {
      const id = param(ctx, 'id')
      cachedResponse(ctx, `book:${id}:detail`, () => bookDetail(id), (detail) => ({
        ...detail, book: withBookViewer([detail.book], ctx.user)[0]!, related: withBookViewer(detail.related, ctx.user),
      }))
    },
    { summary: '作品详情（含统计与同类推荐）', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/chapters',
    (ctx) => {
      const p = page(ctx, 100)
      const result = listChapters(param(ctx, 'id'), p, query(ctx, 'order') === 'desc' ? 'desc' : 'asc', query(ctx, 'q'))
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '章节目录', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/chapters/:index',
    (ctx) => {
      const index = Number(param(ctx, 'index'))
      if (!Number.isInteger(index)) throw new HttpError(400, '章节序号不正确', 'INVALID_INDEX')
      const row = get<ChapterRow>(
        "SELECT * FROM chapters WHERE book_id = ? AND chapter_index = ? AND status = 'published'",
        param(ctx, 'id'),
        index,
      )
      if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
      const result = getChapter(row.id, ctx.user)
      if (query(ctx, 'track') !== 'false') trackChapterView(row, ctx.user)
      return result
    },
    { summary: '按序号读取章节', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/reviews',
    (ctx) => {
      const p = page(ctx, 10)
      const result = listReviews({
        bookId: param(ctx, 'id'),
        sort: (query(ctx, 'sort') as 'hot' | 'new' | 'rating') ?? 'hot',
        limit: p.pageSize,
        offset: p.offset,
        viewer: ctx.user,
      })
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '作品书评', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/hot-comments',
    (ctx) => hotParaComments(param(ctx, 'id'), queryInt(ctx, 'limit', 8)),
    { summary: '作品段评精选', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/similar',
    (ctx) => similarBooks(param(ctx, 'id'), queryInt(ctx, 'limit', 6), ctx.user),
    { summary: '同类推荐', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/stats',
    (ctx) => {
      const id = param(ctx, 'id')
      const book = get('SELECT id FROM books WHERE id = ?', id)
      if (!book) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
      return {
        views: Number(get<{ views: number }>('SELECT views FROM books WHERE id = ?', id)?.views ?? 0),
        votes: Number(get<{ votes: number }>('SELECT votes FROM books WHERE id = ?', id)?.votes ?? 0),
        likes: Number(get<{ likes: number }>('SELECT likes FROM books WHERE id = ?', id)?.likes ?? 0),
        followers: Number(get<{ followers: number }>('SELECT followers FROM books WHERE id = ?', id)?.followers ?? 0),
        comments: count("SELECT COUNT(*) AS n FROM comments WHERE book_id = ? AND status = 'visible'", id),
        reviews: count("SELECT COUNT(*) AS n FROM reviews WHERE book_id = ? AND status = 'visible'", id),
        posts: count("SELECT COUNT(*) AS n FROM posts WHERE book_id = ? AND status = 'visible'", id),
        chapters: count("SELECT COUNT(*) AS n FROM chapters WHERE book_id = ? AND status = 'published'", id),
        words: Number(get<{ n: number }>('SELECT COALESCE(SUM(word_count), 0) AS n FROM chapters WHERE book_id = ? AND status = ?', id, 'published')?.n ?? 0),
      }
    },
    { summary: '作品数据', tags: ['books'] },
  )

  router.get(
    '/api/v1/books/:id/booklists',
    (ctx) => {
      const p = page(ctx, 20)
      const result = listBooklists({
        q: undefined,
        sort: 'hot',
        limit: p.pageSize,
        offset: p.offset,
        viewer: ctx.user,
      })
      const filtered = result.items.filter((l) => (l as { bookIds: string[] }).bookIds.includes(param(ctx, 'id')))
      paginated(ctx.res, filtered, p, filtered.length)
    },
    { summary: '收录该作品的书单', tags: ['books'] },
  )

  /* ── 互动 ── */
  router.post(
    '/api/v1/books/:id/vote',
    (ctx) => voteBook(user(ctx), param(ctx, 'id')),
    { summary: '投推荐票', auth: true, tags: ['books'] },
  )

  router.post(
    '/api/v1/books/:id/like',
    (ctx) => toggleBookLike(user(ctx), param(ctx, 'id')),
    { summary: '赞赏 / 取消赞赏', auth: true, tags: ['books'] },
  )

  router.post(
    '/api/v1/books/:id/urge',
    (ctx) => urgeBook(user(ctx), param(ctx, 'id')),
    { summary: '催更（每日 3 次）', auth: true, tags: ['books'] },
  )

  /* ── 阅读 ── */
  router.get(
    '/api/v1/chapters/:id',
    (ctx) => {
      const chapter = assertChapter(param(ctx, 'id'))
      const result = getChapter(chapter.id, ctx.user)
      if (query(ctx, 'track') !== 'false') trackChapterView(chapter, ctx.user)
      return result
    },
    { summary: '章节正文（预加载传 track=false 不记录阅读）', tags: ['chapters'] },
  )

  router.post('/api/v1/chapters/:id/view', (ctx) => {
    const chapter = assertChapter(param(ctx, 'id'))
    const book = get("SELECT 1 FROM books WHERE id = ? AND visibility = 'public'", chapter.book_id)
    if (chapter.status !== 'published' || !book) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
    trackChapterView(chapter, ctx.user)
    return { viewed: true }
  }, { summary: '进入章节后记录阅读', tags: ['chapters'] })

  router.get(
    '/api/v1/chapters/:id/danmaku',
    (ctx) => listDanmaku(param(ctx, 'id'), queryInt(ctx, 'limit', 300)),
    { summary: '章节弹幕', tags: ['chapters'] },
  )

  router.post(
    '/api/v1/chapters/:id/danmaku',
    (ctx) => {
      const input = body(ctx)
      return createDanmaku(
        user(ctx),
        param(ctx, 'id'),
        Number(input.paraIndex ?? 0),
        String(input.text ?? ''),
        input.color ? String(input.color) : undefined,
      )
    },
    { summary: '发送弹幕', auth: true, tags: ['chapters'] },
  )

  router.post(
    '/api/v1/chapters/:id/rate',
    (ctx) => rateChapter(user(ctx), param(ctx, 'id'), String(body(ctx).value ?? '')),
    { summary: '章节评价（精彩 / 一般 / 拖沓）', auth: true, tags: ['chapters'] },
  )

  /* ── 创作中心 ── */
  function creator(ctx: Parameters<typeof user>[0]) {
    const current = user(ctx)
    if (current.role !== 'author' && current.role !== 'admin') {
      throw new HttpError(403, '请先通过作者身份审核', 'AUTHOR_REQUIRED')
    }
    return current
  }

  router.get('/api/v1/creator/books', (ctx) => myBooks(creator(ctx)), {
    summary: '我的作品',
    auth: true,
    tags: ['creator'],
  })

  router.get('/api/v1/creator/stats', (ctx) => creatorStats(creator(ctx)), {
    summary: '创作数据看板',
    auth: true,
    tags: ['creator'],
  })

  router.get('/api/v1/creator/drafts', (ctx) => listDrafts(creator(ctx)), {
    summary: '我的草稿',
    auth: true,
    tags: ['creator'],
  })

  router.get('/api/v1/creator/drafts/:bookId', (ctx) => getDraft(creator(ctx), param(ctx, 'bookId')), {
    summary: '读取某本书的草稿',
    auth: true,
    tags: ['creator'],
  })

  router.put('/api/v1/creator/drafts/:bookId', (ctx) => {
    const input = body(ctx)
    return saveDraft(creator(ctx), param(ctx, 'bookId'), String(input.title ?? ''), String(input.content ?? ''))
  }, { summary: '保存草稿（自动覆盖）', auth: true, tags: ['creator'] })

  router.delete('/api/v1/creator/drafts/:bookId', (ctx) => deleteDraft(creator(ctx), param(ctx, 'bookId')), {
    summary: '删除草稿',
    auth: true,
    tags: ['creator'],
  })

  router.post(
    '/api/v1/books',
    (ctx) => {
      const input = body(ctx)
      return createBook(creator(ctx), {
        title: required(input.title, '请输入书名'),
        category: required(input.category, '请选择分类'),
        tags: stringArray(input.tags),
        synopsis: required(input.synopsis, '请输入简介'),
        hue: input.hue === undefined ? undefined : Number(input.hue),
        tagline: input.tagline ? String(input.tagline) : undefined,
        coverUrl: input.coverUrl ? String(input.coverUrl) : undefined,
        hero: input.hero ? String(input.hero) : undefined,
        place: input.place ? String(input.place) : undefined,
        item: input.item ? String(input.item) : undefined,
      })
    },
    { summary: '创建作品', auth: true, tags: ['creator'] },
  )

  router.patch(
    '/api/v1/books/:id',
    (ctx) => updateBook(creator(ctx), param(ctx, 'id'), body(ctx)),
    { summary: '编辑作品', auth: true, tags: ['creator'] },
  )

  router.delete(
    '/api/v1/books/:id',
    (ctx) => deleteBook(creator(ctx), param(ctx, 'id')),
    { summary: '删除作品（软删除）', auth: true, tags: ['creator'] },
  )

  router.post(
    '/api/v1/books/:id/chapters',
    (ctx) => {
      const input = body(ctx)
      return publishChapter(creator(ctx), param(ctx, 'id'), {
        title: required(input.title, '请输入章节标题'),
        content: required(input.content, '请输入章节正文'),
        requestId: input.requestId === undefined ? undefined : String(input.requestId),
        index: input.index === undefined ? undefined : Number(input.index),
      })
    },
    { summary: '发布章节', auth: true, tags: ['creator'] },
  )

  router.patch(
    '/api/v1/chapters/:id',
    (ctx) => updateChapter(creator(ctx), param(ctx, 'id'), body(ctx)),
    { summary: '编辑章节', auth: true, tags: ['creator'] },
  )

  router.delete(
    '/api/v1/chapters/:id',
    (ctx) => deleteChapter(creator(ctx), param(ctx, 'id')),
    { summary: '删除章节（软删除）', auth: true, tags: ['creator'] },
  )

  /* ── 首页 / 排行 / 搜索 ── */
  router.get('/api/v1/home', (ctx) => {
    if (ctx.user) {
      ctx.res.setHeader('cache-control', 'private, no-store')
      return homeFeed(ctx.user)
    }
    cachedResponse(ctx, 'home:anon', () => homeFeed())
  }, { summary: '首页聚合数据', tags: ['home'] })

  router.get(
    '/api/v1/rankings',
    (ctx) => {
      const type = query(ctx, 'type') ?? 'hot'
      const limit = queryInt(ctx, 'limit', 20) ?? 20
      const category = query(ctx, 'category')
      cachedResponse(ctx, `rankings:${JSON.stringify([type, category, limit])}`, () => rankBooks(type, category, limit), (books) => withBookViewer(books, ctx.user))
    },
    { summary: '作品榜单（hot / rise / new / done / votes / likes / views）', tags: ['rankings'] },
  )

  router.get('/api/v1/rankings/users', (ctx) => userRanking(queryInt(ctx, 'limit', 20)), {
    summary: '用户经验榜',
    tags: ['rankings'],
  })

  router.get('/api/v1/categories', (ctx) => cachedResponse(ctx, 'categories:all', () => {
    const rows = all<{ category: string; n: number }>(
      "SELECT category, COUNT(*) AS n FROM books WHERE visibility = 'public' GROUP BY category",
    )
    const map = new Map(rows.map((r) => [r.category, Number(r.n)]))
    return CATEGORIES.map((id) => ({ id, count: map.get(id) ?? 0 }))
  }), { summary: '分类列表', tags: ['books'] })

  router.get(
    '/api/v1/search',
    (ctx) => {
      const q = (query(ctx, 'q') ?? '').trim()
      if (!q) return { books: [], posts: [], users: [], topics: [], total: 0 }
      const type = query(ctx, 'type') ?? 'all'
      const limit = Math.min(100, Math.max(1, queryInt(ctx, 'limit', 10) ?? 10))
      const allResult = searchAll(q, ctx.user, limit)
      logSearch(q, allResult.total, ctx.user?.id)
      if (type === 'all') return allResult
      const books = type === 'books' ? allResult.books : []
      const users = type === 'users' ? allResult.users : []
      return { books, users, posts: [], topics: [], total: books.length + users.length }
    },
    { summary: '站内搜索（作品 / 用户）', tags: ['search'] },
  )

  router.get(
    '/api/v1/search/suggest',
    (ctx) => {
      const q = (query(ctx, 'q') ?? '').trim()
      if (!q) return { items: [] }
      const like = `%${q}%`
      const books = all<{ id: string; title: string }>(
        'SELECT id, title FROM books WHERE title LIKE ? ORDER BY hot DESC LIMIT 5',
        like,
      )
      const users = all<{ id: string; name: string }>(
        'SELECT id, name FROM users WHERE name LIKE ? OR handle LIKE ? ORDER BY followers_count DESC LIMIT 3',
        like,
        like,
      )
      return {
        items: [
          ...books.map((b) => ({ type: 'book', id: b.id, text: b.title, href: `/book/${b.id}` })),
          ...users.map((u) => ({ type: 'user', id: u.id, text: u.name, href: `/u/${u.id}` })),
        ],
      }
    },
    { summary: '搜索联想', tags: ['search'] },
  )

  router.get('/api/v1/search/hot', () => {
    const stored = hotSearches(8)
    const fallback = ['青崖白鹿', '深空回信', '雾岛来信', '段评', '无限流', '群像'].map((q) => ({ query: q, count: 0 }))
    return [...stored, ...fallback.filter((f) => !stored.some((s) => s.query === f.query))].slice(0, 10)
  }, { summary: '热门搜索', tags: ['search'] })

  /* ── 统计 ── */
  router.get('/api/v1/stats/overview', () => overviewStats(), {
    summary: '全站统计概览',
    tags: ['stats'],
  })

  router.get(
    '/api/v1/stats/trending',
    (ctx) => {
      const days = Math.min(30, Math.max(1, queryInt(ctx, 'days', 7) ?? 7))
      const out: Array<{ date: string; comments: number; posts: number; reviews: number; checkins: number }> = []
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date()
        d.setDate(d.getDate() - i)
        const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        out.push({
          date: day,
          comments: count('SELECT COUNT(*) AS n FROM comments WHERE created_at >= ? AND created_at < ?', `${day}T00:00:00`, `${day}T23:59:59.999Z`),
          posts: count('SELECT COUNT(*) AS n FROM posts WHERE created_at >= ? AND created_at < ?', `${day}T00:00:00`, `${day}T23:59:59.999Z`),
          reviews: count('SELECT COUNT(*) AS n FROM reviews WHERE created_at >= ? AND created_at < ?', `${day}T00:00:00`, `${day}T23:59:59.999Z`),
          checkins: count('SELECT COUNT(*) AS n FROM checkins WHERE day = ?', day),
        })
      }
      return out
    },
    { summary: '近 N 天互动趋势', tags: ['stats'] },
  )

  router.get('/api/v1/stats/booklists', (ctx) => {
    const p = readPage(ctx.query, 20)
    const total = count("SELECT COUNT(*) AS n FROM booklists WHERE status = 'visible'")
    const rows = all<{ id: string }>(
      "SELECT id FROM booklists WHERE status = 'visible' ORDER BY likes DESC LIMIT ? OFFSET ?",
      p.pageSize,
      p.offset,
    ).map((r) => getBooklist(String(r.id), ctx.user))
    paginated(ctx.res, rows, p, total)
  }, { summary: '书单广场', tags: ['stats'] })

  router.get('/api/v1/random/book', () => {
    const row = get<{ id: string }>("SELECT id FROM books WHERE visibility = 'public' ORDER BY RANDOM() LIMIT 1")
    if (!row) throw new HttpError(404, '书库为空', 'EMPTY_LIBRARY')
    return { id: row.id }
  }, { summary: '随机推荐一本书', tags: ['books'] })
}
