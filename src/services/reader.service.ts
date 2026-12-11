import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { todayKey, uid } from '@/lib/utils'
import type { Bookmark, Danmaku, Note, ReaderFont, ReaderSettings, ReaderTheme, ReadProgress } from '@/types'

/**
 * 阅读服务
 * ─ 阅读偏好（字体 / 字号 / 行距 / 主题 / 段评显示 / 弹幕 / 朗读语速）
 * ─ 阅读进度、书签、划线笔记、弹幕、阅读时长统计
 */

export const READER_THEMES: { id: ReaderTheme; name: string; bg: string; fg: string }[] = [
  { id: 'white', name: '纯白', bg: '#ffffff', fg: '#09090b' },
  { id: 'sepia', name: '羊皮纸', bg: '#faf6ef', fg: '#3b332b' },
  { id: 'green', name: '护眼', bg: '#e9f1e1', fg: '#26301f' },
  { id: 'gray', name: '灰调', bg: '#f4f4f5', fg: '#18181b' },
  { id: 'night', name: '夜间', bg: '#0b0b0c', fg: '#d4d4d8' },
  { id: 'ink', name: '墨色', bg: '#1c1c1e', fg: '#d4d4d8' },
]

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontId: 'kai',
  fontSize: 18,
  lineHeight: 1.9,
  paraSpacing: 0.9,
  pageWidth: 720,
  theme: 'white',
  showInlineHot: true,
  showParaCount: true,
  danmaku: true,
  danmakuOpacity: 0.5,
  ttsRate: 1,
}

export type ChapterRatingValue = 'good' | 'normal' | 'bad'

export interface ChapterRating {
  good: number
  normal: number
  bad: number
  mine: ChapterRatingValue | null
}

interface ReaderState {
  settings: ReaderSettings
  progress: Record<string, ReadProgress>
  bookmarks: Bookmark[]
  notes: Note[]
  /** 用户发送的弹幕 */
  danmaku: Danmaku[]
  /** 章节评价：chapterId -> { 精彩 / 一般 / 拖沓 } */
  ratings: Record<string, ChapterRating>
  /** 阅读时长：日期 -> 分钟 */
  readingLog: Record<string, number>
  /** 本地导入的字体（仅当前会话，不持久化） */
  customFonts: ReaderFont[]

  setSetting: <K extends keyof ReaderSettings>(key: K, value: ReaderSettings[K]) => void
  resetSettings: () => void
  setProgress: (bookId: string, chapterIndex: number, percent: number) => void
  toggleBookmark: (b: Omit<Bookmark, 'id' | 'createdAt'>) => boolean
  removeBookmark: (id: string) => void
  addNote: (n: Omit<Note, 'id' | 'createdAt'>) => Note
  removeNote: (id: string) => void
  addDanmaku: (chapterId: string, paraIndex: number, text: string, authorId: string) => Danmaku
  rateChapter: (chapterId: string, value: ChapterRatingValue) => void
  logReading: (minutes: number) => void
  addCustomFont: (font: ReaderFont) => void
}

export const useReaderService = create<ReaderState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      progress: {
        b1: { chapterIndex: 0, percent: 0, at: new Date(Date.now() - 2 * 3600_000).toISOString() },
        b2: { chapterIndex: 2, percent: 35, at: new Date(Date.now() - 7 * 3600_000).toISOString() },
        b3: { chapterIndex: 0, percent: 0, at: new Date(Date.now() - 26 * 3600_000).toISOString() },
      },
      bookmarks: [
        {
          id: 'bm-seed-1',
          bookId: 'b1',
          chapterId: 'b1-c1',
          chapterIndex: 0,
          chapterTitle: '第一章 山中一日',
          excerpt: '先顾着别人，再顾着自己。',
          createdAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
        },
      ],
      notes: [
        {
          id: 'nt-seed-1',
          bookId: 'b1',
          chapterId: 'b1-c1',
          chapterIndex: 0,
          chapterTitle: '第一章 山中一日',
          paraIndex: 1,
          text: '先顾着别人，再顾着自己',
          thought: '师父教的顺序，其实也是做人的顺序。',
          createdAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
        },
        {
          id: 'nt-seed-2',
          bookId: 'b2',
          chapterId: 'b2-c1',
          chapterIndex: 0,
          chapterTitle: '第一章 归雁',
          paraIndex: 36,
          text: '是有人，在三百年后，替它改的。',
          thought: '船名是最长的伏笔。',
          createdAt: new Date(Date.now() - 1 * 86400_000).toISOString(),
        },
      ],
      danmaku: [],
      ratings: {},
      readingLog: {
        [todayKey()]: 46,
        [dayOffset(-1)]: 82,
        [dayOffset(-2)]: 35,
        [dayOffset(-3)]: 120,
        [dayOffset(-4)]: 64,
        [dayOffset(-5)]: 0,
        [dayOffset(-6)]: 95,
      },
      customFonts: [],

      setSetting: (key, value) => set((s) => ({ settings: { ...s.settings, [key]: value } })),
      resetSettings: () => set({ settings: DEFAULT_SETTINGS }),

      setProgress: (bookId, chapterIndex, percent) =>
        set((s) => ({
          progress: { ...s.progress, [bookId]: { chapterIndex, percent, at: new Date().toISOString() } },
        })),

      toggleBookmark: (b) => {
        const s = get()
        const exists = s.bookmarks.find((x) => x.bookId === b.bookId && x.chapterId === b.chapterId)
        if (exists) {
          set({ bookmarks: s.bookmarks.filter((x) => x.id !== exists.id) })
          return false
        }
        set({ bookmarks: [{ ...b, id: uid('bm'), createdAt: new Date().toISOString() }, ...s.bookmarks] })
        return true
      },

      removeBookmark: (id) => set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.id !== id) })),

      addNote: (n) => {
        const note: Note = { ...n, id: uid('note'), createdAt: new Date().toISOString() }
        set((s) => ({ notes: [note, ...s.notes] }))
        return note
      },

      removeNote: (id) => set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),

      addDanmaku: (chapterId, paraIndex, text, authorId) => {
        const d: Danmaku = { id: uid('dm'), chapterId, paraIndex, text, authorId, createdAt: new Date().toISOString() }
        set((s) => ({ danmaku: [...s.danmaku, d] }))
        return d
      },

      logReading: (minutes) =>
        set((s) => {
          const k = todayKey()
          return { readingLog: { ...s.readingLog, [k]: (s.readingLog[k] ?? 0) + minutes } }
        }),

      rateChapter: (chapterId, value) =>
        set((s) => {
          const cur = s.ratings[chapterId] ?? { good: 0, normal: 0, bad: 0, mine: null }
          const next = { ...cur }
          if (cur.mine) next[cur.mine] = Math.max(0, next[cur.mine] - 1)
          if (cur.mine === value) {
            next.mine = null
          } else {
            next[value] += 1
            next.mine = value
          }
          return { ratings: { ...s.ratings, [chapterId]: next } }
        }),

      addCustomFont: (font) => set((s) => ({ customFonts: [...s.customFonts, font] })),
    }),
    {
      name: 'zhiyuan-reader',
      storage: persistStorage,
      skipHydration: true,
      partialize: (s) => ({
        settings: s.settings,
        progress: s.progress,
        bookmarks: s.bookmarks,
        notes: s.notes,
        danmaku: s.danmaku,
        ratings: s.ratings,
        readingLog: s.readingLog,
      }),
    },
  ),
)

function dayOffset(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return todayKey(d)
}

/** 最近 N 天阅读时长 */
export function recentReading(log: Record<string, number>, days = 7): { date: string; label: string; minutes: number }[] {
  const out: { date: string; label: string; minutes: number }[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const k = todayKey(d)
    out.push({ date: k, label: `${d.getMonth() + 1}/${d.getDate()}`, minutes: log[k] ?? 0 })
  }
  return out
}
