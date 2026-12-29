import { createHash, timingSafeEqual } from 'node:crypto'
import { config } from '../config.ts'
import { count, get } from '../db/client.ts'
import { HttpError, sendJson, sendText, type Context, type Router } from '../lib/http.ts'
import { body, page, param, query, required, user } from '../lib/params.ts'
import { operationalMetrics, prometheusMetrics } from '../lib/operational-metrics.ts'
import { connectedUsers } from '../lib/sse.ts'
import { nowIso } from '../lib/utils.ts'
import { processImage } from '../services/upload.service.ts'
import { readChapterArt } from '../services/illustration.service.ts'
import { promoStats, cancelMyPromoRequest, getMyPromoRequest, listAnnouncements, listCredits, listMyPromoRequests, listPromoSlots, listPromos, submitPromoRequest } from '../services/promo.service.ts'
import { categorySettings } from '../services/curation.service.ts'
import { overviewStats, topicList } from '../services/catalog.service.ts'
import { cachedResponse } from '../lib/cached-response.ts'
import { assignTicket, createTicket, supportInbox, tickets, ticketThread, replyTicket } from '../services/support.service.ts'
import { sendReplyMail } from '../services/support-mail.service.ts'

import { siteIdentity as SITE } from '../../../shared/contracts/site.ts'

const UPLOAD_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
}

function matchesImageType(buffer: Buffer, mime: string): boolean {
  switch (mime) {
    case 'image/png':
      return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    case 'image/jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6))
    case 'image/webp':
      return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
    default:
      return false
  }
}

export function registerMiscRoutes(router: Router): void {
  const support = { auth: true, tags: ['support'] }
  router.post('/api/v1/support', ctx => createTicket(user(ctx), body(ctx)), { ...support, summary: '提交反馈' })
  router.get('/api/v1/support', ctx => {
    const { offset, pageSize } = page(ctx, 20)
    return tickets(user(ctx), offset, pageSize, query(ctx, 'ticket'), query(ctx, 'scope') === 'mine')
  }, { ...support, summary: '可查看的反馈' })
  router.get('/api/v1/support/inbox', ctx => {
    const { offset, pageSize } = page(ctx, 20)
    return supportInbox(user(ctx), offset, pageSize, ctx.query)
  }, { ...support, summary: '客服收件箱' })
  router.patch('/api/v1/support/:id/assignment', ctx => assignTicket(user(ctx), param(ctx,'id'), body(ctx)), { ...support, summary: '领取、转交或释放反馈' })
  router.post('/api/v1/support/:id/mail/:message', ctx => sendReplyMail(user(ctx), param(ctx,'id'), Number(param(ctx,'message')), true), { ...support, summary: '重试明确失败的邮件' })
  router.get('/api/v1/support/:id', ctx => ticketThread(user(ctx), param(ctx,'id')), { ...support, summary: '反馈记录' })
  router.post('/api/v1/support/:id', ctx => replyTicket(user(ctx), param(ctx,'id'), body(ctx)), { ...support, summary: '回复反馈' })
  /* ── 站点信息 ── */
  router.get('/api/v1/site', (ctx) => cachedResponse(ctx, 'site:all', () => ({
    site: SITE,
    categories: categorySettings().filter(item => item.enabled).map(item => item.id),
    announcements: listAnnouncements(),
    promoSlots: listPromoSlots(),
    stats: overviewStats(),
    version: '1.0.0',
  })), { summary: '站点信息 / 导航 / 公告聚合', tags: ['site'] })

  router.get('/api/v1/promos', (ctx) => listPromos(query(ctx, 'position')), {
    summary: '站内推广位',
    tags: ['promos'],
  })

  router.get('/api/v1/promo-slots', () => listPromoSlots(), { summary: '推广位申请说明', tags: ['promos'] })

  router.get('/api/v1/credits', () => listCredits(), { summary: '共建者鸣谢', tags: ['promos'] })

  router.get('/api/v1/announcements', () => listAnnouncements(), { summary: '站内公告', tags: ['site'] })

  router.get('/api/v1/topics/hot', () => topicList(), { summary: '热门话题（别名）', tags: ['topics'] })

  router.get('/api/v1/stats/promos', () => promoStats(), { summary: '推广位统计', tags: ['promos'] })

  /* ── 推广位申请 ── */
  router.post('/api/v1/promo-requests', (ctx) => {
    const input = body(ctx)
    return submitPromoRequest(user(ctx), {
      kind: String(input.kind ?? 'book'),
      title: required(input.title, '请输入标题'),
      slot: required(input.slot, '请选择推广位'),
      dateRange: String(input.dateRange ?? ''),
      reason: required(input.reason, '请填写申请理由'),
      contact: String(input.contact ?? ''),
    })
  }, { summary: '提交推广位申请', auth: true, tags: ['promos'] })

  router.get('/api/v1/me/promo-requests', (ctx) => {
    const p = page(ctx, 20)
    const result = listMyPromoRequests(user(ctx).id, p)
    return result
  }, { summary: '我的推广位申请', auth: true, tags: ['promos'] })

  router.get('/api/v1/me/promo-requests/:id', (ctx) => getMyPromoRequest(user(ctx).id, param(ctx, 'id')), {
    summary: '推广位申请详情',
    auth: true,
    tags: ['promos'],
  })

  router.delete('/api/v1/me/promo-requests/:id', (ctx) => cancelMyPromoRequest(user(ctx).id, param(ctx, 'id')), {
    summary: '撤回待审核申请',
    auth: true,
    tags: ['promos'],
  })

  /* ── 上传 ── */
  async function upload(ctx: Context, comic = false) {
    const me = user(ctx)
    const input = body(ctx)
    const purpose = comic ? 'comic' : String(input.purpose ?? 'image')
    if (purpose === 'comic' && me.role !== 'author' && me.role !== 'admin') throw new HttpError(403, '请先通过作者身份审核', 'AUTHOR_REQUIRED')
    const fileInput = input.file instanceof File ? input.file : null
    const mime = String(fileInput?.type ?? input.mimeType ?? '').toLowerCase()
    if (!Object.hasOwn(UPLOAD_MIME, mime)) throw new HttpError(400, '只支持 PNG / JPEG / WebP / GIF 图片', 'INVALID_MIME')
    let buffer: Buffer
    if (fileInput) {
      if (fileInput.size > 4 * 1024 * 1024) throw new HttpError(413, '图片不能超过 4MB', 'FILE_TOO_LARGE')
      buffer = Buffer.from(await fileInput.arrayBuffer())
    } else {
      const raw = String(input.data ?? '')
      const base64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw
      if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new HttpError(400, '文件数据格式不正确', 'INVALID_DATA')
      buffer = Buffer.from(base64, 'base64')
    }
    if (!buffer.length) throw new HttpError(400, '文件为空', 'EMPTY_FILE')
    if (buffer.length > 4 * 1024 * 1024) throw new HttpError(413, '图片不能超过 4MB', 'FILE_TOO_LARGE')
    if (!matchesImageType(buffer, mime)) throw new HttpError(400, '文件内容与图片类型不符', 'INVALID_IMAGE')
    if (!['image', 'avatar', 'cover', 'banner', 'comic'].includes(purpose)) throw new HttpError(400, '图片用途不正确', 'INVALID_PURPOSE')
    return processImage(buffer, me.id, purpose)
  }
  router.post('/api/v1/uploads', ctx => upload(ctx), { summary: '上传图片（multipart file / 兼容 base64 JSON）', auth: true, tags: ['uploads'] })
  router.post('/api/v1/creator/comic-pages', ctx => upload(ctx, true), { summary: '上传插画或漫画画页', auth: true, tags: ['creator'] })
  router.get('/api/v1/art/:hash', async ctx => {
    const bytes = await readChapterArt(ctx.user, param(ctx, 'hash'))
    sendText(ctx.res, 200, bytes, 'image/webp', { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' })
  }, { summary: '按章节公开状态与投稿权限显示插画', tags: ['uploads'] })

  router.get('/api/v1/uploads/limits', () => ({
    maxBytes: 4 * 1024 * 1024,
    mimeTypes: Object.keys(UPLOAD_MIME),
    transport: 'multipart/form-data: file；兼容 JSON { mimeType, data(base64) }',
  }), { summary: '上传限制说明', tags: ['uploads'] })

  /* ── 健康检查 / 指标 ── */
  router.get('/api/health', () => {
    const dbOk = (() => {
      try {
        get('SELECT 1')
        return true
      } catch {
        return false
      }
    })()
    return {
      status: dbOk ? 'ok' : 'degraded',
      env: config.env,
      uptimeSeconds: Math.floor(process.uptime()),
      db: dbOk,
      sseClients: connectedUsers(),
      now: nowIso(),
    }
  }, { summary: '健康检查', tags: ['ops'] })

  router.get('/api/ready', () => {
    const books = count('SELECT COUNT(*) AS n FROM books')
    const users = count('SELECT COUNT(*) AS n FROM users')
    return {
      ready: books > 0 && users > 0,
      books,
      users,
      seedVersion: get<{ value: string }>("SELECT value FROM meta WHERE key = 'seed_version'")?.value ?? null,
    }
  }, { summary: '就绪检查', tags: ['ops'] })

  router.get('/api/metrics', (ctx) => {
    const token = process.env.METRICS_TOKEN
    const remote = ctx.req.socket.remoteAddress ?? ''
    const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
    if (token) {
      const provided = typeof ctx.req.headers['x-metrics-token'] === 'string' ? ctx.req.headers['x-metrics-token'] : ''
      const expectedDigest = createHash('sha256').update(token).digest()
      const providedDigest = createHash('sha256').update(provided).digest()
      if (!provided || !timingSafeEqual(expectedDigest, providedDigest)) {
        throw new HttpError(403, '需要 metrics token', 'FORBIDDEN')
      }
    } else if (!isLocal && config.env === 'production') {
      throw new HttpError(403, '生产环境请配置 METRICS_TOKEN', 'FORBIDDEN')
    }
    ctx.res.setHeader('cache-control', 'no-store')
    if (ctx.query.get('format') === 'prom') {
      sendText(ctx.res, 200, prometheusMetrics(), 'text/plain; version=0.0.4; charset=utf-8')
      return undefined
    }
    return operationalMetrics()
  }, { summary: '运行指标', tags: ['ops'] })

  router.get('/api/v1/stats/live', () => ({
    sseClients: connectedUsers(),
    onlineSessions: count(
      'SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE revoked_at IS NULL AND last_used_at >= ?',
      new Date(Date.now() - 15 * 60_000).toISOString(),
    ),
    recentComments: count('SELECT COUNT(*) AS n FROM comments WHERE created_at >= ?', new Date(Date.now() - 3600_000).toISOString()),
    recentPosts: count('SELECT COUNT(*) AS n FROM posts WHERE created_at >= ?', new Date(Date.now() - 3600_000).toISOString()),
    serverTime: nowIso(),
  }), { summary: '实时在线与互动', tags: ['ops'] })

  /* ── OpenAPI / 文档 ── */
  router.get(
    '/api/openapi.json',
    (ctx) => {
      const paths: Record<string, Record<string, unknown>> = {}
      for (const route of ctxRouter.list) {
        if (route.meta.hidden) continue
        const key = route.pattern.replace(/:([A-Za-z0-9_]+)/g, '{$1}')
        const method = route.method.toLowerCase()
        const parameters = [...route.pattern.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => ({
          name: m[1],
          in: 'path',
          required: true,
          schema: { type: 'string' },
        }))
        paths[key] ??= {}
        paths[key][method] = {
          summary: route.meta.summary ?? route.pattern,
          tags: route.meta.tags ?? [],
          security: route.meta.auth ? [{ bearerAuth: [] }] : [],
          parameters,
          responses: {
            200: { description: '成功' },
            401: { description: '未登录或令牌失效' },
            403: { description: '无权限' },
            404: { description: '资源不存在' },
          },
        }
      }
      const document = {
        openapi: '3.1.0',
        info: {
          title: 'ML 据点 API',
          version: '1.0.0',
          description: '有男不玩ML 原创作品据点的后端 API。鉴权使用 Bearer 令牌（会话令牌，服务端可撤销）。',
        },
        servers: [{ url: `http://localhost:${config.port}` }],
        components: {
          securitySchemes: {
            bearerAuth: { type: 'http', scheme: 'bearer' },
          },
        },
        paths,
      }
      sendJson(ctx.res, 200, document)
      return undefined
    },
    { summary: 'OpenAPI 3.1 文档', tags: ['docs'] },
  )

  router.get(
    '/api/docs',
    (ctx) => {
      const groups = new Map<string, Array<{ method: string; pattern: string; summary: string; auth: boolean }>>()
      for (const route of ctxRouter.list) {
        if (route.meta.hidden) continue
        const tag = route.meta.tags?.[0] ?? 'other'
        const list = groups.get(tag) ?? []
        list.push({
          method: route.method,
          pattern: route.pattern,
          summary: route.meta.summary ?? '',
          auth: !!route.meta.auth,
        })
        groups.set(tag, list)
      }
      const sections = [...groups.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(
          ([tag, routes]) => `
          <section>
            <h2>${escapeHtml(tag)}</h2>
            <table>
              <thead><tr><th>方法</th><th>路径</th><th>说明</th><th>鉴权</th></tr></thead>
              <tbody>
                ${routes
                  .map(
                    (r) => `<tr>
                      <td><span class="method ${r.method.toLowerCase()}">${r.method}</span></td>
                      <td><code>${escapeHtml(r.pattern)}</code></td>
                      <td>${escapeHtml(r.summary)}</td>
                      <td>${r.auth ? '需要' : '公开'}</td>
                    </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
          </section>`,
        )
        .join('')
      const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ML 据点 API 文档</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Noto Sans SC", sans-serif; line-height: 1.65; }
  header { padding: 48px 24px 24px; max-width: 1120px; margin: 0 auto; }
  main { max-width: 1120px; margin: 0 auto; padding: 0 24px 64px; }
  h1 { margin: 0 0 8px; font-size: 30px; letter-spacing: -0.02em; }
  h2 { margin: 40px 0 12px; font-size: 18px; text-transform: uppercase; letter-spacing: .06em; opacity: .75; }
  p.lead { color: #888; margin: 0; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit,minmax(240px,1fr)); gap: 12px; margin-top: 24px; }
  .card { border: 1px solid color-mix(in srgb, currentColor 14%, transparent); border-radius: 10px; padding: 14px 16px; }
  .card b { display: block; margin-bottom: 4px; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
  pre { background: color-mix(in srgb, currentColor 6%, transparent); padding: 16px; border-radius: 10px; overflow: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent); vertical-align: top; }
  th { font-weight: 600; opacity: .7; font-size: 12px; letter-spacing: .05em; text-transform: uppercase; }
  .method { display: inline-block; min-width: 64px; text-align: center; padding: 1px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; letter-spacing: .04em; }
  .get { background: #0284c7; color: white; }
  .post { background: #059669; color: white; }
  .put { background: #d97706; color: white; }
  .patch { background: #7c3aed; color: white; }
  .delete { background: #dc2626; color: white; }
  a { color: inherit; }
</style>
</head>
<body>
<header>
  <h1>ML 据点 API</h1>
  <p class="lead">v1 · ${ctxRouter.list.length} 个接口 · OpenAPI: <a href="/api/openapi.json">/api/openapi.json</a></p>
  <div class="cards">
    <div class="card"><b>鉴权</b><code>Authorization: Bearer &lt;token&gt;</code><br>先调用 <code>POST /api/v1/auth/login</code>。</div>
    <div class="card"><b>响应格式</b><code>{ data, meta? }</code><br>错误：<code>{ error: { code, message }, requestId }</code></div>
    <div class="card"><b>实时通知</b><code>POST /api/v1/notifications/stream-ticket</code><br>使用一次性 ticket 连接 SSE，事件名 <code>notification</code>。</div>
    <div class="card"><b>分页</b><code>?page=1&amp;pageSize=20</code><br>meta 含 total / totalPages / hasMore。</div>
  </div>
</header>
<main>
  <h2>快速开始</h2>
<pre># 登录
curl -s -X POST http://localhost:${config.port}/api/v1/auth/login \\
  -H 'content-type: application/json' \\
  -d '{"login":"你的账号","password":"你的密码"}'

# 带令牌访问
curl -s http://localhost:${config.port}/api/v1/me/level \\
  -H "authorization: Bearer $TOKEN"</pre>
  ${sections}
</main>
</body>
</html>`
      ctx.res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      ctx.res.end(html)
      return undefined
    },
    { summary: '人类可读 API 文档', tags: ['docs'] },
  )
}

// 文档需要读取完整路由表，index.ts 在注册前注入
let ctxRouter: Router = null as unknown as Router
export function setDocsRouter(router: Router): void {
  ctxRouter = router
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

