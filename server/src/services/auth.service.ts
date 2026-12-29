import { randomBytes } from 'node:crypto'

import { config } from '../config.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { createSession, hashNewPassword, matchesPassword, findUserById, isDisabledDemo, publicUser } from '../lib/auth.ts'
import { checkedName, checkedPassword, checkHandle, findUserByLogin, identifierTaken } from '../lib/account.ts'
import { audit } from '../lib/audit.ts'
import { checkedEmail, consumeEmailCode, consumeInvitation, emailRequired, mailEnabled, verifyEmail } from './email.service.ts'
import { HttpError } from '../lib/http.ts'
import { closeUserStreams } from '../lib/sse.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser, DbUserRow } from '../types.ts'
import { pushNotification } from './notification.service.ts'
import { userDto } from './user.service.ts'
import { checkFactor, factorAction, rememberDevice } from './factor.service.ts'

function randomHandle(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 12)
  const suffix = randomBytes(3).toString('hex')
  return `${/^[a-z]/.test(base) ? base : 'reader'}_${suffix}`
}

type Meta = { ip?: string; userAgent?: string; code?: unknown; device?: string; onRemember?: (token: string, expires: string) => void }

function signIn(row: DbUserRow, meta: Meta) {
  const session = createSession(row.id, meta)
  return {
    sessionId: session.id,
    token: session.token,
    expiresAt: session.expiresAt,
    user: userDto(row, publicUser(row)),
  }
}

export async function register(input: Record<string, unknown>, meta: Meta) {
  const name = checkedName(input.name)
  const password = checkedPassword(input.password)
  if (emailRequired && !mailEnabled) throw new HttpError(503, '邮件服务暂不可用，暂时无法注册', 'MAIL_DISABLED')
  const email = !emailRequired && (input.email === undefined || input.email === '') ? null : checkedEmail(input.email)
  const custom = input.handle === undefined && process.env.NODE_ENV !== 'production' ? null : checkHandle(input.handle)
  if (custom && !custom.available) throw new HttpError(409, '账号已被使用，请换一个账号', 'HANDLE_TAKEN')
  const { hash, salt } = await hashNewPassword(password)
  const createReader = () => {
    checkedName(name)
    consumeInvitation(input.invitation)
    let handle = custom?.handle ?? randomHandle(name)
    while (identifierTaken(handle)) {
      if (custom) throw new HttpError(409, '账号已被使用，请换一个账号', 'HANDLE_TAKEN')
      handle = randomHandle(name)
    }
    const now = nowIso()
    const id = uid('u')
    const hue = Number.isFinite(input.hue) ? Math.max(0, Math.min(360, Number(input.hue))) : Math.floor(Math.random() * 360)
    run(`INSERT INTO users(id, name, handle, password_hash, password_salt, hue, bio, role, badges, joined_at, status, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, 'reader', ?, ?, 'active', ?, ?)`,
      id, name, handle, hash, salt, hue, typeof input.bio === 'string' ? input.bio.slice(0, 200) : '', JSON.stringify(['新书友']), now, now, now)
    if (email) verifyEmail(id, email)
    pushNotification({
      userId: id, type: 'system', title: '欢迎来到据点',
      content: '这里没有广告，也没有付费章节。先去书库逛逛，或者在贴吧和书友们打个招呼吧。', link: '/browse',
    })
    return signIn(findUserById(id)!, meta)
  }
  return email ? consumeEmailCode(email, 'register', input.code, '', createReader) : transaction(createReader)
}

export async function login(loginName: unknown, password: unknown, meta: Meta) {
  const value = typeof loginName === 'string' ? loginName.trim() : ''
  if (!value || typeof password !== 'string' || !password) throw new HttpError(400, '请输入账号和密码', 'MISSING_FIELD')
  const row = findUserByLogin(value) ?? (value.startsWith('@') ? findUserByLogin(value.slice(1)) : undefined)
  if (!await matchesPassword(password, row) || !row || isDisabledDemo(row.id)) {
    throw new HttpError(401, '账号或密码不正确', 'INVALID_CREDENTIALS')
  }
  return transaction(() => {
    const fresh = findUserById(row.id)
    if (!fresh || fresh.password_hash !== row.password_hash) throw new HttpError(401, '账号或密码不正确', 'INVALID_CREDENTIALS')
    if (fresh.status !== 'active') throw new HttpError(403, '账号已被停用', 'ACCOUNT_DISABLED')
    const verified = checkFactor(fresh.id, meta.code, meta.device)
    if (verified === 'totp' && meta.onRemember) {
      const trusted = rememberDevice(fresh.id, meta.userAgent ?? '')
      meta.onRemember(trusted.token, trusted.expiresAt)
    }
    return signIn(fresh, meta)
  })
}

export async function confirmPassword(user: AuthUser, password: unknown) {
  const row = findUserById(user.id)
  if (!row?.password_hash || !row?.password_salt) throw new HttpError(400, '当前账号不支持密码登录', 'NO_PASSWORD')
  if (typeof password !== 'string' || !await matchesPassword(password, row)) {
    throw new HttpError(400, '当前密码不正确', 'WRONG_PASSWORD')
  }
  return (sessionId: string | null) => {
    if (!get(`SELECT 1 FROM users JOIN sessions ON user_id = users.id WHERE sessions.id = ? AND users.id = ?
      AND password_hash = ? AND status = 'active' AND revoked_at IS NULL AND expires_at > ?`, sessionId, user.id, row.password_hash, nowIso())) {
      throw new HttpError(401, '账号状态已变化，请重新登录', 'UNAUTHORIZED')
    }
  }
}

export async function configureFactor(user: AuthUser, sessionId: string, input: Record<string, unknown>) {
  const assertCurrent = await confirmPassword(user, input.password)
  return factorAction(user, sessionId, input, assertCurrent)
}

function replacePassword(userId: string, credentials: { hash: string; salt: string }, sessionId: string | null, ip: string) {
  const now = nowIso()
  run('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?', credentials.hash, credentials.salt, now, userId)
  run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL', now, userId, sessionId ?? '')
  run('DELETE FROM trusted_devices WHERE user_id=?', userId)
  run('DELETE FROM account_factors WHERE user_id=? AND enabled_at IS NULL', userId)
  run('DELETE FROM email_challenges WHERE email = (SELECT email FROM users WHERE id = ?)', userId)
  audit({ actorId: userId, action: sessionId ? 'auth.password.change' : 'auth.password.reset', ip })
  closeUserStreams(userId, sessionId)
  return { changed: true }
}

export async function changePassword(user: AuthUser, input: Record<string, unknown>, sessionId: string | null, ip: string) {
  const password = checkedPassword(input.newPassword)
  if (password === input.oldPassword) throw new HttpError(400, '新密码不能与当前密码相同', 'SAME_PASSWORD')
  const assertCurrent = await confirmPassword(user, input.oldPassword)
  const credentials = await hashNewPassword(password)
  return transaction(() => {
    assertCurrent(sessionId)
    checkFactor(user.id, input.factorCode)
    return replacePassword(user.id, credentials, sessionId, ip)
  })
}

export async function resetPassword(input: Record<string, unknown>, ip: string) {
  const email = checkedEmail(input.email)
  const credentials = await hashNewPassword(checkedPassword(input.newPassword))
  return consumeEmailCode(email, 'reset', input.code, '', (owner) => replacePassword(owner, credentials, null, ip))
}

export async function bindEmail(user: AuthUser, input: Record<string, unknown>, sessionId: string | null, ip: string) {
  const email = checkedEmail(input.email)
  const assertCurrent = await confirmPassword(user, input.password)
  return consumeEmailCode(email, 'bind', input.code, user.id, () => {
    assertCurrent(sessionId)
    checkFactor(user.id, input.factorCode)
    verifyEmail(user.id, email)
    audit({ actorId: user.id, action: 'auth.email.bind', ip })
    return me(user)
  })
}

export function listSessions(userId: string, currentSessionId?: string | null) {
  return all<{ id: string; user_agent: string | null; ip: string | null; created_at: string; last_used_at: string; expires_at: string }>(
    'SELECT id, user_agent, ip, created_at, last_used_at, expires_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_used_at DESC',
    userId, nowIso(),
  ).map((s) => ({
    id: s.id,
    current: s.id === currentSessionId,
    userAgent: s.user_agent,
    ip: s.ip,
    createdAt: s.created_at,
    lastUsedAt: s.last_used_at,
    expiresAt: s.expires_at,
  }))
}

export function me(user: AuthUser) {
  const row = findUserById(user.id)!
  return { ...userDto(row, user), ...levelBadge(row) }
}

function levelBadge(row: DbUserRow) {
  return { exp: Number(row.exp), hasPassword: !!row.password_hash }
}

export function assertDemoPassword() {
  return config.demoPassword
}

export function ensureDemoCredentials(): void {
  // 种子数据已写入密码；这里仅用于运行期诊断
  const total = get<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL')
  if (!total?.n) console.warn('[seed] 没有可登录账号，请运行 pnpm server:seed')
}
