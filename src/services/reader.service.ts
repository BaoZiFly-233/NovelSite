import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { todayKey } from '@/lib/utils'
import { apiRequest, getApiToken } from '@/lib/api'
import { toast } from 'sonner'
import { useUIStore } from './ui.service'
import { useUserService } from './user.service'
import { optimisticMutate } from '@/lib/optimistic-mutate'
import type { Bookmark, Danmaku, Note, ReaderFont, ReaderSettings, ReadProgress } from '@/types'
import { paperPreferences } from '@/lib/reader-paper'

/**
 * 阅读服务
 * ─ 阅读偏好（字体 / 字号 / 行距 / 主题 / 段评显示 / 弹幕 / 朗读语速）
 * ─ 阅读进度、书签、划线笔记、弹幕、阅读时长统计
 */

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontId: 'kai',
  fontSize: 18,
  lineHeight: 1.9,
  paraSpacing: 0.9,
  pageWidth: 720,
  ...paperPreferences(),
  comicMode: 'single',
  comicFit: 'screen',
  showParaCount: true,
  danmaku: true,
  danmakuOpacity: 0.5,
  ttsRate: 1,
  readingMode: 'scroll',
  pageEdge: 20,
  smoothPage: true,
  firstLineIndent: true,
  ttsFollow: true,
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
  toggleBookmark: (b: Omit<Bookmark, 'id' | 'createdAt'>) => Promise<void>
  removeBookmark: (id: string) => void
  addNote: (n: Omit<Note, 'id' | 'createdAt'>) => Promise<boolean>
  removeNote: (id: string) => void
  addDanmaku: (chapterId: string, paraIndex: number, text: string) => Promise<boolean>
  rateChapter: (chapterId: string, value: ChapterRatingValue) => void
  logReading: (minutes: number) => void
  addCustomFont: (font: ReaderFont) => void
}

const sending = new Set<string>()

async function send<Result>(path: string, body?: unknown) {
  if (!useUserService.getState().currentUserId) {
    useUIStore.getState().setAuthOpen(true)
    return null
  }
  const key = getApiToken() + ':' + path
  if (sending.has(key)) return null
  sending.add(key)
  try {
    return await apiRequest<Result>(path, body ? 'POST' : 'DELETE', body)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '未能保存，请重试')
    return null
  } finally { sending.delete(key) }
}

export const useReaderService = create<ReaderState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      progress: {},
      bookmarks: [],
      notes: [],
      danmaku: [],
      ratings: {},
      readingLog: {},
      customFonts: [],

      setSetting: (key, value) => set((s) => ({ settings: { ...s.settings, [key]: value } })),
      resetSettings: () => set({ settings: DEFAULT_SETTINGS }),

      async toggleBookmark(input) {
        if (!useUserService.getState().currentUserId) return useUIStore.getState().setAuthOpen(true)
        await optimisticMutate({
          key: `bookmark:${input.chapterId}`,
          apply: () => {
            const previous = get().bookmarks.find((item) => item.chapterId === input.chapterId)
            const rest = get().bookmarks.filter((item) => item.chapterId !== input.chapterId)
            set({ bookmarks: previous ? rest : [{ ...input, id: `pending:${input.chapterId}`, createdAt: new Date().toISOString() }, ...rest] })
            return () => set({ bookmarks: [...get().bookmarks.filter((item) => item.chapterId !== input.chapterId), ...(previous ? [previous] : [])] })
          },
          request: () => apiRequest<Bookmark & { deleted?: boolean }>('me/bookmarks', 'POST', input),
          commit: (result) => {
            const rest = get().bookmarks.filter((item) => item.chapterId !== input.chapterId)
            set({ bookmarks: result.deleted ? rest : [{ ...input, ...result }, ...rest] })
            toast(result.deleted ? '已移除书签' : '已添加书签')
          },
        })
      },
      async removeBookmark(id) {
        if (await send('me/bookmarks/' + encodeURIComponent(id))) set({ bookmarks: get().bookmarks.filter((item) => item.id !== id) })
      },
      async addNote(input) {
        const note = await send<Note>('me/notes', input)
        if (!note?.id) return false
        set((s) => ({ notes: [note, ...s.notes] }))
        return true
      },
      async removeNote(id) {
        if (await send('me/notes/' + encodeURIComponent(id))) set({ notes: get().notes.filter((item) => item.id !== id) })
      },
      async addDanmaku(chapterId, paraIndex, text) {
        const item = await send<Danmaku>(`chapters/${encodeURIComponent(chapterId)}/danmaku`, { paraIndex, text })
        if (!item?.id) return false
        set({ danmaku: [item, ...get().danmaku] })
        return true
      },
      async logReading(minutes) {
        if (!useUserService.getState().currentUserId) return
        const result = await send<{ day: string; total: number }>('me/reading-log', { minutes })
        if (result) set({ readingLog: { ...get().readingLog, [result.day]: result.total } })
      },
      async rateChapter(chapterId, value) {
        const result = await send<ChapterRating>(`chapters/${encodeURIComponent(chapterId)}/rate`, { value })
        if (result) set({ ratings: { ...get().ratings, [chapterId]: result } })
      },

      addCustomFont: (font) => set((s) => ({ customFonts: [...s.customFonts, font] })),
    }),
    {
      name: 'zhiyuan-reader',
      storage: persistStorage,
      skipHydration: true,
      partialize: (state) => ({ settings: state.settings }),
      merge: (saved, state) => {
        const settings = (saved as Partial<ReaderState>)?.settings
        return { ...state, settings: { ...DEFAULT_SETTINGS, ...settings, ...paperPreferences(settings) } }
      },
    },
  ),
)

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

let contextToken = ''
const loadedProgress = new Map<string, Promise<void>>()
const loadedContext = new Set<string>()

function syncContextToken(): void {
  const token = getApiToken() ?? ''
  if (token !== contextToken) {
    contextToken = token
    loadedProgress.clear()
    loadedContext.clear()
  }
}

export function resetReaderContext(): void {
  contextToken = ''
  loadedProgress.clear()
  loadedContext.clear()
}

/** 只读取当前作品的最新阅读位置，用于继续阅读与滚动恢复。 */
export async function loadBookProgress(bookId: string): Promise<void> {
  const token = getApiToken()
  if (!token || !bookId) return
  syncContextToken()
  const inflight = loadedProgress.get(bookId)
  if (inflight) return inflight
  const request = readBookProgress(bookId, token).catch(() => {
    if (loadedProgress.get(bookId) === request) loadedProgress.delete(bookId)
  })
  loadedProgress.set(bookId, request)
  return request
}

async function readBookProgress(bookId: string, token: string) {
  const result = await apiRequest<{
    progress: {
      chapter_id: string | null
      chapter_index: number
      percent: number
      updated_at: string
      paraIndex?: number | null
      paraOffset?: number | null
    } | null
  }>(`me/progress/${encodeURIComponent(bookId)}`)
  if (token !== getApiToken()) return
  const progress = result?.progress
  if (!progress) return
  const existing = useReaderService.getState().progress[bookId]
  if (existing?.at && existing.at > progress.updated_at) return
  useReaderService.setState(state => ({
    progress: {
      ...state.progress,
      [bookId]: {
        chapterId: progress.chapter_id ?? undefined,
        chapterIndex: Number(progress.chapter_index),
        percent: Number(progress.percent),
        paraIndex: progress.paraIndex ?? undefined,
        paraOffset: progress.paraOffset ?? undefined,
        at: progress.updated_at,
      },
    },
  }))
}

/** 按当前作品加载书签与划线笔记，避免登录时一次性拉取全量数据。 */
export async function loadBookContext(bookId: string): Promise<void> {
  const token = getApiToken()
  if (!token || !bookId) return
  syncContextToken()
  if (loadedContext.has(bookId)) return
  loadedContext.add(bookId)
  const encoded = encodeURIComponent(bookId)
  try {
    const [notes, bookmarks] = await Promise.all([
      apiRequest<Note[]>(`me/notes?bookId=${encoded}`),
      apiRequest<Bookmark[]>(`me/bookmarks?bookId=${encoded}`),
    ])
    if (token !== getApiToken()) return
    useReaderService.setState(state => ({
      notes: [...state.notes.filter(note => note.bookId !== bookId), ...notes],
      bookmarks: [...state.bookmarks.filter(bookmark => bookmark.bookId !== bookId), ...bookmarks],
    }))
  } catch {
    loadedContext.delete(bookId)
  }
}
