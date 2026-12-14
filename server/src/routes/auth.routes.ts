import { get, run } from '../db/client.ts'
import { authenticate, createSession, extractBearer, revokeSession } from '../lib/auth.ts'
import { HttpError, type Context, type Router } from '../lib/http.ts'
import { browserSession, sessionCookie } from '../lib/session.ts'
import { body, param, user } from '../lib/params.ts'
import { checkHandle } from '../lib/account.ts'
import { audit } from '../lib/audit.ts'
import { me, changePassword, listSessions, login, register, bindEmail, resetPassword } from '../services/auth.service.ts'
import { emailRequired, issueInvitation, mailEnabled, requestEmailCode } from '../services/email.service.ts'

export function registerAuthRoutes(router: Router): void {
  const signInResponse = (ctx: Context, result: Awaited<ReturnType<typeof login>>) => {
    if (!browserSession(ctx.req)) return result
    if (ctx.sessionId) revokeSession(ctx.sessionId)
    sessionCookie(ctx.req, ctx.res, result.token, result.expiresAt)
    const { token: _token, ...session } = result
    return session
  }
  router.post(
    '/api/v1/auth/register',
    async (ctx) => signInResponse(ctx, await register(body(ctx), { ip: ctx.ip, userAgent: ctx.req.headers['user-agent'] })),
    { summary: '注册账号并返回登录令牌', tags: ['auth'] },
  )

  router.post(
    '/api/v1/auth/login',
    async (ctx) => {
      const input = body(ctx)
      const loginName = input.login ?? input.handle ?? input.name ?? input.email
      return signInResponse(ctx, await login(loginName, input.password, { ip: ctx.ip, userAgent: ctx.req.headers['user-agent'] }))
    },
    { summary: '登录', tags: ['auth'] },
  )

  router.post(
    '/api/v1/auth/logout',
    (ctx) => {
      if (ctx.sessionId) revokeSession(ctx.sessionId)
      sessionCookie(ctx.req, ctx.res, null)
      return { loggedOut: true }
    },
    { summary: '退出当前会话', tags: ['auth'] },
  )

  router.get('/api/v1/auth/session', (ctx) => ({ user: ctx.user ? me(ctx.user) : null, sessionId: ctx.sessionId }), { summary: '浏览器会话身份', tags: ['auth'] })
  router.post('/api/v1/auth/session', (ctx) => {
    const token = extractBearer(typeof ctx.req.headers.authorization === 'string' ? ctx.req.headers.authorization : undefined)
    const session = authenticate(token)
    if (!session || !token) throw new HttpError(401, '请重新登录', 'UNAUTHORIZED')
    const replacement = createSession(session.user.id, { ip: ctx.ip, userAgent: ctx.req.headers['user-agent'] })
    revokeSession(session.sessionId)
    sessionCookie(ctx.req, ctx.res, replacement.token, replacement.expiresAt)
    return { user: me(session.user), sessionId: replacement.id }
  }, { summary: '迁移旧浏览器会话', tags: ['auth'] })

  router.get('/api/v1/auth/me', (ctx) => me(user(ctx)), { summary: '当前登录用户', auth: true, tags: ['auth'] })

  router.post(
    '/api/v1/auth/change-password',
    (ctx) => changePassword(user(ctx), body(ctx), ctx.sessionId, ctx.ip),
    { summary: '修改密码', auth: true, tags: ['auth'] },
  )

  router.get('/api/v1/auth/options', () => ({ mailEnabled, emailRequired }), { summary: '邮箱验证可用性', tags: ['auth'] })
  router.post('/api/v1/auth/invitations', ctx => issueInvitation(user(ctx).id), { summary: '生成七天一次性读者邀请码', auth: true, tags: ['auth'] })
  router.post('/api/v1/auth/email-code', (ctx) => requestEmailCode(body(ctx), ctx.user?.id), { summary: '请求邮箱验证码', tags: ['auth'] })
  router.post('/api/v1/auth/bind-email', (ctx) => bindEmail(user(ctx), body(ctx), ctx.sessionId, ctx.ip), { summary: '验证并绑定邮箱', auth: true, tags: ['auth'] })
  router.post('/api/v1/auth/reset-password', (ctx) => resetPassword(body(ctx), ctx.ip), { summary: '通过已验证邮箱重置密码', tags: ['auth'] })

  router.get(
    '/api/v1/auth/sessions',
    (ctx) => listSessions(user(ctx).id, ctx.sessionId),
    { summary: '登录设备列表', auth: true, tags: ['auth'] },
  )

  router.delete(
    '/api/v1/auth/sessions/:id',
    (ctx) => {
      const current = user(ctx)
      const id = param(ctx, 'id')
      const session = get<{ user_id: string }>('SELECT user_id FROM sessions WHERE id = ?', id)
      if (!session) throw new HttpError(404, '会话不存在', 'SESSION_NOT_FOUND')
      if (session.user_id !== current.id) throw new HttpError(403, '没有权限操作该会话', 'FORBIDDEN')
      revokeSession(id)
      if (id === ctx.sessionId) sessionCookie(ctx.req, ctx.res, null)
      audit({ actorId: current.id, action: 'auth.session.revoke', targetType: 'session', targetId: id, ip: ctx.ip })
      return { revoked: true }
    },
    { summary: '下线指定设备', auth: true, tags: ['auth'] },
  )

  router.post(
    '/api/v1/auth/sessions/revoke-all',
    (ctx) => {
      const current = user(ctx)
      const res = run(
        'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL',
        new Date().toISOString(),
        current.id,
        ctx.sessionId ?? '',
      )
      audit({ actorId: current.id, action: 'auth.session.revoke-all', detail: { count: Number(res.changes) }, ip: ctx.ip })
      return { revoked: Number(res.changes) }
    },
    { summary: '下线其它所有设备', auth: true, tags: ['auth'] },
  )

  router.get(
    '/api/v1/auth/check-handle',
    (ctx) => checkHandle(ctx.query.get('handle')),
    { summary: '检查用户名是否可用', tags: ['auth'] },
  )

  if (process.env.NODE_ENV === 'production') return
  router.post(
    '/api/v1/auth/demo',
    async (ctx) => {
      if (process.env.ALLOW_DEMO_LOGIN === 'false') {
        throw new HttpError(403, '演示登录已关闭', 'DEMO_LOGIN_DISABLED')
      }
      const input = body(ctx)
      const handle = String(input.handle ?? 'banzhan')
      const row = get<{ handle: string }>('SELECT handle FROM users WHERE handle = ? OR id = ?', handle, handle)
      if (!row) throw new HttpError(404, '演示账号不存在', 'USER_NOT_FOUND')
      return signInResponse(ctx, await login(row.handle, process.env.DEMO_PASSWORD ?? 'demo1234', {
        ip: ctx.ip,
        userAgent: String(ctx.req.headers['user-agent'] ?? ''),
      }))
    },
    { summary: '使用演示账号快捷登录（可用 ALLOW_DEMO_LOGIN=false 关闭）', tags: ['auth'] },
  )
}
