import { all, count, get, run, transaction } from '../db/client.ts'
import { publicUser } from '../lib/auth.ts'
import { checkedName } from '../lib/account.ts'
import { HttpError } from '../lib/http.ts'
import { dayKey, jsonArray, nowIso } from '../lib/utils.ts'
import type { AuthUser, DbUserRow } from '../types.ts'
import { authorDto, type PublicAuthor } from './catalog.service.ts'
import { completeGrowth, levelOf, levelProgress } from './level.service.ts'
import { notifyActor } from './notification.service.ts'
import { publicTieba } from './tieba.service.ts'
import { dutiesFor } from './staff.service.ts'
import { isProfileBanner } from '../../../shared/contracts/profile.ts'

export function userDto(row: DbUserRow, viewer?: AuthUser | null) {
  const base = authorDto(row)
  return {
    ...base,
    duties: viewer?.id === row.id ? dutiesFor(row.id) : undefined,
    email: viewer?.id === row.id || viewer?.role === 'admin' ? row.email : undefined,
    emailVerified: viewer?.id === row.id ? !!row.email && !!get('SELECT 1 FROM verified_emails WHERE user_id = ? AND email = ?', row.id, row.email) : undefined,
    joinedAt: row.joined_at,
    status: row.status,
    isFollowing: viewer ? isFollowing(viewer.id, row.id) : false,
    isSelf: viewer?.id === row.id,
    stats: {
      books: count("SELECT COUNT(*) AS n FROM books WHERE author_id = ? AND visibility = 'public'", row.id),
      posts: count("SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND status = 'visible'", row.id),
      comments: count("SELECT COUNT(*) AS n FROM comments WHERE author_id = ? AND status = 'visible'", row.id),
      reviews: count("SELECT COUNT(*) AS n FROM reviews WHERE author_id = ? AND status = 'visible'", row.id),
      booklists: count("SELECT COUNT(*) AS n FROM booklists WHERE creator_id = ? AND status = 'visible'", row.id),
      likesReceived: count(`SELECT COALESCE(SUM(likes), 0) AS n FROM (
        SELECT likes FROM comments WHERE author_id = ? AND status = 'visible'
        UNION ALL SELECT likes FROM posts WHERE author_id = ? AND status = 'visible'
        UNION ALL SELECT likes FROM reviews WHERE author_id = ? AND status = 'visible'
      )`, row.id, row.id, row.id),
    },
  }
}

export function getUser(id: string, viewer?: AuthUser | null) {
  const row = get<DbUserRow>('SELECT * FROM users WHERE id = ? AND status != ?', id, 'deleted')
  if (!row) throw new HttpError(404, '用户不存在', 'USER_NOT_FOUND')
  const settings = get<{ ui_settings: string }>('SELECT ui_settings FROM user_settings WHERE user_id = ?', id)
  let profileBanner: unknown
  try { profileBanner = (JSON.parse(settings?.ui_settings ?? '{}') as Record<string, unknown>)?.profileBanner } catch {}
  return {
    ...userDto(row, viewer),
    followers: count('SELECT COUNT(*) AS n FROM follows WHERE following_id = ?', id),
    following: count('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?', id),
    profileBanner: isProfileBanner(profileBanner) ? profileBanner : 'coast',
    profileBannerUrl: get<{ url: string }>('SELECT url FROM profile_banners WHERE user_id = ?', id)?.url,
    tieba: row.status === 'active' ? publicTieba(id) : undefined,
  }
}

export function isFollowing(followerId: string, followingId: string): boolean {
  return !!get('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?', followerId, followingId)
}

export function toggleFollow(user: AuthUser, targetId: string): { following: boolean; followers: number } {
  if (user.id === targetId) throw new HttpError(400, '不能关注自己', 'CANNOT_FOLLOW_SELF')
  const target = get<DbUserRow>('SELECT * FROM users WHERE id = ? AND status = ?', targetId, 'active')
  if (!target) throw new HttpError(404, '用户不存在', 'USER_NOT_FOUND')
  const following = isFollowing(user.id, targetId)
  transaction(() => {
    if (following) {
      run('DELETE FROM follows WHERE follower_id = ? AND following_id = ?', user.id, targetId)
      run('UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE id = ?', targetId)
      run('UPDATE users SET following_count = MAX(0, following_count - 1) WHERE id = ?', user.id)
    } else {
      run('INSERT INTO follows(follower_id, following_id, created_at) VALUES(?, ?, ?)', user.id, targetId, nowIso())
      run('UPDATE users SET followers_count = followers_count + 1 WHERE id = ?', targetId)
      run('UPDATE users SET following_count = following_count + 1 WHERE id = ?', user.id)
    }
  })
  if (!following) {
    completeGrowth(user.id, 'follow')
    notifyActor(user, targetId, {
      type: 'follow',
      title: `${user.name} 关注了你`,
      content: '你们可以互相看看对方在读什么。',
      link: `/u/${user.id}`,
    })
    // 作者回关：只对认证作者做一次，增加真实感
    if (target.role === 'author' && !isFollowing(targetId, user.id)) {
      transaction(() => {
        run('INSERT INTO follows(follower_id, following_id, created_at) VALUES(?, ?, ?)', targetId, user.id, nowIso())
        run('UPDATE users SET followers_count = followers_count + 1 WHERE id = ?', user.id)
        run('UPDATE users SET following_count = following_count + 1 WHERE id = ?', targetId)
      })
      notifyActor(publicUser(target), user.id, {
        type: 'follow',
        title: `${target.name} 回关了你`,
        content: '你们现在是互相关注的书友。',
        link: `/u/${targetId}`,
      })
    }
  }
  const fresh = get<DbUserRow>('SELECT followers_count FROM users WHERE id = ?', targetId)
  const me = get<DbUserRow>('SELECT following_count FROM users WHERE id = ?', user.id)
  return { following: !following, followers: Number(fresh?.followers_count ?? 0), myFollowing: Number(me?.following_count ?? 0) } as {
    following: boolean
    followers: number
  }
}

export function listFollows(userId: string, kind: 'followers' | 'following', viewer?: AuthUser | null, limit = 50) {
  const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.trunc(limit))) : 50
  const rows =
    kind === 'followers'
      ? all<DbUserRow>(
          `SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id
           WHERE f.following_id = ? AND u.status = 'active' ORDER BY f.created_at DESC LIMIT ?`,
          userId,
          safeLimit,
        )
      : all<DbUserRow>(
          `SELECT u.* FROM follows f JOIN users u ON u.id = f.following_id
           WHERE f.follower_id = ? AND u.status = 'active' ORDER BY f.created_at DESC LIMIT ?`,
          userId,
          safeLimit,
        )
  return rows.map((r) => userDto(r, viewer))
}

export function listUsers(opts: {
  q?: string
  role?: string
  sort?: 'exp' | 'followers' | 'new'
  limit: number
  offset: number
}) {
  const where = ["status = 'active'"]
  const params: unknown[] = []
  if (opts.q) {
    where.push('(name LIKE ? OR handle LIKE ? OR bio LIKE ?)')
    const like = `%${opts.q}%`
    params.push(like, like, like)
  }
  if (opts.role) {
    where.push('role = ?')
    params.push(opts.role)
  }
  const order = opts.sort === 'followers' ? 'followers_count DESC' : opts.sort === 'new' ? 'created_at DESC' : 'exp DESC'
  const total = count(`SELECT COUNT(*) AS n FROM users WHERE ${where.join(' AND ')}`, ...params)
  const rows = all<DbUserRow>(
    `SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,
    opts.limit,
    opts.offset,
  )
  return { items: rows.map((r) => userDto(r)), total }
}

export function updateProfile(user: AuthUser, patch: Record<string, unknown>): PublicAuthor & { email?: string | null } {
  if ('email' in patch && patch.email !== user.email) throw new HttpError(400, '请在账号安全中验证邮箱', 'EMAIL_VERIFICATION_REQUIRED')
  if ('handle' in patch && patch.handle !== user.handle) throw new HttpError(400, '登录账号不可更改', 'IMMUTABLE_HANDLE')
  const allowed = {
    name: 'name',
    bio: 'bio',
    hue: 'hue',
    location: 'location',
    avatarUrl: 'avatar_url',
  } as const
  const fields: string[] = []
  const params: unknown[] = []
  for (const [key, column] of Object.entries(allowed)) {
    if (!(key in patch)) continue
    let value = patch[key]
    if (key === 'name') {
      if (value === user.name) continue
      value = checkedName(value, user.id)
    }
    if (key === 'bio') {
      value = String(value ?? '').trim().slice(0, 200)
    }
    if (key === 'hue') {
      const hue = Number(value)
      if (!Number.isFinite(hue) || hue < 0 || hue > 360) throw new HttpError(400, '色相需要在 0-360 之间', 'INVALID_HUE')
      value = Math.round(hue)
    }
    if (key === 'location') {
      value = value == null ? null : String(value).trim().slice(0, 60) || null
    }
    if (key === 'avatarUrl' && value) {
      const url = String(value).trim()
      if (url.length > 500 || url.includes('..') || /^\/uploads\/private(?:\/|$)/i.test(url) || !/^(https?:\/\/|\/uploads\/|\/hero\/)/.test(url)) {
        throw new HttpError(400, '头像地址必须是 http(s) 或站内 /uploads/ 路径', 'INVALID_AVATAR_URL')
      }
      value = url
    }
    fields.push(`${column} = ?`)
    params.push(value ?? null)
  }
  if (fields.length) {
    fields.push('updated_at = ?')
    params.push(nowIso(), user.id)
    transaction(() => {
      if ('name' in patch && patch.name !== user.name) checkedName(patch.name, user.id)
      run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, ...params)
    })
  }
  const fresh = get<DbUserRow>('SELECT * FROM users WHERE id = ?', user.id)!
  if (patch.bio && String(patch.bio).trim()) completeGrowth(user.id, 'profile')
  return userDto(fresh, user)
}

export function userStats(userId: string, viewer?: AuthUser | null) {
  const row = get<DbUserRow>("SELECT * FROM users WHERE id = ? AND status != 'deleted'", userId)
  if (!row) throw new HttpError(404, '用户不存在', 'USER_NOT_FOUND')
  const canViewPrivate = viewer?.id === userId || viewer?.role === 'admin'
  const readingMinutes = canViewPrivate
    ? Number(get<{ n: number }>('SELECT COALESCE(SUM(minutes), 0) AS n FROM reading_logs WHERE user_id = ?', userId)?.n ?? 0)
    : 0
  const todayMinutes = canViewPrivate
    ? Number(get<{ minutes: number }>('SELECT minutes FROM reading_logs WHERE user_id = ? AND day = ?', userId, dayKey())?.minutes ?? 0)
    : 0
  const week = canViewPrivate
    ? all<{ day: string; minutes: number }>(
        'SELECT day, minutes FROM reading_logs WHERE user_id = ? AND day >= ? ORDER BY day',
        userId,
        dayKey(new Date(Date.now() - 7 * 86_400_000)),
      )
    : []
  return {
    exp: Number(row.exp),
    level: levelOf(Number(row.exp)),
    progress: levelProgress(Number(row.exp)),
    ...(canViewPrivate
      ? {
          readingMinutes,
          todayMinutes,
          week: week.map((w) => ({ date: w.day, minutes: Number(w.minutes) })),
          shelf: count('SELECT COUNT(*) AS n FROM shelf_items WHERE user_id = ?', userId),
          bookmarks: count('SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ?', userId),
          notes: count('SELECT COUNT(*) AS n FROM notes WHERE user_id = ?', userId),
          checkins: count('SELECT COUNT(*) AS n FROM checkins WHERE user_id = ?', userId),
        }
      : {}),
    comments: count("SELECT COUNT(*) AS n FROM comments WHERE author_id = ? AND status = 'visible'", userId),
    posts: count("SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND status = 'visible'", userId),
    reviews: count("SELECT COUNT(*) AS n FROM reviews WHERE author_id = ? AND status = 'visible'", userId),
    followers: Number(row.followers_count),
    following: Number(row.following_count),
    likesReceived: Number(
      get<{ n: number }>(
        `SELECT COALESCE(SUM(likes), 0) AS n FROM (
          SELECT likes FROM comments WHERE author_id = ? AND status = 'visible'
          UNION ALL SELECT likes FROM posts WHERE author_id = ? AND status = 'visible'
          UNION ALL SELECT likes FROM reviews WHERE author_id = ? AND status = 'visible'
        )`,
        userId,
        userId,
        userId,
      )?.n ?? 0,
    ),
  }
}

export function badgesOf(userId: string): string[] {
  const row = get<DbUserRow>('SELECT badges FROM users WHERE id = ?', userId)
  return jsonArray(row?.badges)
}
