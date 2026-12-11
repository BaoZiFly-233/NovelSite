import { useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { SEED_BOOKS } from '@/data/books'
import { FLAGSHIP_CHAPTERS } from '@/data/chapters'
import { generateChapter } from '@/data/generator'
import { useContentSnapshot } from '@/lib/content-context'
import { countWords, todayKey, uid } from '@/lib/utils'
import type { Book, CategoryId, Chapter, HistoryItem, PromoKind, PromoRequest, ShelfItem } from '@/types'
import { levelOf, rewardDaily, useLevelService } from './level.service'
import { useUserService } from './user.service'

/**
 * 书籍服务
 * ─ 书库 = 内置演示书（SEED_BOOKS）+ 用户在创作中心创建的书
 * ─ 章节 = 手写章节（FLAGSHIP_CHAPTERS）+ 演示生成器 + 用户发布的章节
 * ─ 书架 / 历史 / 推荐票 / 赞赏 / 草稿 / 推广位申请 都在这里
 */

export interface ChapterMeta {
  id: string
  index: number
  title: string
  wordCount: number
  publishedAt: string
  isDemo?: boolean
}

export interface Draft {
  title: string
  content: string
  updatedAt: string
}

export interface CreateBookInput {
  title: string
  category: CategoryId
  tags: string[]
  synopsis: string
  /** 封面色相 0-360 */
  hue: number
  tagline?: string
  coverUrl?: string
}

export interface PublishChapterInput {
  bookId: string
  title: string
  content: string
}

export interface SubmitPromoInput {
  kind: PromoKind
  title: string
  slot: string
  dateRange: string
  reason: string
  contact: string
}

const metaCache = new Map<string, ChapterMeta[]>()

function seedChapterMetas(book: Book): ChapterMeta[] {
  const cached = metaCache.get(book.id)
  if (cached) return cached
  const list: ChapterMeta[] = []
  for (let i = 0; i < book.chapters; i++) {
    const id = `${book.id}-c${i + 1}`
    const f = FLAGSHIP_CHAPTERS.find((c) => c.id === id)
    if (f) {
      list.push({ id, index: i, title: f.title, wordCount: f.wordCount, publishedAt: f.publishedAt })
    } else {
      const g = generateChapter(book, i)
      list.push({ id, index: i, title: g.title, wordCount: g.wordCount, publishedAt: g.publishedAt, isDemo: true })
    }
  }
  metaCache.set(book.id, list)
  return list
}

function mergeBook(base: Book, created: Chapter[]): Book {
  const extra = created.filter((c) => c.bookId === base.id)
  if (!extra.length) return base
  const words = extra.reduce((n, c) => n + c.wordCount, 0)
  return {
    ...base,
    chapters: base.chapters + extra.length,
    wordCount: +(base.wordCount + words / 10000).toFixed(2),
    updatedAt: extra[extra.length - 1]?.publishedAt ?? base.updatedAt,
  }
}

function findBase(id: string, createdBooks: Book[]): Book | undefined {
  return createdBooks.find((b) => b.id === id) ?? SEED_BOOKS.find((b) => b.id === id)
}

interface BookState {
  createdBooks: Book[]
  createdChapters: Chapter[]
  shelf: ShelfItem[]
  history: HistoryItem[]
  /** 今日已投推荐票：bookId -> 票数 */
  votes: Record<string, number>
  votesDay: string
  voteDelta: Record<string, number>
  likeDelta: Record<string, number>
  followerDelta: Record<string, number>
  likedBooks: string[]
  /** 催更：bookId -> 今日次数 */
  urges: Record<string, number>
  urgesDay: string
  drafts: Record<string, Draft>
  promoRequests: PromoRequest[]

  toggleShelf: (bookId: string) => boolean
  togglePin: (bookId: string) => void
  recordHistory: (bookId: string, chapterIndex: number, chapterTitle: string) => void
  clearHistory: () => void
  vote: (bookId: string) => { ok: boolean; remain: number }
  toggleLike: (bookId: string) => boolean
  urge: (bookId: string) => boolean
  createBook: (input: CreateBookInput) => Book
  publishChapter: (input: PublishChapterInput) => Chapter
  saveDraft: (bookId: string, draft: Draft) => void
  clearDraft: (bookId: string) => void
  submitPromo: (input: SubmitPromoInput) => PromoRequest
  reset: () => void
}

export const useBookService = create<BookState>()(
  persist(
    (set, get) => ({
      createdBooks: [],
      createdChapters: [],
      shelf: [
        { bookId: 'b1', addedAt: new Date(Date.now() - 30 * 86400_000).toISOString(), pinned: true },
        { bookId: 'b2', addedAt: new Date(Date.now() - 18 * 86400_000).toISOString() },
        { bookId: 'b3', addedAt: new Date(Date.now() - 9 * 86400_000).toISOString() },
        { bookId: 'b21', addedAt: new Date(Date.now() - 5 * 86400_000).toISOString() },
        { bookId: 'b24', addedAt: new Date(Date.now() - 2 * 86400_000).toISOString() },
      ],
      history: [
        { bookId: 'b1', chapterIndex: 0, chapterTitle: '第一章 山中一日', at: new Date(Date.now() - 2 * 3600_000).toISOString() },
        { bookId: 'b2', chapterIndex: 2, chapterTitle: '第三章 灯塔', at: new Date(Date.now() - 7 * 3600_000).toISOString() },
        { bookId: 'b3', chapterIndex: 0, chapterTitle: '第一章 邮差与雾', at: new Date(Date.now() - 26 * 3600_000).toISOString() },
      ],
      votes: {},
      votesDay: todayKey(),
      voteDelta: {},
      likeDelta: {},
      followerDelta: {},
      likedBooks: ['b1'],
      urges: {},
      urgesDay: todayKey(),
      drafts: {},
      promoRequests: [],

      toggleShelf: (bookId) => {
        const s = get()
        const exists = s.shelf.some((i) => i.bookId === bookId)
        const delta = { ...s.followerDelta }
        if (exists) {
          delta[bookId] = (delta[bookId] ?? 0) - 1
          set({ shelf: s.shelf.filter((i) => i.bookId !== bookId), followerDelta: delta })
          toast('已从书架移除')
          return false
        }
        delta[bookId] = (delta[bookId] ?? 0) + 1
        set({
          shelf: [{ bookId, addedAt: new Date().toISOString() }, ...s.shelf],
          followerDelta: delta,
        })
        toast.success('已加入书架')
        useLevelService.getState().completeGrowth('shelf')
        return true
      },

      togglePin: (bookId) =>
        set((s) => ({
          shelf: s.shelf.map((i) => (i.bookId === bookId ? { ...i, pinned: !i.pinned } : i)),
        })),

      recordHistory: (bookId, chapterIndex, chapterTitle) =>
        set((s) => ({
          history: [
            { bookId, chapterIndex, chapterTitle, at: new Date().toISOString() },
            ...s.history.filter((h) => h.bookId !== bookId),
          ].slice(0, 60),
        })),

      clearHistory: () => set({ history: [] }),

      vote: (bookId) => {
        const s = get()
        const today = todayKey()
        const votes = s.votesDay === today ? s.votes : {}
        const used = votes[bookId] ?? 0
        const level = levelOf(useLevelService.getState().exp).level
        const quota = 2 + (level >= 1 ? 1 : 0) + (level >= 3 ? 1 : 0)
        if (used >= quota) {
          toast.error('今日推荐票已用完', { description: '明天再来，或者升到更高等级获得更多票数' })
          return { ok: false, remain: 0 }
        }
        set({
          votes: { ...votes, [bookId]: used + 1 },
          votesDay: today,
          voteDelta: { ...s.voteDelta, [bookId]: (s.voteDelta[bookId] ?? 0) + 1 },
        })
        const got = rewardDaily('vote', '投推荐票')
        toast.success(`推荐票 +1${got ? `，经验 +${got}` : ''}`)
        return { ok: true, remain: quota - used - 1 }
      },

      toggleLike: (bookId) => {
        const s = get()
        const liked = s.likedBooks.includes(bookId)
        const delta = { ...s.likeDelta }
        if (liked) {
          delta[bookId] = (delta[bookId] ?? 0) - 1
          set({ likedBooks: s.likedBooks.filter((b) => b !== bookId), likeDelta: delta })
          return false
        }
        delta[bookId] = (delta[bookId] ?? 0) + 1
        set({ likedBooks: [...s.likedBooks, bookId], likeDelta: delta })
        rewardDaily('like', '赞赏作品')
        return true
      },

      urge: (bookId) => {
        const s = get()
        const today = todayKey()
        const urges = s.urgesDay === today ? s.urges : {}
        const used = urges[bookId] ?? 0
        if (used >= 3) {
          toast('今天已经催过三次了', { description: '让作者安静写一会儿' })
          return false
        }
        set({ urges: { ...urges, [bookId]: used + 1 }, urgesDay: today })
        toast.success('催更成功', { description: '作者会收到提醒（演示）' })
        return true
      },

      createBook: (input) => {
        const userId = useUserService.getState().currentUserId ?? 'u_me'
        const user = useUserService.getState().users[userId]
        const now = new Date().toISOString()
        const book: Book = {
          id: uid('ub'),
          title: input.title.trim(),
          author: user?.name ?? '匿名作者',
          authorId: userId,
          category: input.category,
          tags: input.tags.length ? input.tags : [input.category],
          status: 'serial',
          wordCount: 0,
          chapters: 0,
          views: 0,
          rating: 0,
          ratingCount: 0,
          votes: 0,
          likes: 0,
          followers: 0,
          synopsis: input.synopsis.trim(),
          hue: input.hue,
          updatedAt: now,
          createdAt: now,
          featured: 'new',
          hot: 60,
          trend: 99,
          tagline: input.tagline?.trim() || undefined,
          coverUrl: input.coverUrl?.trim() || undefined,
        }
        set((s) => ({ createdBooks: [book, ...s.createdBooks] }))
        useLevelService.getState().completeGrowth('author')
        toast.success('作品创建成功', { description: '现在可以发布第一章了' })
        return book
      },

      publishChapter: ({ bookId, title, content }) => {
        const s = get()
        const base = findBase(bookId, s.createdBooks)
        if (!base) throw new Error('book not found')
        const paragraphs = content
          .split(/\n\s*\n|\n/)
          .map((p) => p.trim())
          .filter(Boolean)
        const chapter: Chapter = {
          id: `${bookId}-u${Date.now().toString(36)}`,
          bookId,
          index: base.chapters + s.createdChapters.filter((c) => c.bookId === bookId).length,
          title: title.trim() || `第${s.createdChapters.length + 1}章`,
          paragraphs,
          wordCount: countWords(content),
          publishedAt: new Date().toISOString(),
        }
        set((state) => {
          const drafts = { ...state.drafts }
          delete drafts[bookId]
          return { createdChapters: [...state.createdChapters, chapter], drafts }
        })
        useLevelService.getState().completeGrowth('publish')
        toast.success('章节已发布', { description: `${chapter.title} · ${chapter.wordCount} 字` })
        return chapter
      },

      saveDraft: (bookId, draft) => set((s) => ({ drafts: { ...s.drafts, [bookId]: draft } })),
      clearDraft: (bookId) =>
        set((s) => {
          const drafts = { ...s.drafts }
          delete drafts[bookId]
          return { drafts }
        }),

      submitPromo: (input) => {
        const req: PromoRequest = {
          id: uid('pr'),
          ...input,
          createdAt: new Date().toISOString(),
          status: 'pending',
        }
        set((s) => ({ promoRequests: [req, ...s.promoRequests] }))
        toast.success('推广位申请已提交', { description: '编辑志愿者会在 3 天内回复' })
        return req
      },

      reset: () =>
        set({
          createdBooks: [],
          createdChapters: [],
          votes: {},
          voteDelta: {},
          likeDelta: {},
          followerDelta: {},
          likedBooks: [],
          drafts: {},
          promoRequests: [],
        }),
    }),
    { name: 'zhiyuan-books', storage: persistStorage, skipHydration: true },
  ),
)

/* ───────────────────────── 查询 Hooks ───────────────────────── */

export function useBooks(): Book[] {
  const snap = useContentSnapshot()
  const createdBooks = useBookService((s) => s.createdBooks)
  const createdChapters = useBookService((s) => s.createdChapters)
  return useMemo(() => {
    if (snap?.books?.length) return snap.books
    return [...createdBooks.map((b) => mergeBook(b, createdChapters)), ...SEED_BOOKS.map((b) => mergeBook(b, createdChapters))]
  }, [snap?.books, createdBooks, createdChapters])
}

export function useBook(id: string | undefined): Book | undefined {
  const snap = useContentSnapshot()
  const createdBooks = useBookService((s) => s.createdBooks)
  const createdChapters = useBookService((s) => s.createdChapters)
  const voteDelta = useBookService((s) => s.voteDelta)
  const likeDelta = useBookService((s) => s.likeDelta)
  const followerDelta = useBookService((s) => s.followerDelta)
  return useMemo(() => {
    if (!id) return undefined
    if (snap?.bookById?.[id]) return snap.bookById[id]
    const base = findBase(id, createdBooks)
    if (!base) return undefined
    const merged = mergeBook(base, createdChapters)
    return {
      ...merged,
      votes: merged.votes + (voteDelta[id ?? ''] ?? 0),
      likes: merged.likes + (likeDelta[id ?? ''] ?? 0),
      followers: merged.followers + (followerDelta[id ?? ''] ?? 0),
    }
  }, [id, snap?.bookById, createdBooks, createdChapters, voteDelta, likeDelta, followerDelta])
}

/** 章节列表（目录） */
export function useChapters(bookId: string | undefined): ChapterMeta[] {
  const snap = useContentSnapshot()
  const createdChapters = useBookService((s) => s.createdChapters)
  const createdBooks = useBookService((s) => s.createdBooks)
  return useMemo(() => {
    if (!bookId) return []
    if (snap?.chaptersByBook?.[bookId]?.length) return snap.chaptersByBook[bookId]
    const base = findBase(bookId, createdBooks)
    if (!base) return []
    const seed = seedChapterMetas(base)
    const extra: ChapterMeta[] = createdChapters
      .filter((c) => c.bookId === bookId)
      .map((c, k) => ({
        id: c.id,
        index: seed.length + k,
        title: c.title,
        wordCount: c.wordCount,
        publishedAt: c.publishedAt,
      }))
    return [...seed, ...extra]
  }, [bookId, snap?.chaptersByBook, createdChapters, createdBooks])
}

/** 章节正文 */
export function useChapter(bookId: string | undefined, chapterId: string | undefined): Chapter | undefined {
  const snap = useContentSnapshot()
  const createdChapters = useBookService((s) => s.createdChapters)
  const createdBooks = useBookService((s) => s.createdBooks)
  return useMemo(() => {
    if (!bookId || !chapterId) return undefined
    if (snap?.chapterById?.[chapterId]) return snap.chapterById[chapterId]
    const own = createdChapters.find((c) => c.id === chapterId)
    if (own) return own
    const base = findBase(bookId, createdBooks)
    if (!base) return undefined
    const f = FLAGSHIP_CHAPTERS.find((c) => c.id === chapterId)
    if (f) return f
    const m = /-c(\d+)$/.exec(chapterId)
    if (!m) return undefined
    const index = Number(m[1]) - 1
    if (index < 0 || index >= base.chapters) return undefined
    return generateChapter(base, index)
  }, [bookId, chapterId, snap?.chapterById, createdChapters, createdBooks])
}

/** 今日推荐票额度 */
export function useVoteQuota(): { quota: number; used: number; remain: number } {
  const votes = useBookService((s) => s.votes)
  const votesDay = useBookService((s) => s.votesDay)
  const exp = useLevelService((s) => s.exp)
  const level = levelOf(exp).level
  const quota = 2 + (level >= 1 ? 1 : 0) + (level >= 3 ? 1 : 0)
  const used = votesDay === todayKey() ? Object.values(votes).reduce((a, b) => a + b, 0) : 0
  return { quota, used, remain: Math.max(0, quota - used) }
}

/* ───────────────────────── 纯函数查询 ───────────────────────── */

export function searchBooks(books: Book[], q: string): Book[] {
  const key = q.trim().toLowerCase()
  if (!key) return []
  return books.filter(
    (b) =>
      b.title.toLowerCase().includes(key) ||
      b.author.toLowerCase().includes(key) ||
      b.category.includes(key) ||
      b.tags.some((t) => t.toLowerCase().includes(key)) ||
      b.synopsis.toLowerCase().includes(key),
  )
}

export type RankType = 'hot' | 'rise' | 'new' | 'done' | 'votes'

export function rankBooks(books: Book[], type: RankType, category?: CategoryId | '全部'): Book[] {
  let list = category && category !== '全部' ? books.filter((b) => b.category === category) : [...books]
  switch (type) {
    case 'hot':
      list.sort((a, b) => b.hot - a.hot)
      break
    case 'rise':
      list.sort((a, b) => b.trend - a.trend)
      break
    case 'new':
      list.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      break
    case 'done':
      list = list.filter((b) => b.status === 'done')
      list.sort((a, b) => b.rating - a.rating)
      break
    case 'votes':
      list.sort((a, b) => b.votes - a.votes)
      break
  }
  return list
}

/** 同类推荐 */
export function relatedBooks(book: Book, books: Book[], n = 6): Book[] {
  return books
    .filter((b) => b.id !== book.id)
    .map((b) => {
      let score = 0
      if (b.category === book.category) score += 3
      for (const t of b.tags) if (book.tags.includes(t)) score += 2
      if (b.authorId === book.authorId) score += 4
      return { b, score: score + b.hot / 100 }
    })
    .sort((x, y) => y.score - x.score)
    .slice(0, n)
    .map((x) => x.b)
}
