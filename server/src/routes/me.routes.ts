import { applyForAuthor, latestApplication } from '../services/author-application.service.ts'
import { myTieba, submitTieba, updateVisibility } from '../services/tieba.service.ts'
import { HttpError, paginated, type Router } from '../lib/http.ts'
import { body, page, param, query, queryBool, required, searchQuery, user } from '../lib/params.ts'
import { levelSummary, checkIn, voteQuota } from '../services/level.service.ts'
import {
  addBookmark,
  addNote,
  allProgress,
  bootstrap,
  clearHistory,
  dashboard,
  exportData,
  getProgress,
  getSettings,
  interactions,
  library,
  libraryBooks,
  listBookmarks,
  listHistory,
  listNotes,
  listShelf,
  logReading,
  personalDiscovery,
  pinShelf,
  readingStats,
  removeBookmark,
  removeNote,
  setProgress,
  setShelf,
  updateNote,
  updateShelf,
  updateSettings,
} from '../services/me.service.ts'
import { all, count, get } from '../db/client.ts'
import { dayKey } from '../lib/utils.ts'

function idList(ctx: { query: URLSearchParams }, key: string): string[] | undefined {
  if (!ctx.query.has(key)) return undefined
  return [...new Set(ctx.query.getAll(key).flatMap(value => value.split(',')).map(value => value.trim()).filter(Boolean))].slice(0, 200)
}

export function registerMeRoutes(router: Router): void {
  router.get('/api/v1/me/dashboard', (ctx) => dashboard(user(ctx)), {
    summary: '我的主页概览',
    auth: true,
    tags: ['me'],
  })

  router.get('/api/v1/me/tieba', (ctx) => myTieba(user(ctx).id), { auth: true, summary: '我的吧友认证', tags: ['me'] })
  router.patch('/api/v1/me/tieba/visibility', (ctx) => updateVisibility(user(ctx).id, body(ctx)), { auth: true, summary: '设置主页贴吧资料公开范围', tags: ['me'] })
  router.post('/api/v1/me/tieba', (ctx) => submitTieba(user(ctx).id, body(ctx)), { auth: true, summary: '提交吧友认证', tags: ['me'] })

  router.get('/api/v1/me/author-application', (ctx) => latestApplication(user(ctx).id), {
    auth: true, summary: '查看我的作者申请', tags: ['me'],
  })
  router.post('/api/v1/me/author-application', (ctx) => applyForAuthor(user(ctx), body(ctx).statement), {
    auth: true, summary: '申请作者认证', tags: ['me'],
  })

  /* ── 书架 ── */
  router.get('/api/v1/me/interactions', (ctx) => {
    const filters = {
      userIds: idList(ctx, 'userIds'),
      reviewIds: idList(ctx, 'reviewIds'),
      commentIds: idList(ctx, 'commentIds'),
      listIds: idList(ctx, 'listIds'),
    }
    return interactions(user(ctx).id, Object.values(filters).some(Boolean) ? filters : undefined)
  }, {
    summary: '我的关注、点赞与书单收藏（可按目标范围批量查询）', auth: true, tags: ['me'],
  })
  router.get('/api/v1/me/bootstrap', (ctx) => bootstrap(user(ctx).id), {
    summary: '登录初始化（书架与少量通知状态）', auth: true, tags: ['me'],
  })
  router.get('/api/v1/me/library', (ctx) => library(user(ctx).id, {
    countNotesOnly: query(ctx, 'notes') === 'count', countBookmarksOnly: query(ctx, 'bookmarks') === 'count',
  }), {
    summary: '收藏与阅读位置（笔记、书签可分别仅返回总数）', auth: true, tags: ['me'],
  })
  router.get('/api/v1/me/library/books', (ctx) => libraryBooks(user(ctx).id), {
    summary: '书架展示所需的作品摘要', auth: true, tags: ['me'],
  })
  router.get('/api/v1/me/discovery', ctx => personalDiscovery(user(ctx).id), {
    summary: '继续阅读与个人推荐', auth: true, tags: ['me'],
  })
  router.get('/api/v1/me/shelf', (ctx) => {
    const p = page(ctx, 24)
    const result = listShelf(user(ctx).id, ctx.user, p)
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '我的书架', auth: true, tags: ['me'] })

  router.post('/api/v1/me/shelf/:bookId', (ctx) => setShelf(user(ctx), param(ctx, 'bookId'), true), {
    summary: '加入书架',
    auth: true,
    tags: ['me'],
  })

  router.delete('/api/v1/me/shelf/:bookId', (ctx) => setShelf(user(ctx), param(ctx, 'bookId'), false), {
    summary: '移出书架',
    auth: true,
    tags: ['me'],
  })

  router.patch('/api/v1/me/shelf/:bookId', ctx => ctx.query.has('pinned')
    ? pinShelf(user(ctx), param(ctx, 'bookId'), queryBool(ctx, 'pinned'))
    : updateShelf(user(ctx), param(ctx, 'bookId'), body(ctx)),
  { summary: '置顶、分组、阅读状态与单书提醒', auth: true, tags: ['me'] })

  /* ── 历史 ── */
  router.get('/api/v1/me/history', (ctx) => {
    const p = page(ctx, 30)
    const result = listHistory(user(ctx).id, ctx.user, p)
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '阅读历史', auth: true, tags: ['me'] })

  router.post('/api/v1/me/history/search', (ctx) => {
    const q = searchQuery(ctx, 'INVALID_HISTORY_QUERY')
    const result = listHistory(user(ctx).id, ctx.user, page(ctx, 30), q)
    paginated(ctx.res, result.items, result.page, result.total)
  }, { summary: '搜索我的阅读历史（正文传入 q，留空返回全部）', auth: true, tags: ['me'] })

  router.delete('/api/v1/me/history', (ctx) => clearHistory(user(ctx).id), {
    summary: '清空阅读历史',
    auth: true,
    tags: ['me'],
  })

  router.get('/api/v1/me/progress', (ctx) => allProgress(user(ctx).id), {
    summary: '全部阅读进度',
    auth: true,
    tags: ['me'],
  })

  router.get('/api/v1/me/progress/:bookId', (ctx) => ({
    bookId: param(ctx, 'bookId'),
    progress: getProgress(user(ctx).id, param(ctx, 'bookId')),
  }), { summary: '单本阅读进度', auth: true, tags: ['me'] })

  router.put('/api/v1/me/progress/:bookId', (ctx) => {
    return setProgress(user(ctx), param(ctx, 'bookId'), body(ctx))
  }, { summary: '更新阅读进度', auth: true, tags: ['me'] })

  /* ── 书签 ── */
  router.get('/api/v1/me/bookmarks', (ctx) => {
    const result = listBookmarks(user(ctx).id, query(ctx, 'bookId'), page(ctx, 100), query(ctx, 'chapterId'))
    paginated(ctx.res, result.items, result.page, result.total)
  }, { summary: '我的书签', auth: true, tags: ['me'] })

  router.post('/api/v1/me/bookmarks/search', (ctx) => {
    const q = searchQuery(ctx, 'INVALID_BOOKMARK_QUERY')
    const result = listBookmarks(user(ctx).id, query(ctx, 'bookId'), page(ctx, 30), query(ctx, 'chapterId'), q)
    paginated(ctx.res, result.items, result.page, result.total)
  }, { summary: '按书名、章节名或摘录检索个人书签（JSON 正文传入 q）', auth: true, tags: ['me'] })

  router.post('/api/v1/me/bookmarks', (ctx) => {
    const input = body(ctx)
    return addBookmark(user(ctx), {
      bookId: required(input.bookId, '缺少 bookId'),
      chapterId: required(input.chapterId, '缺少 chapterId'),
      position: input.position,
      excerpt: String(input.excerpt ?? ''),
    })
  }, { summary: '保存指定位置的书签，省略位置时切换旧版章节书签', auth: true, tags: ['me'] })

  router.delete('/api/v1/me/bookmarks/:id', (ctx) => removeBookmark(user(ctx).id, param(ctx, 'id')), {
    summary: '删除书签',
    auth: true,
    tags: ['me'],
  })

  /* ── 笔记 ── */
  router.get('/api/v1/me/notes', (ctx) => {
    const result = listNotes(user(ctx).id, { bookId: query(ctx, 'bookId'), chapterId: query(ctx, 'chapterId'), page: page(ctx, 100) })
    paginated(ctx.res, result.items, result.page, result.total)
  }, { summary: '我的划线笔记（可按作品和章节分页）', auth: true, tags: ['me'] })

  router.post('/api/v1/me/notes/search', (ctx) => {
    const q = searchQuery(ctx, 'INVALID_NOTE_QUERY')
    const result = listNotes(user(ctx).id, { q, page: page(ctx) })
    paginated(ctx.res, result.items, result.page, result.total)
  }, { summary: '搜索我的笔记（正文传入 q，留空返回全部）', auth: true, tags: ['me'] })

  router.post('/api/v1/me/notes', (ctx) => {
    const input = body(ctx)
    return addNote(user(ctx), {
      bookId: required(input.bookId, '缺少 bookId'),
      chapterId: required(input.chapterId, '缺少 chapterId'),
      chapterIndex: input.chapterIndex === undefined ? undefined : Number(input.chapterIndex),
      chapterTitle: input.chapterTitle ? String(input.chapterTitle) : undefined,
      paraIndex: Number(input.paraIndex ?? 0),
      startOffset: input.startOffset == null ? undefined : Number(input.startOffset),
      endOffset: input.endOffset == null ? undefined : Number(input.endOffset),
      text: String(input.text ?? ''),
      thought: String(input.thought ?? ''),
    })
  }, { summary: '添加划线笔记', auth: true, tags: ['me'] })

  router.patch('/api/v1/me/notes/:id', (ctx) => {
    const { thought, expectedUpdatedAt } = body(ctx)
    if (typeof thought !== 'string' || (expectedUpdatedAt !== undefined && typeof expectedUpdatedAt !== 'string')) {
      throw new HttpError(400, '笔记内容或版本格式不正确', 'INVALID_NOTE')
    }
    return updateNote(user(ctx).id, param(ctx, 'id'), thought, expectedUpdatedAt)
  }, { summary: '编辑笔记想法（可传 expectedUpdatedAt 核对版本）', auth: true, tags: ['me'] })

  router.delete('/api/v1/me/notes/:id', (ctx) => removeNote(user(ctx).id, param(ctx, 'id')), {
    summary: '删除笔记',
    auth: true,
    tags: ['me'],
  })

  /* ── 阅读统计 ── */
  router.post('/api/v1/me/reading-log', (ctx) => logReading(user(ctx), Number(body(ctx).minutes ?? 0)), {
    summary: '上报阅读时长（分钟）',
    auth: true,
    tags: ['me'],
  })

  router.get('/api/v1/me/reading-stats', (ctx) => readingStats(user(ctx).id, Number(query(ctx, 'days') ?? 30)), {
    summary: '阅读时长统计',
    auth: true,
    tags: ['me'],
  })

  /* ── 设置 ── */
  router.get('/api/v1/me/settings', (ctx) => getSettings(user(ctx).id), {
    summary: '阅读与界面设置',
    auth: true,
    tags: ['me'],
  })

  router.put('/api/v1/me/settings', (ctx) => {
    const input = body(ctx)
    return updateSettings(user(ctx).id, {
      reader: input.reader && typeof input.reader === 'object' ? (input.reader as Record<string, unknown>) : undefined,
      ui: input.ui && typeof input.ui === 'object' ? (input.ui as Record<string, unknown>) : undefined,
    })
  }, { summary: '保存设置', auth: true, tags: ['me'] })

  /* ── 等级 / 签到 / 投票额度 ── */
  router.get('/api/v1/me/level', (ctx) => levelSummary(user(ctx).id), {
    summary: '等级、经验、任务进度',
    auth: true,
    tags: ['level'],
  })

  router.get('/api/v1/me/tasks', (ctx) => {
    const summary = levelSummary(user(ctx).id)
    return { daily: summary.dailyTasks, growth: summary.growthTasks }
  }, { summary: '任务列表', auth: true, tags: ['level'] })

  router.post('/api/v1/me/checkin', (ctx) => checkIn(user(ctx).id), {
    summary: '每日签到',
    auth: true,
    tags: ['level'],
  })

  router.get('/api/v1/me/vote-quota', (ctx) => voteQuota(user(ctx).id), {
    summary: '今日推荐票额度',
    auth: true,
    tags: ['level'],
  })

  router.get('/api/v1/me/votes', (ctx) => {
    const rows = all<{ book_id: string; amount: number; created_at: string }>(
      'SELECT book_id, amount, created_at FROM votes WHERE user_id = ? AND day = ? ORDER BY created_at DESC',
      user(ctx).id,
      dayKey(),
    )
    return rows.map((r) => ({ bookId: r.book_id, amount: Number(r.amount), createdAt: r.created_at }))
  }, { summary: '今日已投推荐票', auth: true, tags: ['level'] })

  router.get('/api/v1/me/urges', (ctx) => {
    const rows = all<{ book_id: string; created_at: string }>(
      'SELECT book_id, created_at FROM book_urges WHERE user_id = ? AND day = ? ORDER BY created_at DESC',
      user(ctx).id,
      dayKey(),
    )
    return rows.map((r) => ({ bookId: r.book_id, createdAt: r.created_at }))
  }, { summary: '今日催更记录', auth: true, tags: ['level'] })

  /* ── 数据导出 / 注销 ── */
  router.get('/api/v1/me/export', (ctx) => exportData(user(ctx)), {
    summary: '导出个人数据（JSON）',
    auth: true,
    tags: ['me'],
  })

  router.post('/api/v1/me/delete', () => {
    throw new HttpError(410, '旧注销接口已下线，请前往账号安全使用正式注销申请流程', 'LEGACY_ENDPOINT_REMOVED')
  }, {
    summary: '已下线（请使用 POST /api/v1/auth/closure）',
    auth: true,
    tags: ['me'],
    hidden: true,
  })

  router.get('/api/v1/me/notifications/unread', (ctx) => ({
    count: count('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', user(ctx).id),
  }), { summary: '未读通知数', auth: true, tags: ['notifications'] })

  router.get('/api/v1/me/checkins', (ctx) => {
    const rows = all<{ day: string; reward: number; streak: number }>(
      'SELECT day, reward, streak FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 60',
      user(ctx).id,
    )
    const total = count('SELECT COUNT(*) AS n FROM checkins WHERE user_id = ?', user(ctx).id)
    return { total, items: rows.map((r) => ({ day: r.day, reward: Number(r.reward), streak: Number(r.streak) })) }
  }, { summary: '签到记录', auth: true, tags: ['level'] })

  router.get('/api/v1/me/summary', (ctx) => {
    const id = user(ctx).id
    const row = get<{ exp: number; followers_count: number; following_count: number }>(
      'SELECT exp, followers_count, following_count FROM users WHERE id = ?',
      id,
    )
    return {
      exp: Number(row?.exp ?? 0),
      followers: Number(row?.followers_count ?? 0),
      following: Number(row?.following_count ?? 0),
      shelf: count('SELECT COUNT(*) AS n FROM shelf_items WHERE user_id = ?', id),
      unread: count('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', id),
    }
  }, { summary: '个人状态摘要', auth: true, tags: ['me'] })
}
