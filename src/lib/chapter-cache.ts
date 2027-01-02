import { publicEnvelope, publicRequest } from './api'
import { chapterPageSize, type DirectoryPage } from './reader-turn'
import { observeRequest } from './inflight'
import type { ChapterResponse } from '../../shared/contracts/reader'
import type { Book, CategoryId } from '@/types'
import type { ContentSnapshot } from './content-context'

const chapters = new Map<string, { value: ChapterResponse; expiresAt: number }>()
const pending = new Map<string, Promise<ChapterResponse>>()

export function chapterSnapshot(payload: ChapterResponse): ContentSnapshot {
  const { chapter, book, navigation, rating } = payload
  return {
    bookById: { [book.id]: { ...book, category: book.category as CategoryId, chapters: navigation.total } as Book },
    chapterById: { [chapter.id]: chapter }, navigation,
    rating: { ...rating, mine: ['good', 'normal', 'bad'].includes(rating.mine ?? '') ? rating.mine as 'good' | 'normal' | 'bad' : null },
    chapterCommentCount: payload.stats.chapterComments,
    paraStats: Object.fromEntries(payload.stats.paragraphComments.map(({ index, count }) => [index, { count, top: null }])),
  }
}

export function cachedChapter(id: string): ChapterResponse | undefined {
  const item = chapters.get(id)
  if (!item || item.expiresAt < Date.now()) { chapters.delete(id); return }
  chapters.delete(id)
  chapters.set(id, item)
  return item.value
}

export async function chapterForNavigation(bookId: string, id: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const request = pending.get(id)
  const chapter = cachedChapter(id) ?? (request ? await observeRequest(request, signal).catch(() => undefined) : undefined)
  signal.throwIfAborted()
  return chapter?.book.id === bookId && chapter.chapter.bookId === bookId ? chapter : undefined
}

export function fetchDirectory(bookId: string, page: number | string, signal: AbortSignal, reverse = false, query = '') {
  const params = new URLSearchParams({ pageSize: String(chapterPageSize), order: reverse ? 'desc' : 'asc', q: query })
  params.set(typeof page === 'number' ? 'page' : 'anchor', String(page))
  return publicEnvelope<DirectoryPage>(`books/${encodeURIComponent(bookId)}/chapters?${params}`, signal)
}

export async function fetchChapter(id: string): Promise<ChapterResponse> {
  const existing = cachedChapter(id)
  if (existing) return existing
  const inflight = pending.get(id)
  if (inflight) return inflight
  const request = publicRequest<ChapterResponse>(`chapters/${encodeURIComponent(id)}?track=false`).then((value) => {
    if (value.chapter.id !== id || value.chapter.bookId !== value.book.id) throw new Error('章节数据不完整')
    chapters.set(id, { value, expiresAt: Date.now() + 120_000 })
    if (chapters.size > 12) chapters.delete(chapters.keys().next().value!)
    return value
  }).finally(() => pending.delete(id))
  pending.set(id, request)
  return request
}
