import { toast } from 'sonner'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { hoursAgo } from '@/config/site'
import { navigateTo } from '@/lib/navigate'
import { pick, uid } from '@/lib/utils'
import type { Notification, NotificationPrefs, NotificationType } from '@/types'

/**
 * 通知服务
 * ─ 所有站内通知（系统 / 点赞 / 评论 / 关注 / 更新 / 等级 / 提及）统一从这里出入
 * ─ 支持未读计数、按类型过滤、全部已读、免打扰时段、类型开关
 * ─ 演示环境内置「实时互动模拟」：定时或手动触发他人互动
 */

export const NOTIFICATION_META: Record<
  NotificationType,
  { label: string; tone: string; icon: string }
> = {
  system: { label: '系统', tone: 'text-foreground', icon: 'Megaphone' },
  like: { label: '点赞', tone: 'text-primary', icon: 'Heart' },
  comment: { label: '评论', tone: 'text-foreground', icon: 'MessageCircle' },
  follow: { label: '关注', tone: 'text-foreground', icon: 'UserPlus' },
  update: { label: '更新', tone: 'text-foreground', icon: 'BookOpen' },
  level: { label: '等级', tone: 'text-foreground', icon: 'Award' },
  mention: { label: '提及', tone: 'text-foreground', icon: 'AtSign' },
}

export const NOTIFICATION_TABS: { id: 'all' | NotificationType; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'comment', label: '评论' },
  { id: 'like', label: '点赞' },
  { id: 'follow', label: '关注' },
  { id: 'update', label: '更新' },
  { id: 'system', label: '系统' },
  { id: 'level', label: '等级' },
]

const DEFAULT_PREFS: NotificationPrefs = {
  like: true,
  comment: true,
  follow: true,
  update: true,
  system: true,
  level: true,
  mention: true,
  quiet: false,
  quietStart: '23:00',
  quietEnd: '08:00',
  demoRealtime: true,
}

const SEED_NOTIFICATIONS: Notification[] = [
  {
    id: 'n1',
    type: 'system',
    title: '春季征文「山海之间」开始征稿',
    content: '不限题材，不设奖金。入选作品将获得首页推荐位与编辑专访。',
    actorId: 'u_e1',
    link: '/promote',
    createdAt: hoursAgo(1),
    read: false,
  },
  {
    id: 'n2',
    type: 'level',
    title: '你距离 LV3 只差 8 点经验',
    content: '完成今日任务即可升级，解锁「彩色评论与表情 / 划线笔记 / 每日推荐票 +1」。',
    link: '/level',
    createdAt: hoursAgo(2),
    read: false,
  },
  {
    id: 'n3',
    type: 'comment',
    title: '青崖散人 回复了你的段评',
    content: '「被你发现了」——来自《青崖白鹿》第一章。',
    actorId: 'u_a1',
    link: '/book/b1',
    bookId: 'b1',
    createdAt: hoursAgo(3),
    read: false,
  },
  {
    id: 'n4',
    type: 'like',
    title: '凌晨四点的猫 赞了你的段评',
    content: '「先顾着别人，再顾着自己」——这句我记了十年。',
    actorId: 'u_r1',
    link: '/book/b1',
    bookId: 'b1',
    createdAt: hoursAgo(4),
    read: false,
  },
  {
    id: 'n5',
    type: 'update',
    title: '《青崖白鹿》更新了最新章节',
    content: '最新章节已发布，快去阅读吧',
    actorId: 'u_a1',
    link: '/book/b1',
    bookId: 'b1',
    createdAt: hoursAgo(5),
    read: false,
  },
  {
    id: 'n6',
    type: 'follow',
    title: '檐下雨 关注了你',
    content: '点击查看 Ta 的主页',
    actorId: 'u_r3',
    link: '/u/u_r3',
    createdAt: hoursAgo(8),
    read: false,
  },
  {
    id: 'n7',
    type: 'mention',
    title: '慢读患者 在书单里提到了你',
    content: '「适合下雨天读的八本书」新增了《青崖白鹿》。',
    actorId: 'u_r8',
    link: '/community?tab=lists',
    createdAt: hoursAgo(20),
    read: true,
  },
  {
    id: 'n8',
    type: 'like',
    title: '吃书的小怪兽 赞了你的动态',
    content: '你的动态「凌晨四点读完第四章」获得 12 个赞。',
    actorId: 'u_r2',
    link: '/community',
    createdAt: hoursAgo(27),
    read: true,
  },
  {
    id: 'n9',
    type: 'update',
    title: '《深空回信》更新了最新章节',
    content: '最新章节已发布，快去阅读吧',
    actorId: 'u_a2',
    link: '/book/b2',
    bookId: 'b2',
    createdAt: hoursAgo(31),
    read: true,
  },
  {
    id: 'n10',
    type: 'comment',
    title: '不更就寄刀片 评论了你的动态',
    content: '「文明催更，从我做起。」',
    actorId: 'u_r7',
    link: '/community',
    createdAt: hoursAgo(40),
    read: true,
  },
  {
    id: 'n11',
    type: 'follow',
    title: '选书人·闻笛 关注了你',
    content: '点击查看 Ta 的主页',
    actorId: 'u_e3',
    link: '/u/u_e3',
    createdAt: hoursAgo(52),
    read: true,
  },
  {
    id: 'n12',
    type: 'system',
    title: '欢迎来到据点',
    content: '这是一个非盈利的民间小说站。没有广告，没有付费章节。',
    actorId: 'u_e1',
    link: '/promote',
    createdAt: hoursAgo(120),
    read: true,
  },
]

type PushInput = Omit<Notification, 'id' | 'createdAt' | 'read'> & { silent?: boolean }

interface NotificationState {
  items: Notification[]
  prefs: NotificationPrefs
  /** 每次有新通知 +1，铃铛据此播放动画 */
  ping: number

  push: (n: PushInput) => Notification
  markRead: (id: string) => void
  markAllRead: (type?: NotificationType | 'all') => void
  remove: (id: string) => void
  clearRead: () => void
  setPref: <K extends keyof NotificationPrefs>(key: K, value: NotificationPrefs[K]) => void
  /** 演示：模拟一条他人互动通知 */
  simulate: () => Notification | null
  reset: () => void
}

function inQuietHours(prefs: NotificationPrefs): boolean {
  if (!prefs.quiet) return false
  const now = new Date()
  const cur = now.getHours() * 60 + now.getMinutes()
  const [sh = 23, sm = 0] = prefs.quietStart.split(':').map(Number)
  const [eh = 8, em = 0] = prefs.quietEnd.split(':').map(Number)
  const start = sh * 60 + sm
  const end = eh * 60 + em
  return start <= end ? cur >= start && cur < end : cur >= start || cur < end
}

const ACTORS = ['u_r1', 'u_r2', 'u_r3', 'u_r4', 'u_r5', 'u_r6', 'u_r7', 'u_r8', 'u_r9', 'u_r10']
const ACTOR_NAMES: Record<string, string> = {
  u_r1: '凌晨四点的猫',
  u_r2: '吃书的小怪兽',
  u_r3: '檐下雨',
  u_r4: '骑鲸去上班',
  u_r5: '一苇渡江',
  u_r6: '桃子汽水',
  u_r7: '不更就寄刀片',
  u_r8: '慢读患者',
  u_r9: '槐花落满头',
  u_r10: '深夜赶稿人',
}
const UPDATE_BOOKS = [
  { id: 'b1', title: '青崖白鹿', chapter: '第 143 章 · 雨后' },
  { id: 'b2', title: '深空回信', chapter: '第 97 章 · 回音' },
  { id: 'b3', title: '雾岛来信', chapter: '第 81 章 · 第十一封信' },
  { id: 'b21', title: '魔王大人今天也在打工', chapter: '第 151 章 · 团建' },
  { id: 'b28', title: '欢迎来到第零层', chapter: '第 191 章 · 回家' },
]
const LIKE_CONTENTS = [
  '「先顾着别人，再顾着自己」——这句我记了十年。',
  '「雨让开了一条路」，这个画面记一辈子。',
  '「我们还不会听」——全书主题。',
  '你的段评写得太好了，点了赞。',
]
const REPLY_CONTENTS = ['同感！', '哈哈哈哈确实', '你说得对', '蹲一个后续', '这段我也反复看了三遍', '已经收藏你的评论了']
const MENTION_CONTENTS = ['在书单里提到了你', '在动态里 @ 了你', '在共读帖里引用了你的段评']

export const useNotificationService = create<NotificationState>()(
  persist(
    (set, get) => ({
      items: SEED_NOTIFICATIONS,
      prefs: DEFAULT_PREFS,
      ping: 0,

      push: ({ silent, ...n }) => {
        const item: Notification = { ...n, id: uid('nt'), createdAt: new Date().toISOString(), read: false }
        const { prefs } = get()
        set((s) => ({ items: [item, ...s.items].slice(0, 200), ping: s.ping + 1 }))

        const enabled = prefs[item.type as keyof NotificationPrefs] !== false
        if (!silent && enabled && !inQuietHours(prefs)) {
          toast(item.title, {
            description: item.content,
            action: item.link ? { label: '查看', onClick: () => navigateTo(item.link as string) } : undefined,
          })
        }
        return item
      },

      markRead: (id) =>
        set((s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) })),

      markAllRead: (type = 'all') =>
        set((s) => ({
          items: s.items.map((n) => (type === 'all' || n.type === type ? { ...n, read: true } : n)),
        })),

      remove: (id) => set((s) => ({ items: s.items.filter((n) => n.id !== id) })),

      clearRead: () => set((s) => ({ items: s.items.filter((n) => !n.read) })),

      setPref: (key, value) => set((s) => ({ prefs: { ...s.prefs, [key]: value } })),

      simulate: () => {
        const actor = pick(ACTORS)
        const name = ACTOR_NAMES[actor] ?? '书友'
        const roll = Math.random()
        let n: PushInput
        if (roll < 0.28) {
          n = { type: 'like', title: `${name} 赞了你的段评`, content: pick(LIKE_CONTENTS), actorId: actor, link: '/book/b1' }
        } else if (roll < 0.52) {
          n = { type: 'comment', title: `${name} 回复了你`, content: pick(REPLY_CONTENTS), actorId: actor, link: '/community' }
        } else if (roll < 0.68) {
          n = { type: 'follow', title: `${name} 关注了你`, content: '点击查看 Ta 的主页', actorId: actor, link: `/u/${actor}` }
        } else if (roll < 0.86) {
          const b = pick(UPDATE_BOOKS)
          n = { type: 'update', title: `《${b.title}》更新了最新章节`, content: b.chapter, actorId: 'u_e1', link: `/book/${b.id}`, bookId: b.id }
        } else {
          n = { type: 'mention', title: `${name} ${pick(MENTION_CONTENTS)}`, content: '点击查看详情', actorId: actor, link: '/community' }
        }
        return get().push(n)
      },

      reset: () => set({ items: SEED_NOTIFICATIONS, prefs: DEFAULT_PREFS, ping: 0 }),
    }),
    { name: 'zhiyuan-notifications', storage: persistStorage, skipHydration: true },
  ),
)

export function unreadCount(items: Notification[]): number {
  return items.reduce((n, item) => n + (item.read ? 0 : 1), 0)
}
