import { HttpError, paginated, type Router } from '../lib/http.ts'
import { body, page, param, query, required, user } from '../lib/params.ts'
import { requireDuty, setDuties } from '../services/staff.service.ts'
import {
  adminOverview,
  broadcast,
  cleanupSearchLogs,
  cleanupSessions,
  createAnnouncement,
  createPromo,
  deleteAnnouncement,
  deletePromo,
  listAdminContent,
  listAdminSessions,
  listAdminUsers,
  listAnnouncements,
  listAuditLogs,
  listPromosAdmin,
  listPromoRequestsAdmin,
  listReports,
  listSearchLogs,
  moderateContent,
  recalculateCounters,
  resolveReport,
  reviewPromoRequest,
  revokeUserSessions,
  schemaStatus,
  updateAdminUser,
  updateAnnouncement,
  updatePromo,
} from '../services/admin.service.ts'

import { pendingApplications, reviewApplication } from '../services/author-application.service.ts'
import { pendingGuides, reviewGuide } from '../services/guide.service.ts'
import { pendingTieba, reviewTieba, tiebaProof } from '../services/tieba.service.ts'
import { confirmNovel, importTargets, previewNovel } from '../services/novel-import.service.ts'
import { saveSiteDisplay, siteDisplay } from '../services/site-display.service.ts'
import { curation, updateCuration } from '../services/curation.service.ts'
import { closureQueue, reviewClosure } from '../services/closure.service.ts'

const ADMIN = { auth: true, admin: true } as const

export function registerAdminRoutes(router: Router): void {
  router.get('/api/v1/admin/closures', ctx => closureQueue(user(ctx)), { ...ADMIN, summary: '注销申请队列' })
  router.patch('/api/v1/admin/closures/:id', ctx => reviewClosure(user(ctx),param(ctx,'id'),body(ctx),ctx.ip), { ...ADMIN, summary: '审核注销申请' })
  router.get('/api/v1/admin/curation', ctx => curation(user(ctx)), { auth: true, summary: '读取书库运营配置', tags: ['admin'] })
  router.patch('/api/v1/admin/curation', ctx => updateCuration(user(ctx), body(ctx), ctx.ip), { auth: true, summary: '更新书库运营配置', tags: ['admin'] })
  router.get('/api/v1/admin/display', ctx => {
    requireDuty(user(ctx), 'operations')
    return siteDisplay()
  }, { auth: true, summary: '站点展示设置（运营）', tags: ['admin'] })
  router.patch('/api/v1/admin/display', ctx => {
    requireDuty(user(ctx), 'operations')
    return saveSiteDisplay(user(ctx), body(ctx), ctx.ip)
  }, { auth: true, summary: '保存站点展示设置（运营）', tags: ['admin'] })
  router.patch('/api/v1/admin/users/:id/duties', ctx => setDuties(user(ctx), param(ctx, 'id'), body(ctx), ctx.ip), {
    ...ADMIN, summary: '更新人员岗位（管理员）', tags: ['admin'],
  })
  router.get('/api/v1/admin/guides', pendingGuides, { ...ADMIN, summary: '收录资料核查队列', tags: ['admin'] })
  router.patch('/api/v1/admin/guides/:id', ctx => reviewGuide(param(ctx, 'id'), user(ctx), body(ctx), ctx.ip), { ...ADMIN, summary: '核查收录资料', tags: ['admin'] })
  router.get('/api/v1/admin/novel-import/books', ctx => importTargets(query(ctx, 'q')), { ...ADMIN, summary: '搜索导入目标作品' })
  router.post('/api/v1/admin/novel-import/preview', ctx => previewNovel(body(ctx).file), { ...ADMIN, summary: '解析小说并预览分章' })
  router.post('/api/v1/admin/novel-import', ctx => confirmNovel(user(ctx), body(ctx), ctx.ip), { ...ADMIN, summary: '分章导入作者存稿箱' })
  router.get('/api/v1/admin/tieba-applications', pendingTieba, { ...ADMIN, summary: '待审核吧友申请', tags: ['admin'] })
  router.get('/api/v1/admin/tieba-applications/:id/proof', ctx => tiebaProof(param(ctx, 'id')), { ...ADMIN, summary: '查看待审吧友截图', tags: ['admin'] })
  router.patch('/api/v1/admin/tieba-applications/:id', (ctx) => reviewTieba(user(ctx), param(ctx, 'id'), body(ctx), ctx.ip), {
    ...ADMIN, summary: '审核吧友身份', tags: ['admin'],
  })
  router.get('/api/v1/admin/author-applications', pendingApplications, {
    ...ADMIN, summary: '待审核作者申请（最早 50 条）', tags: ['admin'],
  })
  router.patch('/api/v1/admin/author-applications/:id', (ctx) =>
    reviewApplication(user(ctx), param(ctx, 'id'), body(ctx), ctx.ip), {
    ...ADMIN, summary: '审核作者申请', tags: ['admin'],
  })

  router.get('/api/v1/admin/overview', () => adminOverview(), { ...ADMIN, summary: '后台概览', tags: ['admin'] })

  /* ── 用户 ── */
  router.get('/api/v1/admin/users', (ctx) => {
    const p = page(ctx, 30)
    const result = listAdminUsers({
      q: query(ctx, 'q'),
      role: query(ctx, 'role'),
      status: query(ctx, 'status'),
      sort: (query(ctx, 'sort') as 'new' | 'exp' | 'followers') ?? 'exp',
      limit: p.pageSize,
      offset: p.offset,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { ...ADMIN, summary: '后台用户列表', tags: ['admin'] })

  router.patch('/api/v1/admin/users/:id', (ctx) => updateAdminUser(user(ctx), param(ctx, 'id'), body(ctx), ctx.ip), {
    ...ADMIN,
    summary: '修改用户角色 / 状态 / 经验',
    tags: ['admin'],
  })

  router.get('/api/v1/admin/users/:id/sessions', (ctx) => listAdminSessions(param(ctx, 'id')), {
    ...ADMIN,
    summary: '查看用户登录设备',
    tags: ['admin'],
  })

  router.post('/api/v1/admin/users/:id/revoke-sessions', (ctx) => revokeUserSessions(user(ctx), param(ctx, 'id'), ctx.ip), {
    ...ADMIN,
    summary: '强制下线用户所有设备',
    tags: ['admin'],
  })

  /* ── 内容审核 ── */
  router.get('/api/v1/admin/content', (ctx) => {
    const type = (query(ctx, 'type') ?? 'comments') as 'comments' | 'posts' | 'reviews'
    if (!['comments', 'posts', 'reviews'].includes(type)) {
      return { items: [], total: 0 }
    }
    const p = page(ctx, 30)
    const result = listAdminContent({
      type,
      status: query(ctx, 'status'),
      q: query(ctx, 'q'),
      limit: p.pageSize,
      offset: p.offset,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { ...ADMIN, summary: '内容审核列表', tags: ['admin'] })

  router.patch('/api/v1/admin/content/:type/:id', (ctx) => {
    const type = param(ctx, 'type') as 'comments' | 'posts' | 'reviews'
    if (!['comments', 'posts', 'reviews'].includes(type)) {
      throw new HttpError(400, '内容类型不正确', 'INVALID_CONTENT_TYPE')
    }
    const input = body(ctx)
    return moderateContent(
      user(ctx),
      type,
      param(ctx, 'id'),
      (input.action as 'hide' | 'restore' | 'delete') ?? 'hide',
      String(input.reason ?? ''),
      ctx.ip,
    )
  }, { ...ADMIN, summary: '隐藏 / 恢复 / 删除内容', tags: ['admin'] })

  /* ── 举报 ── */
  router.get('/api/v1/admin/reports', (ctx) => {
    const p = page(ctx, 30)
    const result = listReports({ status: query(ctx, 'status'), limit: p.pageSize, offset: p.offset })
    paginated(ctx.res, result.items, p, result.total)
  }, { ...ADMIN, summary: '举报列表', tags: ['admin'] })

  router.patch('/api/v1/admin/reports/:id', (ctx) => {
    const input = body(ctx)
    return resolveReport(
      user(ctx),
      param(ctx, 'id'),
      (input.action as 'dismiss' | 'action' | 'reviewing') ?? 'action',
      String(input.note ?? ''),
      ctx.ip,
    )
  }, { ...ADMIN, summary: '处理举报', tags: ['admin'] })

  /* ── 推广位申请 ── */
  router.get('/api/v1/admin/promo-requests', (ctx) => {
    const p = page(ctx, 30)
    const result = listPromoRequestsAdmin({ status: query(ctx, 'status'), limit: p.pageSize, offset: p.offset })
    paginated(ctx.res, result.items, p, result.total)
  }, { ...ADMIN, summary: '推广位申请列表', tags: ['admin'] })

  router.patch('/api/v1/admin/promo-requests/:id', (ctx) => {
    const input = body(ctx)
    return reviewPromoRequest(
      user(ctx),
      param(ctx, 'id'),
      input.action === 'reject' ? 'reject' : 'approve',
      String(input.note ?? ''),
      ctx.ip,
    )
  }, { ...ADMIN, summary: '通过 / 驳回推广位申请', tags: ['admin'] })

  /* ── 公告 ── */
  router.get('/api/v1/admin/announcements', () => listAnnouncements(), {
    ...ADMIN,
    summary: '全部公告（含停用）',
    tags: ['admin'],
  })

  router.post('/api/v1/admin/announcements', (ctx) => {
    const input = body(ctx)
    return createAnnouncement(
      user(ctx),
      {
        tag: input.tag ? String(input.tag) : undefined,
        text: required(input.text, '公告内容不能为空'),
        href: input.href ? String(input.href) : undefined,
        active: input.active === undefined ? true : Boolean(input.active),
        sortOrder: Number(input.sortOrder ?? 0),
      },
      ctx.ip,
    )
  }, { ...ADMIN, summary: '新建公告', tags: ['admin'] })

  router.patch('/api/v1/admin/announcements/:id', (ctx) =>
    updateAnnouncement(user(ctx), param(ctx, 'id'), body(ctx), ctx.ip), {
    ...ADMIN,
    summary: '编辑公告',
    tags: ['admin'],
  })

  router.delete('/api/v1/admin/announcements/:id', (ctx) => deleteAnnouncement(user(ctx), param(ctx, 'id'), ctx.ip), {
    ...ADMIN,
    summary: '删除公告',
    tags: ['admin'],
  })

  /* ── 站内推广位 ── */
  router.get('/api/v1/admin/promos', () => listPromosAdmin(), { ...ADMIN, summary: '推广位管理列表', tags: ['admin'] })

  router.post('/api/v1/admin/promos', (ctx) => createPromo(user(ctx), body(ctx), ctx.ip), {
    ...ADMIN,
    summary: '新建推广位',
    tags: ['admin'],
  })

  router.patch('/api/v1/admin/promos/:id', (ctx) => updatePromo(user(ctx), param(ctx, 'id'), body(ctx), ctx.ip), {
    ...ADMIN,
    summary: '编辑推广位',
    tags: ['admin'],
  })

  router.delete('/api/v1/admin/promos/:id', (ctx) => deletePromo(user(ctx), param(ctx, 'id'), ctx.ip), {
    ...ADMIN,
    summary: '删除推广位',
    tags: ['admin'],
  })

  /* ── 广播 ── */
  router.post('/api/v1/admin/broadcast', (ctx) => {
    const input = body(ctx)
    return broadcast(
      user(ctx),
      {
        title: required(input.title, '标题不能为空'),
        content: required(input.content, '内容不能为空'),
        link: input.link ? String(input.link) : undefined,
        role: input.role ? String(input.role) : undefined,
      },
      ctx.ip,
    )
  }, { ...ADMIN, summary: '站内广播（可按角色）', tags: ['admin'] })

  /* ── 日志 / 运维 ── */
  router.get('/api/v1/admin/audit-logs', (ctx) => {
    const p = page(ctx, 50)
    const result = listAuditLogs({
      action: query(ctx, 'action'),
      actorId: query(ctx, 'actorId'),
      limit: p.pageSize,
      offset: p.offset,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { ...ADMIN, summary: '审计日志', tags: ['admin'] })

  router.get('/api/v1/admin/search-logs', (ctx) => listSearchLogs(Number(query(ctx, 'limit') ?? 50)), {
    ...ADMIN,
    summary: '搜索热词',
    tags: ['admin'],
  })

  router.post('/api/v1/admin/maintenance/recount', (ctx) => recalculateCounters(user(ctx), ctx.ip, query(ctx, 'full') === '1' || query(ctx, 'full') === 'true'), {
    ...ADMIN,
    summary: '重算所有计数与字数',
    tags: ['admin'],
  })

  router.post('/api/v1/admin/maintenance/cleanup', (ctx) => {
    const sessions = cleanupSessions()
    const searches = cleanupSearchLogs(Number(query(ctx, 'searchDays') ?? 90))
    return { sessions, searches }
  }, { ...ADMIN, summary: '清理过期会话与搜索日志', tags: ['admin'] })

  router.get('/api/v1/admin/schema', () => schemaStatus(), { ...ADMIN, summary: '数据库表与完整性检查', tags: ['admin'] })
}
