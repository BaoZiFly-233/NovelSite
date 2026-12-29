import { HttpError, paginated, type Router } from '../lib/http.ts'
import { page, param, query, queryInt, user, body } from '../lib/params.ts'
import { bookDto } from '../services/catalog.service.ts'
import { listPosts, listReviews, listBooklists } from '../services/social.service.ts'
import { getUser, listFollows, listUsers, toggleFollow, updateProfile, userStats } from '../services/user.service.ts'
import { all, count, get } from '../db/client.ts'
import { readPage } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

export function registerUserRoutes(router: Router): void {
  router.get(
    '/api/v1/users',
    (ctx) => {
      const p = page(ctx, 24)
      const result = listUsers({
        q: query(ctx, 'q'),
        role: query(ctx, 'role'),
        sort: (query(ctx, 'sort') as 'exp' | 'followers' | 'new') ?? 'exp',
        limit: p.pageSize,
        offset: p.offset,
      })
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '用户列表 / 搜索', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id',
    (ctx) => getUser(param(ctx, 'id'), ctx.user),
    { summary: '用户主页', tags: ['users'] },
  )

  router.patch(
    '/api/v1/users/me',
    (ctx) => updateProfile(user(ctx), body(ctx)),
    { summary: '更新个人资料', auth: true, tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/stats',
    (ctx) => userStats(param(ctx, 'id'), ctx.user),
    { summary: '用户统计', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/followers',
    (ctx) => listFollows(param(ctx, 'id'), 'followers', ctx.user, queryInt(ctx, 'limit', 50)),
    { summary: '粉丝列表', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/following',
    (ctx) => listFollows(param(ctx, 'id'), 'following', ctx.user, queryInt(ctx, 'limit', 50)),
    { summary: '关注列表', tags: ['users'] },
  )

  router.post(
    '/api/v1/users/:id/follow',
    (ctx) => toggleFollow(user(ctx), param(ctx, 'id')),
    { summary: '关注 / 取消关注', auth: true, tags: ['users'] },
  )

  router.delete(
    '/api/v1/users/:id/follow',
    (ctx) => toggleFollow(user(ctx), param(ctx, 'id')),
    { summary: '取消关注（与 POST 等价）', auth: true, tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/books',
    (ctx) => {
      const p = page(ctx, 24)
      const total = count(
        "SELECT COUNT(*) AS n FROM books WHERE author_id = ? AND visibility = 'public'",
        param(ctx, 'id'),
      )
      const rows = all(
        "SELECT * FROM books WHERE author_id = ? AND visibility = 'public' ORDER BY updated_at DESC LIMIT ? OFFSET ?",
        param(ctx, 'id'),
        p.pageSize,
        p.offset,
      )
      paginated(ctx.res, rows.map((r) => bookDto(r as never, ctx.user)), p, total)
    },
    { summary: '用户的作品', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/posts',
    (ctx) => {
      const p = page(ctx, 20)
      const result = listPosts({
        authorId: param(ctx, 'id'),
        sort: (query(ctx, 'sort') as 'hot' | 'new') ?? 'new',
        limit: p.pageSize,
        offset: p.offset,
        viewer: ctx.user,
      })
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '用户的动态', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/reviews',
    (ctx) => {
      const p = page(ctx, 20)
      const result = listReviews({
        authorId: param(ctx, 'id'),
        sort: (query(ctx, 'sort') as 'hot' | 'new' | 'rating') ?? 'new',
        limit: p.pageSize,
        offset: p.offset,
        viewer: ctx.user,
      })
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '用户的书评', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/booklists',
    (ctx) => {
      const p = page(ctx, 20)
      const result = listBooklists({
        creatorId: param(ctx, 'id'),
        sort: (query(ctx, 'sort') as 'hot' | 'new' | 'saves') ?? 'new',
        limit: p.pageSize,
        offset: p.offset,
        viewer: ctx.user,
      })
      paginated(ctx.res, result.items, p, result.total)
    },
    { summary: '用户的书单', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/activity',
    (ctx) => {
      const id = param(ctx, 'id')
      const p = readPage(ctx.query, 20)
      const visibleComment = `(
        (c.target_type = 'post' AND EXISTS(SELECT 1 FROM posts pt WHERE pt.id = c.target_id AND pt.status = 'visible'))
        OR (c.target_type = 'review' AND EXISTS(SELECT 1 FROM reviews rv JOIN books bk ON bk.id = rv.book_id WHERE rv.id = c.target_id AND rv.status = 'visible' AND bk.visibility = 'public'))
        OR (c.target_type = 'chapter' AND EXISTS(SELECT 1 FROM chapters ch JOIN books bk ON bk.id = ch.book_id WHERE ch.id = c.target_id AND ch.status = 'published' AND bk.visibility = 'public'))
        OR (c.target_type = 'paragraph' AND EXISTS(SELECT 1 FROM chapters ch JOIN books bk ON bk.id = ch.book_id WHERE ch.id = c.chapter_id AND ch.status = 'published' AND bk.visibility = 'public'))
      )`
      const visibleReview = "EXISTS(SELECT 1 FROM books bk WHERE bk.id = r.book_id AND bk.visibility = 'public')"
      const rows = all<{ kind: string; at: string; payload: string }>(
        `SELECT 'post' AS kind, created_at AS at, id AS payload FROM posts WHERE author_id = ? AND status = 'visible'
         UNION ALL
         SELECT 'comment' AS kind, c.created_at AS at, c.id AS payload FROM comments c WHERE c.author_id = ? AND c.status = 'visible' AND ${visibleComment}
         UNION ALL
         SELECT 'review' AS kind, r.created_at AS at, r.id AS payload FROM reviews r WHERE r.author_id = ? AND r.status = 'visible' AND ${visibleReview}
         ORDER BY at DESC LIMIT ? OFFSET ?`,
        id,
        id,
        id,
        p.pageSize,
        p.offset,
      )
      const total =
        count("SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND status = 'visible'", id) +
        count(`SELECT COUNT(*) AS n FROM comments c WHERE c.author_id = ? AND c.status = 'visible' AND ${visibleComment}`, id) +
        count(`SELECT COUNT(*) AS n FROM reviews r WHERE r.author_id = ? AND r.status = 'visible' AND ${visibleReview}`, id)
      paginated(
        ctx.res,
        rows.map((r) => ({ kind: r.kind, at: r.at, id: r.payload })),
        p,
        total,
      )
    },
    { summary: '用户最近活动时间线', tags: ['users'] },
  )

  router.get(
    '/api/v1/users/:id/reading-stats',
    (ctx) => {
      const targetId = param(ctx, 'id')
      const current = user(ctx)
      if (current.id !== targetId && current.role !== 'admin') {
        throw new HttpError(403, '仅本人或管理员可查看阅读统计', 'FORBIDDEN')
      }
      return userStats(targetId, current)
    },
    { summary: '用户阅读统计（仅本人或管理员）', auth: true, tags: ['users'] },
  )

  router.get('/api/v1/me/follow-status/:id', (ctx) => {
    const me = ctx.user as AuthUser | null
    if (!me) return { following: false }
    const target = param(ctx, 'id')
    const following = !!get('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?', me.id, target)
    return { following }
  })
}
