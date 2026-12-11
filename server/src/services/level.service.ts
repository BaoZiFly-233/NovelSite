import { all, get, run, transaction } from '../db/client.ts'
import { dayKey, nowIso, uid, yesterdayKey } from '../lib/utils.ts'
import { pushNotification } from './notification.service.ts'

export interface LevelMeta {
  level: number
  need: number
  title: string
  color: string
  color2: string
  perks: string[]
}

export const LEVELS: LevelMeta[] = [
  { level: 0, need: 0, title: '初识据点', color: '#C0C0C0', color2: '#D6D6D6', perks: ['浏览与阅读全站作品', '点赞、收藏、投推荐票'] },
  { level: 1, need: 50, title: '提笔读者', color: '#C0C0C0', color2: '#D6D6D6', perks: ['发布段评与章评', '每日推荐票 +1'] },
  { level: 2, need: 200, title: '墨香学徒', color: '#8BD29B', color2: '#A9E0B6', perks: ['发布社区动态', '创建与收藏书单'] },
  { level: 3, need: 1500, title: '据点书生', color: '#7BCDEF', color2: '#A3DCF4', perks: ['彩色评论与表情', '划线笔记', '每日推荐票 +1'] },
  { level: 4, need: 4500, title: '青崖居士', color: '#FEBB8B', color2: '#FFD0AE', perks: ['段评热评标记', '社区提案投票权', '自定义阅读主题'] },
  { level: 5, need: 10800, title: '云上先生', color: '#EE672A', color2: '#F58A58', perks: ['专属徽章与头衔', '评论附带书名链接', '活动优先报名'] },
  { level: 6, need: 28800, title: '据点传说', color: '#FF0000', color2: '#FF5A4D', perks: ['彩色昵称', '评论置顶', '入选据点名人堂'] },
]

export function levelOf(exp: number): LevelMeta {
  let cur = LEVELS[0]!
  for (const l of LEVELS) if (exp >= l.need) cur = l
  return cur
}

export function nextLevel(exp: number): LevelMeta | null {
  for (const l of LEVELS) if (l.need > exp) return l
  return null
}

export function levelProgress(exp: number) {
  const level = levelOf(exp)
  const next = nextLevel(exp)
  if (!next) {
    return { level, next: null, percent: 100, into: exp - level.need, span: 0, remain: 0 }
  }
  const span = next.need - level.need
  const into = exp - level.need
  return {
    level,
    next,
    percent: Math.min(100, Math.round((into / span) * 1000) / 10),
    into,
    span,
    remain: next.need - exp,
  }
}

export interface LevelTask {
  id: string
  title: string
  desc: string
  reward: number
  max: number
  type: 'daily' | 'growth'
  key: string
  href?: string
  cta?: string
}

export const DAILY_TASKS: LevelTask[] = [
  { id: 'checkin', title: '每日签到', desc: '每天来看看，连续签到奖励更多', reward: 5, max: 1, type: 'daily', key: 'checkin', href: '/level', cta: '去签到' },
  { id: 'read', title: '阅读章节', desc: '阅读任意作品 1 章', reward: 1, max: 5, type: 'daily', key: 'read', href: '/browse', cta: '去阅读' },
  { id: 'comment', title: '发表段评 / 章评', desc: '在阅读页点击段落，留下你的想法', reward: 2, max: 3, type: 'daily', key: 'comment', href: '/book/b1', cta: '去评论' },
  { id: 'like', title: '点赞', desc: '为喜欢的评论或动态点赞', reward: 1, max: 3, type: 'daily', key: 'like', href: '/community', cta: '去点赞' },
  { id: 'post', title: '发布动态', desc: '在社区分享你的读书日常', reward: 5, max: 1, type: 'daily', key: 'post', href: '/community', cta: '去发动态' },
  { id: 'note', title: '写划线笔记', desc: '在阅读页选中文字，写下批注', reward: 2, max: 2, type: 'daily', key: 'note', href: '/book/b1', cta: '去写笔记' },
  { id: 'vote', title: '投推荐票', desc: '为喜欢的作品投出推荐票', reward: 2, max: 1, type: 'daily', key: 'vote', href: '/ranking', cta: '去投票' },
  { id: 'share', title: '分享作品', desc: '生成推广海报或复制链接', reward: 2, max: 1, type: 'daily', key: 'share', href: '/browse', cta: '去分享' },
]

export const GROWTH_TASKS: LevelTask[] = [
  { id: 'profile', title: '完善个人资料', desc: '填写一句签名', reward: 20, max: 1, type: 'growth', key: 'profile', href: '/settings', cta: '去完善' },
  { id: 'follow', title: '关注第一位书友', desc: '在社区或作者主页点一次关注', reward: 5, max: 1, type: 'growth', key: 'follow', href: '/community', cta: '去关注' },
  { id: 'shelf', title: '收藏第一本书', desc: '把喜欢的作品加入书架', reward: 5, max: 1, type: 'growth', key: 'shelf', href: '/browse', cta: '去收藏' },
  { id: 'list', title: '创建第一个书单', desc: '把几本书组织成一份书单', reward: 15, max: 1, type: 'growth', key: 'list', href: '/community?tab=lists', cta: '去创建' },
  { id: 'streak7', title: '连续签到 7 天', desc: '每天来签个到', reward: 30, max: 1, type: 'growth', key: 'streak7', href: '/level', cta: '去签到' },
  { id: 'author', title: '成为作者', desc: '在创作中心创建第一部作品', reward: 100, max: 1, type: 'growth', key: 'author', href: '/creator', cta: '去创作' },
  { id: 'publish', title: '发布第一章', desc: '发布任意一个章节', reward: 50, max: 1, type: 'growth', key: 'publish', href: '/creator', cta: '去发布' },
]

export interface AwardResult {
  amount: number
  exp: number
  level: number
  levelUp: boolean
}

export function awardExp(
  userId: string,
  reason: string,
  amount: number,
  opts: { dailyKey?: string; dailyCap?: number } = {},
): AwardResult {
  return transaction(() => {
    const user = get<{ exp: number }>('SELECT exp FROM users WHERE id = ?', userId)
    if (!user) return { amount: 0, exp: 0, level: 0, levelUp: false }

    let give = Math.max(0, Math.floor(amount))
    const day = dayKey()
    if (opts.dailyKey) {
      const used = Number(
        get<{ amount: number }>(
          'SELECT amount FROM daily_exp WHERE user_id = ? AND day = ? AND task_key = ?',
          userId,
          day,
          opts.dailyKey,
        )?.amount ?? 0,
      )
      const cap = opts.dailyCap ?? Number.POSITIVE_INFINITY
      give = Math.min(give, Math.max(0, cap - used))
      if (give <= 0) return { amount: 0, exp: user.exp, level: levelOf(user.exp).level, levelUp: false }
      run(
        `INSERT INTO daily_exp(user_id, day, task_key, amount) VALUES(?, ?, ?, ?)
         ON CONFLICT(user_id, day, task_key) DO UPDATE SET amount = amount + excluded.amount`,
        userId,
        day,
        opts.dailyKey,
        give,
      )
    }

    const before = levelOf(user.exp).level
    const exp = user.exp + give
    const after = levelOf(exp).level
    run('UPDATE users SET exp = ?, updated_at = ? WHERE id = ?', exp, nowIso(), userId)
    run(
      'INSERT INTO exp_logs(id, user_id, reason, amount, created_at) VALUES(?, ?, ?, ?, ?)',
      uid('exp'),
      userId,
      reason,
      give,
      nowIso(),
    )
    if (after > before) {
      const meta = LEVELS[after]!
      pushNotification({
        userId,
        type: 'level',
        title: `你升到了 LV${after} · ${meta.title}`,
        content: `解锁权益：${meta.perks.join(' / ')}`,
        link: '/level',
      })
    }
    return { amount: give, exp, level: after, levelUp: after > before }
  })
}

export function rewardDaily(userId: string, key: string, reason: string): number {
  const task = DAILY_TASKS.find((t) => t.key === key)
  if (!task) return 0
  return awardExp(userId, reason, task.reward, { dailyKey: key, dailyCap: task.reward * task.max }).amount
}

export function completeGrowth(userId: string, key: string): boolean {
  const task = GROWTH_TASKS.find((t) => t.key === key)
  if (!task) return false
  const exists = get<{ task_key: string }>(
    'SELECT task_key FROM growth_tasks WHERE user_id = ? AND task_key = ?',
    userId,
    key,
  )
  if (exists) return false
  run('INSERT INTO growth_tasks(user_id, task_key, created_at) VALUES(?, ?, ?)', userId, key, nowIso())
  awardExp(userId, `成长任务 · ${task.title}`, task.reward)
  return true
}

export function checkIn(userId: string): { ok: boolean; reward: number; streak: number; exp: number } {
  const today = dayKey()
  const existing = get<{ day: string }>('SELECT day FROM checkins WHERE user_id = ? AND day = ?', userId, today)
  if (existing) {
    const user = get<{ exp: number }>('SELECT exp FROM users WHERE id = ?', userId)
    return { ok: false, reward: 0, streak: streakOf(userId), exp: Number(user?.exp ?? 0) }
  }
  const last = get<{ day: string; streak: number }>(
    'SELECT day, streak FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 1',
    userId,
  )
  const streak = last?.day === yesterdayKey() ? Number(last.streak) + 1 : 1
  const reward = 5 + Math.min(10, streak - 1)
  run(
    'INSERT INTO checkins(user_id, day, reward, streak, created_at) VALUES(?, ?, ?, ?, ?)',
    userId,
    today,
    reward,
    streak,
    nowIso(),
  )
  const result = awardExp(userId, `每日签到（连续 ${streak} 天）`, reward)
  if (streak >= 7) completeGrowth(userId, 'streak7')
  return { ok: true, reward, streak, exp: result.exp }
}

export function streakOf(userId: string): number {
  const latest = get<{ day: string; streak: number }>(
    'SELECT day, streak FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 1',
    userId,
  )
  if (!latest) return 0
  if (latest.day === dayKey() || latest.day === yesterdayKey()) return Number(latest.streak)
  return 0
}

export function taskStatus(userId: string, task: LevelTask) {
  if (task.type === 'growth') {
    const done = !!get('SELECT 1 FROM growth_tasks WHERE user_id = ? AND task_key = ?', userId, task.key)
    return { done: done ? 1 : 0, target: 1, completed: done }
  }
  const gained = Number(
    get<{ amount: number }>(
      'SELECT amount FROM daily_exp WHERE user_id = ? AND day = ? AND task_key = ?',
      userId,
      dayKey(),
      task.key,
    )?.amount ?? 0,
  )
  const done = Math.min(task.max, Math.floor(gained / task.reward))
  return { done, target: task.max, completed: done >= task.max }
}

export function levelSummary(userId: string) {
  const user = get<{ exp: number }>('SELECT exp FROM users WHERE id = ?', userId)
  const exp = Number(user?.exp ?? 0)
  const todayExp = Number(
    get<{ n: number }>(
      "SELECT COALESCE(SUM(amount), 0) AS n FROM exp_logs WHERE user_id = ? AND created_at >= ?",
      userId,
      `${dayKey()}T00:00:00`,
    )?.n ?? 0,
  )
  const logs = all<{ id: string; reason: string; amount: number; created_at: string }>(
    'SELECT id, reason, amount, created_at FROM exp_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
    userId,
  )
  const checkin = get<{ day: string; streak: number }>(
    'SELECT day, streak FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 1',
    userId,
  )
  const daily = DAILY_TASKS.map((t) => ({ ...t, ...taskStatus(userId, t) }))
  const growth = GROWTH_TASKS.map((t) => ({ ...t, ...taskStatus(userId, t) }))
  return {
    exp,
    todayExp,
    ...levelProgress(exp),
    streak: streakOf(userId),
    checkedInToday: checkin?.day === dayKey(),
    dailyTasks: daily,
    growthTasks: growth,
    logs: logs.map((l) => ({ id: l.id, reason: l.reason, amount: l.amount, at: l.created_at })),
  }
}

export function voteQuota(userId: string): { quota: number; used: number; remain: number } {
  const user = get<{ exp: number }>('SELECT exp FROM users WHERE id = ?', userId)
  const level = levelOf(Number(user?.exp ?? 0)).level
  const quota = 2 + (level >= 1 ? 1 : 0) + (level >= 3 ? 1 : 0)
  const used = Number(
    get<{ n: number }>('SELECT COALESCE(SUM(amount), 0) AS n FROM votes WHERE user_id = ? AND day = ?', userId, dayKey())?.n ?? 0,
  )
  return { quota, used, remain: Math.max(0, quota - used) }
}
