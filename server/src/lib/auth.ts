import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto'

import { config } from '../config.ts'
import { get, run } from '../db/client.ts'
import { accountRole, type AuthUser, type DbUserRow } from '../types.ts'
import { closeSessionStreams } from './sse.ts'
import { dayKey, jsonArray, nowIso, token as randomToken, uid } from './utils.ts'

const KEY_LEN = 64
function deriveKey(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, (error, key) => error ? reject(error) : resolve(key))
  })
}

export async function hashNewPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const hash = (await deriveKey(password, salt)).toString('hex')
  return { hash, salt }
}

export async function matchesPassword(password: string, row?: DbUserRow) {
  const actual = await deriveKey(password, row?.password_salt || 'missing-password')
  const expected = Buffer.from(row?.password_hash ?? '', 'hex')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')): { hash: string; salt: string } {
  const hash = scryptSync(password, salt, KEY_LEN).toString('hex')
  return { hash, salt }
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const expected = Buffer.from(hash, 'hex')
  const actual = scryptSync(password, salt, KEY_LEN)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function hashToken(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function publicUser(row: DbUserRow | AuthUser): AuthUser {
  const r = row as DbUserRow & AuthUser
  return {
    id: r.id,
    name: r.name,
    handle: r.handle,
    email: r.email ?? null,
    role: accountRole(r.role),
    hue: Number(r.hue ?? 0),
    avatarUrl: r.avatarUrl ?? (r as DbUserRow).avatar_url ?? null,
    bio: r.bio ?? '',
    badges: Array.isArray(r.badges) ? r.badges : jsonArray(r.badges),
    followers: Number((r as DbUserRow).followers_count ?? r.followers ?? 0),
    following: Number((r as DbUserRow).following_count ?? r.following ?? 0),
    location: r.location ?? null,
    joinedAt: r.joinedAt ?? (r as DbUserRow).joined_at ?? nowIso(),
    exp: Number(r.exp ?? 0),
    status: r.status ?? 'active',
  }
}

export function findUserById(id: string): DbUserRow | undefined {
  return get<DbUserRow>('SELECT * FROM users WHERE id = ?', id)
}

export function createSession(userId: string, meta: { userAgent?: string; ip?: string } = {}) {
  const raw = randomToken()
  const expires = new Date(Date.now() + config.sessionDays * 86_400_000).toISOString()
  const row = {
    id: uid('sess'),
    userId,
    token: raw,
    expiresAt: expires,
  }
  run(
    `INSERT INTO sessions(id, user_id, token_hash, user_agent, ip, expires_at, created_at, last_used_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
    row.id,
    userId,
    hashToken(raw),
    meta.userAgent ?? null,
    meta.ip ?? null,
    expires,
    nowIso(),
    nowIso(),
  )
  return row
}

export function revokeSession(sessionId: string): void {
  run('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', nowIso(), sessionId)
  closeSessionStreams(sessionId)
}

export function isDisabledDemo(id: string) {
  return config.env === 'production' && /^u_(?:admin|me|a(?:[1-9]|1[0-2])|e[1-3]|r(?:[1-9]|10))$/.test(id)
}

export function authenticate(rawToken: string | undefined): { user: AuthUser; sessionId: string } | null {
  if (!rawToken) return null
  const session = get<{
    id: string
    user_id: string
    expires_at: string
    revoked_at: string | null
    last_used_at: string
  }>(
    'SELECT id, user_id, expires_at, revoked_at, last_used_at FROM sessions WHERE token_hash = ?',
    hashToken(rawToken),
  )
  if (!session || session.revoked_at || isDisabledDemo(session.user_id)) return null
  if (new Date(session.expires_at).getTime() <= Date.now()) return null
  const row = findUserById(session.user_id)
  if (!row || row.status !== 'active') return null
  // 每分钟最多更新一次活跃时间，避免每个请求都写库
  if (Date.now() - new Date(session.last_used_at).getTime() > 60_000) {
    run('UPDATE sessions SET last_used_at = ? WHERE id = ?', nowIso(), session.id)
  }
  return { user: publicUser(row), sessionId: session.id }
}

export function extractBearer(header: string | undefined): string | undefined {
  if (!header) return undefined
  const m = /^Bearer\s+(.+)$/i.exec(header.trim())
  return m?.[1]
}

export function isAdmin(user: AuthUser | null | undefined): boolean {
  return user?.role === 'admin'
}

export function assertOwnerOrAdmin(user: AuthUser, ownerId: string): void {
  if (user.id !== ownerId && !isAdmin(user)) {
    const err = new Error('没有权限操作该内容') as Error & { status?: number; code?: string }
    err.status = 403
    err.code = 'FORBIDDEN'
    throw err
  }
}

/** 签到 / 等级用到的连续天数 */
export function currentStreak(userId: string): number {
  const rows = get<{ day: string }>(
    'SELECT day FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 400',
    userId,
  )
  if (!rows) return 0
  // 从今天（或昨天）开始向前数连续天数
  const all = get<{ n: number }>('SELECT COUNT(*) AS n FROM checkins WHERE user_id = ?', userId)
  void all
  let streak = 0
  const cursor = new Date()
  if (rows.day !== dayKey(cursor)) cursor.setDate(cursor.getDate() - 1)
  for (let i = 0; i < 400; i++) {
    const key = dayKey(cursor)
    const found = get<{ day: string }>('SELECT day FROM checkins WHERE user_id = ? AND day = ?', userId, key)
    if (!found) break
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}
