import confetti from 'canvas-confetti'
import { toast } from 'sonner'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { todayKey, uid, yesterdayKey } from '@/lib/utils'
import { useNotificationService } from './notification.service'

/**
 * 等级服务
 * ─ 等级区间参考 B 站：LV0 0 / LV1 50 / LV2 200 / LV3 1500 / LV4 4500 / LV5 10800 / LV6 28800
 * ─ 经验来源：签到、阅读、评论、点赞、发布、分享、投票…… 每日有上限
 * ─ 等级图标使用 B 站官方 SVG（public/levels/lv0…lv6.svg），加载失败时回退到自绘 SVG
 * ─ 配色与官方图标一致
 */

export interface LevelMeta {
  level: number
  /** 达到该等级所需累计经验 */
  need: number
  title: string
  /** 主色 */
  color: string
  /** 渐变副色 */
  color2: string
  perks: string[]
}

export const LEVELS: LevelMeta[] = [
  {
    level: 0,
    need: 0,
    title: '初识据点',
    color: '#C0C0C0',
    color2: '#D6D6D6',
    perks: ['浏览与阅读全站作品', '点赞、收藏、投推荐票'],
  },
  {
    level: 1,
    need: 50,
    title: '提笔读者',
    color: '#C0C0C0',
    color2: '#D6D6D6',
    perks: ['发布段评与章评', '每日推荐票 +1'],
  },
  {
    level: 2,
    need: 200,
    title: '墨香学徒',
    color: '#8BD29B',
    color2: '#A9E0B6',
    perks: ['发布社区动态', '创建与收藏书单'],
  },
  {
    level: 3,
    need: 1500,
    title: '据点书生',
    color: '#7BCDEF',
    color2: '#A3DCF4',
    perks: ['彩色评论与表情', '划线笔记', '每日推荐票 +1'],
  },
  {
    level: 4,
    need: 4500,
    title: '青崖居士',
    color: '#FEBB8B',
    color2: '#FFD0AE',
    perks: ['段评热评标记', '社区提案投票权', '自定义阅读主题'],
  },
  {
    level: 5,
    need: 10800,
    title: '云上先生',
    color: '#EE672A',
    color2: '#F58A58',
    perks: ['专属徽章与头衔', '评论附带书名链接', '活动优先报名'],
  },
  {
    level: 6,
    need: 28800,
    title: '据点传说',
    color: '#FF0000',
    color2: '#FF5A4D',
    perks: ['彩色昵称', '评论置顶', '入选据点名人堂'],
  },
]

export function levelOf(exp: number): LevelMeta {
  let cur = LEVELS[0] as LevelMeta
  for (const l of LEVELS) {
    if (exp >= l.need) cur = l
  }
  return cur
}

export function nextLevel(exp: number): LevelMeta | null {
  for (const l of LEVELS) {
    if (l.need > exp) return l
  }
  return null
}

export interface LevelProgress {
  level: LevelMeta
  next: LevelMeta | null
  /** 当前区间内的进度 0-100 */
  percent: number
  into: number
  span: number
  remain: number
}

export function levelProgress(exp: number): LevelProgress {
  const level = levelOf(exp)
  const next = nextLevel(exp)
  if (!next) return { level, next: null, percent: 100, into: exp - level.need, span: 0, remain: 0 }
  const span = next.need - level.need
  const into = exp - level.need
  return { level, next, percent: Math.min(100, (into / span) * 100), into, span, remain: next.need - exp }
}

export interface LevelTask {
  id: string
  title: string
  desc: string
  /** 每次动作获得的经验 */
  reward: number
  /** 每日可完成次数（成长任务为 1） */
  max: number
  type: 'daily' | 'growth'
  /** 计数键 */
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

export interface ExpLog {
  id: string
  reason: string
  amount: number
  at: string
}

export interface AddExpOptions {
  /** 每日计数键：同一个键累计到 dailyCap 后不再发放 */
  dailyKey?: string
  dailyCap?: number
}

interface LevelState {
  exp: number
  todayKey: string
  todayExp: number
  streak: number
  lastCheckIn: string | null
  checkInDays: string[]
  /** 每日任务计数：key -> 今日已获得经验 */
  daily: Record<string, number>
  /** 成长任务完成标记 */
  growth: Record<string, number>
  logs: ExpLog[]
  levelUp: { level: number; at: string } | null

  addExp: (reason: string, amount: number, opts?: AddExpOptions) => number
  checkIn: () => { ok: boolean; reward: number; streak: number }
  completeGrowth: (key: string) => boolean
  setExp: (exp: number) => void
  clearLevelUp: () => void
  reset: () => void
}

const INITIAL_EXP = 1492

function celebrate(level: number) {
  try {
    confetti({ particleCount: 90, spread: 75, origin: { y: 0.62 } })
    window.setTimeout(() => {
      confetti({ particleCount: 50, angle: 60, spread: 55, origin: { x: 0.1, y: 0.7 } })
      confetti({ particleCount: 50, angle: 120, spread: 55, origin: { x: 0.9, y: 0.7 } })
    }, 220)
  } catch {
    /* 忽略：环境不支持 canvas 时仅保留 toast */
  }
  const meta = LEVELS[level]
  toast.success(`恭喜升级到 LV${level} · ${meta?.title ?? ''}`, {
    description: `解锁：${meta?.perks.join(' / ')}`,
    duration: 6000,
  })
}

export const useLevelService = create<LevelState>()(
  persist(
    (set, get) => ({
      exp: INITIAL_EXP,
      todayKey: todayKey(),
      todayExp: 0,
      streak: 6,
      lastCheckIn: yesterdayKey(),
      checkInDays: Array.from({ length: 6 }, (_, i) => {
        const d = new Date()
        d.setDate(d.getDate() - (6 - i))
        return todayKey(d)
      }),
      daily: {},
      growth: {},
      logs: [
        { id: 'seed-1', reason: '发表段评', amount: 2, at: new Date(Date.now() - 3 * 3600_000).toISOString() },
        { id: 'seed-2', reason: '阅读章节', amount: 1, at: new Date(Date.now() - 5 * 3600_000).toISOString() },
        { id: 'seed-3', reason: '点赞', amount: 1, at: new Date(Date.now() - 9 * 3600_000).toISOString() },
        { id: 'seed-4', reason: '每日签到（连续 6 天）', amount: 10, at: new Date(Date.now() - 26 * 3600_000).toISOString() },
      ],
      levelUp: null,

      addExp: (reason, amount, opts) => {
        const s = get()
        const today = todayKey()
        let daily = s.daily
        let todayExp = s.todayExp
        let streak = s.streak
        if (s.todayKey !== today) {
          daily = {}
          todayExp = 0
          if (s.lastCheckIn && s.lastCheckIn !== yesterdayKey()) streak = 0
        }

        let give = amount
        if (opts?.dailyKey) {
          const used = daily[opts.dailyKey] ?? 0
          const cap = opts.dailyCap ?? Number.POSITIVE_INFINITY
          give = Math.min(amount, Math.max(0, cap - used))
          if (give <= 0) return 0
          daily = { ...daily, [opts.dailyKey]: used + give }
        }

        const before = levelOf(s.exp).level
        const exp = s.exp + give
        const after = levelOf(exp).level
        const log: ExpLog = { id: uid('exp'), reason, amount: give, at: new Date().toISOString() }

        set({
          exp,
          daily,
          todayExp: todayExp + give,
          todayKey: today,
          streak,
          logs: [log, ...s.logs].slice(0, 80),
          levelUp: after > before ? { level: after, at: new Date().toISOString() } : s.levelUp,
        })

        if (after > before) {
          celebrate(after)
          useNotificationService.getState().push({
            type: 'level',
            title: `你升到了 LV${after} · ${LEVELS[after]?.title ?? ''}`,
            content: `解锁权益：${LEVELS[after]?.perks.join(' / ')}`,
            link: '/level',
            silent: true,
          })
        }
        return give
      },

      checkIn: () => {
        const s = get()
        const today = todayKey()
        if (s.lastCheckIn === today) return { ok: false, reward: 0, streak: s.streak }
        const streak = s.lastCheckIn === yesterdayKey() ? s.streak + 1 : 1
        const reward = 5 + Math.min(10, streak - 1)
        set({
          lastCheckIn: today,
          streak,
          checkInDays: [...s.checkInDays.filter((d) => d !== today), today].slice(-60),
        })
        get().addExp(`每日签到（连续 ${streak} 天）`, reward, { dailyKey: 'checkin', dailyCap: 100 })
        if (streak === 7) get().completeGrowth('streak7')
        return { ok: true, reward, streak }
      },

      completeGrowth: (key) => {
        const s = get()
        if (s.growth[key]) return false
        const task = GROWTH_TASKS.find((t) => t.key === key)
        set({ growth: { ...s.growth, [key]: 1 } })
        if (task) get().addExp(`成长任务 · ${task.title}`, task.reward)
        return true
      },

      setExp: (exp) => set({ exp: Math.max(0, exp) }),
      clearLevelUp: () => set({ levelUp: null }),
      reset: () =>
        set({
          exp: INITIAL_EXP,
          todayExp: 0,
          daily: {},
          growth: {},
          streak: 6,
          lastCheckIn: yesterdayKey(),
          levelUp: null,
          logs: [],
        }),
    }),
    { name: 'zhiyuan-level', storage: persistStorage, skipHydration: true },
  ),
)

/** 任务进度（供 UI 展示） */
export function taskStatus(task: LevelTask, s: Pick<LevelState, 'daily' | 'growth'>): { done: number; target: number; completed: boolean } {
  if (task.type === 'growth') {
    return { done: s.growth[task.key] ? 1 : 0, target: 1, completed: !!s.growth[task.key] }
  }
  const gained = s.daily[task.key] ?? 0
  const done = Math.min(task.max, Math.floor(gained / task.reward))
  return { done, target: task.max, completed: done >= task.max }
}

/** 快捷：完成某个每日动作（自动带上限） */
export function rewardDaily(key: string, reason: string): number {
  const task = DAILY_TASKS.find((t) => t.key === key)
  if (!task) return 0
  return useLevelService.getState().addExp(reason, task.reward, { dailyKey: key, dailyCap: task.reward * task.max })
}
