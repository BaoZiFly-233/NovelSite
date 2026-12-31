import { useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { apiRequest, getApiToken } from '@/lib/api'
import { useContentSnapshot } from '@/lib/content-context'
import { optimisticMutate } from '@/lib/optimistic-mutate'
import type { Book, Bookmark, CategoryId, HistoryItem, NotificationPrefs, ReadProgress, ShelfItem } from '@/types'
import type { ChapterSummary, Illustration } from '../../shared/contracts/reader'
import type { ShelfPreferences } from '../../shared/contracts/library'
import { pendingNoteWrites, resetReaderContext, useReaderService } from './reader.service'
import { useNotificationService } from './notification.service'
import { useUIStore } from './ui.service'
import { useUserService } from './user.service'

export type ChapterMeta = ChapterSummary
export type LibraryBook = Pick<Book, 'id' | 'title' | 'author' | 'category' | 'coverUrl' | 'coverThumbUrl' | 'status' | 'format' | 'wordCount' | 'pageCount' | 'chapters' | 'updatedAt'> & { firstChapterId?: string | null; tags?: string[] }

export interface Draft {
  baseVersion?: string | null
  synced?: boolean
  title: string
  content: string
  illustrations?: Illustration[]
  updatedAt: string
  requestId?: string
}

interface Library {
  bookmarks: Bookmark[]
  bookmarkCount?: number
  noteCount?: number
  notes?: unknown[]
  readingLog: Record<string, number>
  shelf: ShelfItem[]
  history: HistoryItem[]
  progress: (ReadProgress & { bookId: string; updatedAt: string })[]
}

interface BookState {
  localRevision: number
  libraryBooks: { owner: string; ids: string; books: LibraryBook[] } | null
  shelf: ShelfItem[]
  history: HistoryItem[]
  status: 'loading' | 'ready' | 'error'
  detailsStatus: 'idle' | 'loading' | 'ready' | 'error'
  busy: Record<string, boolean>
  bookPatches: Record<string, Partial<Book>>
  drafts: Record<string, Draft>
  saveDraft: (key: string, draft: Draft) => void
  clearDraft: (key: string) => void
  patchBook: (bookId: string, patch: Partial<Book>) => void
  changeShelf: (bookId: string, action: 'add' | 'remove' | 'pin' | 'unpin') => Promise<void>
  updateShelf: (bookId: string, input: Partial<ShelfPreferences>) => Promise<boolean>
  clearHistory: () => Promise<void>
}

const initial = { localRevision: 0, libraryBooks: null, shelf: [], history: [], detailsStatus: 'idle' as const, busy: {}, drafts: {}, bookPatches: {}, status: 'loading' as const }
let shelfVersion = 0

export const useBookService = create<BookState>((set, get) => ({
  ...initial,
  saveDraft(key, draft) {
    localStorage.setItem('zhiyuan-draft:' + key, JSON.stringify(draft))
    set({ drafts: { ...get().drafts, [key]: draft } })
  },
  clearDraft(key) {
    const drafts = { ...get().drafts }
    delete drafts[key]
    localStorage.removeItem('zhiyuan-draft:' + key)
    set({ drafts })
  },
  patchBook(bookId, patch) {
    const patches = get().bookPatches
    set({ bookPatches: { ...patches, [bookId]: { ...patches[bookId], ...patch } } })
  },
  async updateShelf(bookId, input) {
    const token = getApiToken()
    if (!token || get().busy[bookId] || get().status !== 'ready') return false
    set({ busy: { ...get().busy, [bookId]: true } })
    try {
      const updated = await apiRequest<ShelfItem>('me/shelf/' + encodeURIComponent(bookId), 'PATCH', input)
      if (token !== getApiToken() || updated.bookId !== bookId) return false
      shelfVersion++
      set({ shelf: get().shelf.map(item => item.bookId === bookId ? { ...item, ...updated } : item), localRevision: get().localRevision + 1 })
      toast.success('书架设置已保存')
      return true
    } catch (error) {
      if (token === getApiToken()) toast.error(error instanceof Error ? error.message : '保存失败，请稍后重试')
      return false
    } finally {
      if (token === getApiToken()) set({ busy: { ...get().busy, [bookId]: false } })
    }
  },
  async changeShelf(bookId, action) {
    if (!useUserService.getState().currentUserId) return useUIStore.getState().setAuthOpen(true)
    if (get().busy[bookId] || get().status !== 'ready') return
    const path = 'me/shelf/' + encodeURIComponent(bookId)
    const pinning = action === 'pin' || action === 'unpin'
    await optimisticMutate({
      key: path,
      apply: () => {
        shelfVersion++
        const previous = get().shelf.find((item) => item.bookId === bookId)
        const rest = get().shelf.filter((item) => item.bookId !== bookId)
        const shelf = pinning ? get().shelf.map((item) => item.bookId === bookId ? { ...item, pinned: action === 'pin' } : item)
          : action === 'add' ? [{ bookId, addedAt: new Date().toISOString() }, ...rest] : rest
        set({ shelf, busy: { ...get().busy, [bookId]: true } })
        return () => set({ shelf: [...get().shelf.filter((item) => item.bookId !== bookId), ...(previous ? [previous] : [])], busy: { ...get().busy, [bookId]: false } })
      },
      request: () => apiRequest<{ inShelf?: boolean; item?: ShelfItem; followers?: number; pinned?: boolean }>(pinning ? `${path}?pinned=${action === 'pin'}` : path, pinning ? 'PATCH' : action === 'add' ? 'POST' : 'DELETE'),
      commit: (result) => {
        shelfVersion++
        if (pinning) set({ shelf: get().shelf.map((item) => item.bookId === bookId ? { ...item, pinned: result.pinned } : item) })
        else {
          const rest = get().shelf.filter((item) => item.bookId !== bookId)
          set({ shelf: result.inShelf ? [result.item ?? { bookId, addedAt: new Date().toISOString() }, ...rest] : rest })
          get().patchBook(bookId, { followers: result.followers })
          toast.success(result.inShelf ? '已加入书架' : '已从书架移除')
        }
        set({ busy: { ...get().busy, [bookId]: false }, localRevision: get().localRevision + 1 })
      },
    })
  },
  async clearHistory() {
    const token = getApiToken()
    try {
      await apiRequest('me/history', 'DELETE')
      if (token !== getApiToken()) return
      shelfVersion++
      set({ history: [], shelf: get().shelf.map(item => ({ ...item, unread: undefined, revised: undefined, revisedChapterId: null })), localRevision: get().localRevision + 1 })
    } catch { toast.error('未能清空阅读历史') }
  },
}))

export function readDraft(key: string): Draft | undefined {
  try {
    const draft = JSON.parse(localStorage.getItem('zhiyuan-draft:' + key) ?? 'null')
    if (typeof draft?.title === 'string' && typeof draft?.content === 'string') return draft
  } catch { toast.error('无法读取本机草稿') }
}

interface LibraryBootstrap {
  shelf: ShelfItem[]
  notifications: { unread: number; prefs: NotificationPrefs }
}

/** 登录初始化：只取当前书架与少量通知状态，书签/笔记/历史/进度按需加载。 */
export async function loadLibrary() {
  const token = getApiToken()
  if (!token) return
  const version = shelfVersion
  useBookService.setState({ status: 'loading' })
  try {
    const data = await apiRequest<LibraryBootstrap>('me/bootstrap')
    if (token !== getApiToken()) return
    useBookService.setState(state => ({ shelf: state.detailsStatus === 'ready' || version !== shelfVersion ? state.shelf : data.shelf, status: 'ready' }))
    useNotificationService.setState({
      unread: data.notifications.unread,
      prefs: { ...data.notifications.prefs, demoRealtime: false },
      failed: false,
    })
  } catch {
    if (token === getApiToken()) useBookService.setState({ status: 'error' })
  }
}

let detailsInflight: Promise<void> | null = null
let detailsToken = ''

/** 书架页按需加载摘要，笔记正文仅在打开笔记页签或阅读时加载。 */
export function loadLibraryDetails(force = false): Promise<void> {
  const token = getApiToken()
  if (!token) return Promise.resolve()
  if (!force && detailsInflight && detailsToken === token) return detailsInflight
  detailsToken = token
  const version = shelfVersion
  if (useBookService.getState().detailsStatus !== 'ready') useBookService.setState({ detailsStatus: 'loading' })
  const { noteCount: previousCount, noteRevision, bookmarkRevision, bookmarkCount: previousBookmarks } = useReaderService.getState()
  const promise = apiRequest<Library>('me/library?notes=count&bookmarks=count').then(async ({ shelf, history, progress, bookmarks, bookmarkCount, noteCount, notes, readingLog }) => {
    const pending = pendingNoteWrites(token)
    if (pending.length) await Promise.allSettled(pending)
    if (token !== getApiToken() || promise !== detailsInflight) return
    // 首次加载时还不知道总数，增删后也可能恰好回到旧值。只在请求跨过写入时重新核对。
    if (pending.length || bookmarkRevision !== useReaderService.getState().bookmarkRevision || noteRevision !== useReaderService.getState().noteRevision) return loadLibraryDetails(true)
    const merged: Record<string, ReadProgress> = Object.fromEntries(progress.map((item) => [item.bookId, {
      chapterId: item.chapterId ?? undefined,
      chapterIndex: item.chapterIndex,
      percent: item.percent,
      paraIndex: item.paraIndex ?? undefined,
      paraOffset: item.paraOffset ?? undefined,
      at: item.updatedAt,
    }]))
    for (const [bookId, local] of Object.entries(useReaderService.getState().progress)) {
      const server = merged[bookId]
      if (local?.at && server && local.chapterId === server.chapterId && local.at > server.at) merged[bookId] = local
    }
    // 旧版摘要仅含 notes。后台请求不能覆盖笔记页返回的最新计数。
    useReaderService.setState(state => ({
      readingLog, progress: merged,
      bookmarkCount: state.bookmarkCount === previousBookmarks ? bookmarkCount ?? bookmarks.length : state.bookmarkCount,
      noteCount: state.noteCount === previousCount ? noteCount ?? notes?.length ?? previousCount : state.noteCount,
    }))
    useBookService.setState(state => ({ shelf: version === shelfVersion && !Object.values(state.busy).some(Boolean) ? shelf : state.shelf, history, detailsStatus: 'ready' }))
  }).catch(() => {
    if (token === getApiToken() && promise === detailsInflight) useBookService.setState({ detailsStatus: 'error' })
  }).finally(() => {
    if (detailsToken === token && promise === detailsInflight) detailsInflight = null
  })
  detailsInflight = promise
  return promise
}

export function resetLibrary() {
  detailsToken = ''
  detailsInflight = null
  resetReaderContext()
  useBookService.setState(initial)
  useReaderService.setState({ progress: {}, bookmarkCount: 0, bookmarkRevision: 0, notes: [], noteCount: 0, noteRevision: 0, danmaku: [], ratings: {}, readingLog: {} })
}

const emptyBooks: Book[] = []
const emptyChapters: ChapterMeta[] = []

export function useBooks(): Book[] {
  const books = useContentSnapshot()?.books ?? emptyBooks
  const patches = useBookService((state) => state.bookPatches)
  return useMemo(() => books.map((book) => patches[book.id] ? { ...book, ...patches[book.id] } : book), [books, patches])
}

export function useBook(id: string | undefined): Book | undefined {
  const snapshot = useContentSnapshot()
  const book = snapshot?.bookById?.[id ?? ''] ?? snapshot?.books?.find((item) => item.id === id)
  const patch = useBookService((state) => state.bookPatches[id ?? ''])
  return useMemo(() => book && patch ? { ...book, ...patch } : book, [book, patch])
}

export function useChapters(bookId: string | undefined) {
  return useContentSnapshot()?.chaptersByBook?.[bookId ?? ''] ?? emptyChapters
}

export function useChapter(bookId: string | undefined, chapterId: string | undefined) {
  const chapter = useContentSnapshot()?.chapterById?.[chapterId ?? '']
  return chapter?.bookId === bookId ? chapter : undefined
}

export type RankType = 'hot' | 'rise' | 'new' | 'done'

export function rankBooks(books: Book[], type: RankType, category?: CategoryId | '全部'): Book[] {
  const list = category && category !== '全部' ? books.filter((book) => book.category === category) : [...books]
  switch (type) {
    case 'hot': return list.sort((first, second) => second.hot - first.hot)
    case 'rise': return list.sort((first, second) => second.trend - first.trend)
    case 'new': return list.sort((first, second) => +new Date(second.createdAt) - +new Date(first.createdAt))
    case 'done': return list.filter((book) => book.status === 'done').sort((first, second) => second.rating - first.rating)
  }
}

export function relatedBooks(book: Book, books: Book[], limit = 6): Book[] {
  const score = (item: Book) => (item.category === book.category ? 3 : 0) + (item.authorId === book.authorId ? 4 : 0)
    + item.tags.filter((tag) => book.tags.includes(tag)).length * 2 + item.hot / 100
  return books.filter((item) => item.id !== book.id).sort((first, second) => score(second) - score(first)).slice(0, limit)
}
