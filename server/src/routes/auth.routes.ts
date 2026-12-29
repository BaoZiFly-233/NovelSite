import type { MailOptions } from '../../../shared/contracts/account-rules.ts'
import { get, run } from '../db/client.ts'
import { authenticate, createSession, extractBearer, revokeSession } from '../lib/auth.ts'
import { HttpError, type Context, type Router } from '../lib/http.ts'
import { closeUserStreams } from '../lib/sse.ts'
import { browserSession, sessionCookie, cookieToken, DEVICE_COOKIE } from '../lib/session.ts'
import { configureFactor } from '../services/auth.service.ts'
import { securityInfo } from '../services/factor.service.ts'
import { latestClosure, requestClosure, withdrawClosure } from '../services/closure.service.ts'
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
      const browser = browserSession(ctx.req)
      return signInResponse(ctx, await login(loginName, input.password, {
        ip: ctx.ip, userAgent: ctx.req.headers['user-agent'], code: input.factorCode,
        device: browser ? cookieToken(ctx.req, DEVICE_COOKIE) : undefined,
        onRemember: browser && input.remember === true ? (token, expires) => sessionCookie(ctx.req, ctx.res, token, expires, DEVICE_COOKIE) : undefined,
      }))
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
  router.get('/api/v1/auth/factor', ctx => securityInfo(user(ctx).id), { summary: '验证器及可信设备', auth: true, tags: ['auth'] })
  router.get('/api/v1/auth/closure', ctx => latestClosure(user(ctx)), { summary: '查看本人注销申请', auth: true, tags: ['auth'] })
  router.post('/api/v1/auth/closure', ctx => requestClosure(user(ctx),ctx.sessionId!,body(ctx),ctx.ip), { summary: '申请注销账号',auth:true,tags:['auth'] })
  router.delete('/api/v1/auth/closure/:id', ctx => withdrawClosure(user(ctx),param(ctx,'id'),ctx.ip), { summary: '撤回注销申请',auth:true,tags:['auth'] })
  router.post('/api/v1/auth/factor', ctx => configureFactor(user(ctx), ctx.sessionId!, body(ctx)), { summary: '管理验证器与恢复码', auth: true, tags: ['auth'] })
  router.delete('/api/v1/auth/trusted/:id', ctx => {
    const owner = user(ctx).id
    const changed = run('DELETE FROM trusted_devices WHERE user_id=? AND id=?', owner, param(ctx, 'id'))
    if (changed.changes) audit({ actorId: owner, action: 'auth.trust.revoke', ip: ctx.ip })
    return securityInfo(owner)
  }, { summary: '取消信任设备', auth: true, tags: ['auth'] })

  router.post(
    '/api/v1/auth/change-password',
    (ctx) => changePassword(user(ctx), body(ctx), ctx.sessionId, ctx.ip),
    { summary: '修改密码', auth: true, tags: ['auth'] },
  )

  const preview = process.env.HF_RUN_ID && process.env.HF_PREVIEW_ACCOUNTS
  const previewAccounts = preview === 'local' || preview === 'temporary' ? preview : undefined
  router.get('/api/v1/auth/options', (): MailOptions => ({ mailEnabled, emailRequired, previewAccounts }), { summary: '邮件服务与注册、评论验证策略', tags: ['auth'] })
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
      run('DELETE FROM trusted_devices WHERE user_id=?', current.id)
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
      run('DELETE FROM trusted_devices WHERE user_id=?', current.id)
      closeUserStreams(current.id, ctx.sessionId)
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
