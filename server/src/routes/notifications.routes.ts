import { get } from '../db/client.ts'
import { notificationTypes, retentionDays } from '../../../shared/contracts/notifications.ts'
import { HttpError, paginated, type Context, type Router } from '../lib/http.ts'
import { body, page, param, query, searchQuery, user } from '../lib/params.ts'
import { subscribe } from '../lib/sse.ts'
import { consumeStreamTicketWithSession, issueStreamTicket } from '../lib/stream-tickets.ts'
import { extractBearer } from '../lib/auth.ts'
import { cookieToken } from '../lib/session.ts'
import {
  clearRead,
  noticePage,
  notificationCounts,
  batchNotifications,
  getPrefs,
  listNotifications,
  markAllRead,
  markRead,
  pushNotification,
  removeNotification,
  unreadCount,
  updatePrefs,
} from '../services/notification.service.ts'

function inbox(ctx: Context, q?: string) {
  return noticePage(user(ctx).id, {
    ...page(ctx, 20),
    type: query(ctx, 'type'),
    unread: query(ctx, 'unread') === '1',
    through: ctx.query.has('through') ? Number(query(ctx, 'through')) : undefined,
    q,
  })
}

export function registerNotificationRoutes(router: Router): void {
  router.get('/api/v1/notifications', (ctx) => {
    const p = page(ctx, 20)
    const me = user(ctx).id
    const result = listNotifications(me, {
      type: query(ctx, 'type'),
      unread: query(ctx, 'unread') === '1' || query(ctx, 'unread') === 'true',
      page: p.page,
      pageSize: p.pageSize,
      offset: p.offset,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '通知列表（可按类型 / 未读筛选）', auth: true, tags: ['notifications'] })

  router.get('/api/v1/notifications/counts', (ctx) => {
    const counts = notificationCounts(user(ctx).id)
    return { unread: counts.all, byType: counts }
  }, { summary: '未读通知分类计数', auth: true, tags: ['notifications'] })

  router.get('/api/v1/notifications/inbox', ctx => inbox(ctx),
    { auth: true, summary: '分页通知与全量未读数', tags: ['notifications'] })
  router.post('/api/v1/notifications/inbox/search', ctx => inbox(ctx, searchQuery(ctx, 'INVALID_NOTICE_QUERY').trim() || undefined),
    { auth: true, summary: '搜索本人通知标题与正文（JSON 正文传入 q）', tags: ['notifications'] })
  router.post('/api/v1/notifications/batch',ctx => batchNotifications(user(ctx).id,body(ctx)),{ auth:true,summary:'批量已读、未读或删除',tags:['notifications'] })

  router.post('/api/v1/notifications/stream-ticket', (ctx) => {
    ctx.res.setHeader('cache-control', 'no-store')
    const credential = extractBearer(String(ctx.req.headers.authorization)) ?? cookieToken(ctx.req)
    if (!credential) throw new HttpError(401,'请重新登录','UNAUTHORIZED')
    return issueStreamTicket(credential)
  }, { summary: '签发 30 秒有效的一次性通知连接凭证', auth: true, tags: ['notifications'] })

  router.get('/api/v1/notifications/stream', (ctx) => {
    const ticket = query(ctx,'ticket')
    const streamAuth = ticket ? consumeStreamTicketWithSession(ticket) : (ctx.user ? { user: ctx.user, sessionId: ctx.sessionId } : null)
    if (!streamAuth || (ctx.user && ctx.user.id !== streamAuth.user.id)) throw new HttpError(401,'通知会话已变化','UNAUTHORIZED')
    subscribe(streamAuth.user.id, ctx.res, streamAuth.sessionId)
    return undefined
  }, { summary: 'SSE 实时通知流（EventSource 使用一次性 ?ticket=）', tags: ['notifications'] })

  router.get('/api/v1/notifications/prefs', (ctx) => getPrefs(user(ctx).id), {
    summary: '通知偏好',
    auth: true,
    tags: ['notifications'],
  })

  router.put('/api/v1/notifications/prefs', (ctx) => {
    const input = body(ctx)
    const patch: Record<string, unknown> = {}
    for (const key of [...notificationTypes, 'quiet', 'emailDigest']) {
      if (input[key] !== undefined) {
        if (typeof input[key] !== 'boolean') throw new HttpError(400,'通知开关无效','INVALID_PREFS')
        patch[key] = input[key]
      }
    }
    if (input.retentionDays !== undefined) {
      if (!retentionDays.some(days => input.retentionDays === days)) throw new HttpError(400,'清理周期无效','INVALID_PREFS')
      patch.retentionDays = input.retentionDays
    }
    for (const key of ['quietStart', 'quietEnd']) {
      if (input[key] !== undefined) {
        const value = String(input[key])
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new HttpError(400, '时间格式应为 HH:MM', 'INVALID_TIME')
        patch[key] = value
      }
    }
    return updatePrefs(user(ctx).id, patch as never)
  }, { summary: '保存通知偏好', auth: true, tags: ['notifications'] })

  router.post('/api/v1/notifications/:id/read', (ctx) => {
    const ok = markRead(user(ctx).id, param(ctx, 'id'))
    if (!ok) throw new HttpError(404, '通知不存在', 'NOTIFICATION_NOT_FOUND')
    return { read: true }
  }, { summary: '标记单条已读', auth: true, tags: ['notifications'] })

  router.post('/api/v1/notifications/read-all', (ctx) => ({
    marked: markAllRead(user(ctx).id, query(ctx, 'type')),
  }), { summary: '全部标记已读（可按类型）', auth: true, tags: ['notifications'] })

  router.post('/api/v1/notifications/read-batch', (ctx) => {
    const ids = body(ctx).ids
    if (!Array.isArray(ids) || ids.length === 0) throw new HttpError(400, 'ids 不能为空', 'MISSING_FIELD')
    let marked = 0
    for (const id of ids.slice(0, 200)) {
      if (markRead(user(ctx).id, String(id))) marked += 1
    }
    return { marked }
  }, { summary: '批量标记已读', auth: true, tags: ['notifications'] })

  router.delete('/api/v1/notifications/read', (ctx) => ({ deleted: clearRead(user(ctx).id) }), {
    summary: '清空已读通知',
    auth: true,
    tags: ['notifications'],
  })

  router.delete('/api/v1/notifications/:id', (ctx) => {
    const ok = removeNotification(user(ctx).id, param(ctx, 'id'))
    if (!ok) throw new HttpError(404, '通知不存在', 'NOTIFICATION_NOT_FOUND')
    return { deleted: true }
  }, { summary: '删除通知', auth: true, tags: ['notifications'] })

  router.post('/api/v1/notifications/simulate', (ctx) => {
    if (process.env.NODE_ENV === 'production' || process.env.ALLOW_DEMO_NOTIFICATIONS === 'false') {
      throw new HttpError(403, '实时互动模拟已关闭', 'DEMO_DISABLED')
    }
    const me = user(ctx)
    const actors = ['u_r1', 'u_r2', 'u_r3', 'u_r4', 'u_r5', 'u_r6', 'u_r7', 'u_r8', 'u_r9', 'u_r10']
    const actor = actors[Math.floor(Math.random() * actors.length)]!
    const actorRow = get<{ name: string }>('SELECT name FROM users WHERE id = ?', actor)
    const name = actorRow?.name ?? '书友'
    const roll = Math.random()
    const link = roll < 0.4 ? '/community' : '/book/b1'
    return pushNotification({
      userId: me.id,
      type: roll < 0.35 ? 'like' : roll < 0.6 ? 'comment' : roll < 0.8 ? 'follow' : 'mention',
      title:
        roll < 0.35
          ? `${name} 赞了你的段评`
          : roll < 0.6
            ? `${name} 回复了你`
            : roll < 0.8
              ? `${name} 关注了你`
              : `${name} 在动态里提到了你`,
      content: '这是一条用于联调的模拟通知。',
      actorId: actor,
      link,
    })
  }, { summary: '模拟一条实时互动通知（演示 / 联调用）', auth: true, tags: ['notifications'] })

  router.post('/api/v1/notifications/test', (ctx) => {
    if (process.env.NODE_ENV === 'production') throw new HttpError(403, '测试通知已关闭', 'DEMO_DISABLED')
    const me = user(ctx)
    const input = body(ctx)
    return pushNotification({
      userId: me.id,
      type: 'system',
      title: String(input.title ?? '测试通知'),
      content: String(input.content ?? '来自 API 的测试通知'),
      link: input.link ? String(input.link) : undefined,
    })
  }, { summary: '给自己发一条测试通知', auth: true, tags: ['notifications'] })

  // 兼容：删除通知的别名
  router.post('/api/v1/notifications/:id/delete', (ctx) => {
    const ok = removeNotification(user(ctx).id, param(ctx, 'id'))
    if (!ok) throw new HttpError(404, '通知不存在', 'NOTIFICATION_NOT_FOUND')
    return { deleted: true }
  }, { summary: '删除通知（POST 别名）', auth: true, tags: ['notifications'] })

  router.get('/api/v1/notifications/unread-count', (ctx) => ({ count: unreadCount(user(ctx).id) }), {
    summary: '未读数量',
    auth: true,
    tags: ['notifications'],
  })

  router.post('/api/v1/notifications/mark-read', (ctx) => {
    const input = body(ctx)
    const ids = Array.isArray(input.ids) ? input.ids.map(String) : []
    let marked = 0
    for (const id of ids.slice(0, 200)) if (markRead(user(ctx).id, id)) marked += 1
    return { marked }
  }, { summary: '批量已读（兼容接口）', auth: true, tags: ['notifications'] })

}
