import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { todayKey } from '@/lib/utils'
import { apiPage, apiRequest, getApiToken } from '@/lib/api'
import { toast } from 'sonner'
import { useUIStore } from './ui.service'
import { useUserService } from './user.service'
import type { Bookmark, BookmarkPosition, Danmaku, Note, ReaderFont, ReaderSettings, ReadProgress } from '@/types'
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
  bookmarkCount: number
  bookmarkRevision: number
  notes: Note[]
  noteCount: number
  noteRevision: number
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
  addBookmark: (bookId: string, chapterId: string, position: BookmarkPosition) => Promise<void>
  removeBookmark: (id: string) => Promise<void>
  addNote: (n: Omit<Note, 'id' | 'createdAt'>) => Promise<boolean>
  removeNote: (id: string) => Promise<boolean>
  addDanmaku: (chapterId: string, paraIndex: number, text: string) => Promise<boolean>
  rateChapter: (chapterId: string, value: ChapterRatingValue) => void
  logReading: (minutes: number) => void
  addCustomFont: (font: ReaderFont) => void
}

// 同日分钟数只累加。用最新的站点日期推算七天窗口，避免浏览器时区或间隔多天的上报带回旧日期。
export function mergeReadingLog(previous: Record<string, number>, incoming: Record<string, number>) {
  const dates = [...Object.keys(previous), ...Object.keys(incoming)].sort()
  const latest = dates.at(-1)
  const log: Record<string, number> = {}
  if (!latest) return log
  const end = Date.parse(latest)
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(end - offset * 86_400_000).toISOString().slice(0, 10)
    // 首次阅读上报可能只返回一天，不能把尚未读取的更早日期当成零分钟。
    if (date < dates[0]) continue
    log[date] = Math.max(previous[date] ?? 0, incoming[date] ?? 0)
  }
  return log
}

const sending = new Map<string, Promise<unknown>>()

/** 只等待当前会话的笔记增删，避免把已生效、尚未确认的写入重复计数。 */
export function pendingNoteWrites(token: string) {
  const writes: Promise<unknown>[] = []
  for (const [key, request] of sending) if (key.startsWith(token + ':me/notes')) writes.push(request)
  return writes
}

async function send<Result>(path: string, body?: unknown) {
  if (!useUserService.getState().currentUserId) {
    useUIStore.getState().setAuthOpen(true)
    return null
  }
  const token = getApiToken()
  const key = token + ':' + path
  if (sending.has(key)) return null
  const request = apiRequest<Result>(path, body ? 'POST' : 'DELETE', body)
  sending.set(key, request)
  try {
    const result = await request
    return token === getApiToken() ? result : null
  } catch (error) {
    if (token === getApiToken()) toast.error(error instanceof Error ? error.message : '未能保存，请重试')
    return null
  } finally { sending.delete(key) }
}

export const useReaderService = create<ReaderState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      progress: {},
      bookmarkCount: 0,
      bookmarkRevision: 0,
      notes: [],
      noteCount: 0,
      noteRevision: 0,
      danmaku: [],
      ratings: {},
      readingLog: {},
      customFonts: [],

      setSetting: (key, value) => set((s) => ({ settings: { ...s.settings, [key]: value } })),
      resetSettings: () => set({ settings: DEFAULT_SETTINGS }),

      async addBookmark(bookId, chapterId, position) {
        const result = await send<Bookmark & { created: boolean }>('me/bookmarks', { bookId, chapterId, position })
        if (!result) return
        set(state => ({ bookmarkCount: state.bookmarkCount + (result.created ? 1 : 0), bookmarkRevision: state.bookmarkRevision + 1 }))
        toast.success('已添加书签', { id: 'bookmark-action', position: 'bottom-center' })
      },
      async removeBookmark(id) {
        if (!await send('me/bookmarks/' + encodeURIComponent(id))) return
        set(state => ({ bookmarkCount: Math.max(0, state.bookmarkCount - 1), bookmarkRevision: state.bookmarkRevision + 1 }))
        toast.success('已移除书签', { id: 'bookmark-action', position: 'bottom-center' })
      },
      async addNote(input) {
        const note = await send<Note>('me/notes', input)
        if (!note?.id) return false
        set(state => ({
          notes: [note, ...state.notes.filter(item => item.id !== note.id)],
          noteCount: state.noteCount + 1,
          noteRevision: state.noteRevision + 1,
        }))
        return true
      },
      async removeNote(id) {
        if (!await send('me/notes/' + encodeURIComponent(id))) return false
        set(state => ({
          notes: state.notes.filter(item => item.id !== id),
          noteCount: Math.max(0, state.noteCount - 1),
          noteRevision: state.noteRevision + 1,
        }))
        return true
      },
      async addDanmaku(chapterId, paraIndex, text) {
        const item = await send<Danmaku>(`chapters/${encodeURIComponent(chapterId)}/danmaku`, { paraIndex, text })
        if (!item?.id) return false
        set({ danmaku: [item, ...get().danmaku] })
        return true
      },
      async logReading(minutes) {
        const token = getApiToken()
        if (!token || !useUserService.getState().currentUserId) return
        const result = await send<{ day: string; total: number }>('me/reading-log', { minutes })
        if (!result || token !== getApiToken()) return
        set(state => ({ readingLog: mergeReadingLog(state.readingLog, { [result.day]: result.total }) }))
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
const noteScope = new Map<string, 'book' | 'chapter'>()

function syncContextToken(): void {
  const token = getApiToken() ?? ''
  if (token !== contextToken) {
    contextToken = token
    loadedProgress.clear()
    noteScope.clear()
  }
}

export function resetReaderContext(): void {
  contextToken = ''
  loadedProgress.clear()
  noteScope.clear()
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

/** 小书复用整书缓存，从书架回到划线时重新核对其他窗口的更改。大书只补齐当前章节。 */
export async function loadChapterNotes(bookId: string, chapterId: string, signal: AbortSignal, refresh = false) {
  const token = getApiToken()
  if (!token || !bookId || !chapterId) return
  syncContextToken()
  if (noteScope.get(bookId) === 'book' && !refresh) return
  const params = new URLSearchParams({ bookId, pageSize: '100' })
  const before = new Map(useReaderService.getState().notes
    .filter(note => note.bookId === bookId).map(note => [note.id, note]))
  const notes = new Map<string, Note>()
  const read = () => apiPage<Note>(`me/notes?${params}`, 'GET', undefined, signal)
  if (noteScope.get(bookId) !== 'chapter') {
    const first = await read()
    if (signal.aborted || token !== getApiToken()) return
    noteScope.set(bookId, first.meta.hasMore ? 'chapter' : 'book')
    if (!first.meta.hasMore) for (const note of first.data) notes.set(note.id, note)
  }
  if (noteScope.get(bookId) === 'chapter') {
    params.set('chapterId', chapterId)
    for (let page = 1; ; page++) {
      params.set('page', String(page))
      const result = await read()
      if (signal.aborted || token !== getApiToken()) return
      if (result.meta.page !== page || (result.meta.hasMore && !result.data.length)) throw new Error('笔记分页异常')
      for (const note of result.data) notes.set(note.id, note)
      if (!result.meta.hasMore) break
    }
  }
  useReaderService.setState(state => {
    // 只让响应覆盖请求前未变的条目，保留在途期间完成的新增、编辑和删除。
    for (const note of state.notes) {
      if (before.get(note.id) !== note) notes.set(note.id, note)
      before.delete(note.id)
    }
    for (const removed of before.keys()) notes.delete(removed)
    return { notes: [...notes.values()] }
  })
}
