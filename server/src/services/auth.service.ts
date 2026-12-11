import { randomBytes } from 'node:crypto'

import { config } from '../config.ts'
import { all, get, run } from '../db/client.ts'
import { createSession, hashPassword, verifyPassword, findUserById, publicUser } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser, DbUserRow } from '../types.ts'
import { pushNotification } from './notification.service.ts'
import { userDto } from './user.service.ts'

function randomHandle(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 12)
  const suffix = randomBytes(3).toString('hex')
  return `${base || 'reader'}_${suffix}`
}

function uniqueHandle(preferred: string | undefined, name: string): string {
  let handle = (preferred ?? '').trim() || randomHandle(name)
  handle = handle.replace(/^@/, '').replace(/[^\w-]/g, '_').slice(0, 24)
  if (handle.length < 2) handle = randomHandle(name)
  let candidate = handle
  let i = 1
  while (get('SELECT 1 FROM users WHERE handle = ?', candidate)) {
    candidate = `${handle.slice(0, 20)}_${i++}`
    if (i > 50) candidate = randomHandle(name)
  }
  return candidate
}

export interface RegisterInput {
  name: string
  password: string
  handle?: string
  email?: string
  bio?: string
  hue?: number
}

export function register(input: RegisterInput, meta: { ip?: string; userAgent?: string } = {}) {
  const name = String(input.name ?? '').trim()
  const password = String(input.password ?? '')
  if (name.length < 2 || name.length > 24) throw new HttpError(400, '昵称需要 2-24 个字符', 'INVALID_NAME')
  if (password.length < 6 || password.length > 72) throw new HttpError(400, '密码需要 6-72 位', 'INVALID_PASSWORD')
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    throw new HttpError(400, '邮箱格式不正确', 'INVALID_EMAIL')
  }
  if (input.email && get('SELECT 1 FROM users WHERE email = ?', input.email)) {
    throw new HttpError(409, '邮箱已被注册', 'EMAIL_TAKEN')
  }
  const handle = uniqueHandle(input.handle, name)
  const { hash, salt } = hashPassword(password)
  const now = nowIso()
  const id = uid('u')
  const hue = Number.isFinite(input.hue) ? Math.max(0, Math.min(360, Number(input.hue))) : Math.floor(Math.random() * 360)
  run(
    `INSERT INTO users(id, name, handle, email, password_hash, password_salt, hue, bio, role, badges,
      followers_count, following_count, location, joined_at, exp, status, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'reader', ?, 0, 0, NULL, ?, 0, 'active', ?, ?)`,
    id,
    name,
    handle,
    input.email ?? null,
    hash,
    salt,
    hue,
    String(input.bio ?? '').slice(0, 200),
    JSON.stringify(['新书友']),
    now,
    now,
    now,
  )
  pushNotification({
    userId: id,
    type: 'system',
    title: '欢迎来到据点',
    content: '这里没有广告，也没有付费章节。先去书库逛逛，或者在社区打个招呼吧。',
    link: '/browse',
  })
  const session = createSession(id, meta)
  const row = findUserById(id)!
  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: userDto(row, publicUser(row)),
  }
}

export function login(loginName: string, password: string, meta: { ip?: string; userAgent?: string } = {}) {
  const row = get<DbUserRow>(
    'SELECT * FROM users WHERE handle = ? OR name = ? OR email = ? LIMIT 1',
    loginName,
    loginName,
    loginName,
  )
  if (!row || !row.password_hash || !row.password_salt) {
    throw new HttpError(401, '账号或密码不正确', 'INVALID_CREDENTIALS')
  }
  if (!verifyPassword(String(password), row.password_hash, row.password_salt)) {
    throw new HttpError(401, '账号或密码不正确', 'INVALID_CREDENTIALS')
  }
  if (row.status !== 'active') throw new HttpError(403, '账号已被停用', 'ACCOUNT_DISABLED')
  const session = createSession(row.id, meta)
  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: userDto(row, publicUser(row)),
  }
}

export function changePassword(user: AuthUser, oldPassword: string, newPassword: string) {
  const row = findUserById(user.id)
  if (!row?.password_hash || !row?.password_salt) throw new HttpError(400, '当前账号不支持密码登录', 'NO_PASSWORD')
  if (!verifyPassword(String(oldPassword), row.password_hash, row.password_salt)) {
    throw new HttpError(401, '原密码不正确', 'INVALID_PASSWORD')
  }
  if (String(newPassword).length < 6) throw new HttpError(400, '新密码至少 6 位', 'WEAK_PASSWORD')
  const { hash, salt } = hashPassword(String(newPassword))
  run('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?', hash, salt, nowIso(), user.id)
}

export function listSessions(userId: string, currentSessionId?: string | null) {
  return all<{ id: string; user_agent: string | null; ip: string | null; created_at: string; last_used_at: string; expires_at: string }>(
    'SELECT id, user_agent, ip, created_at, last_used_at, expires_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_used_at DESC',
    userId,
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
