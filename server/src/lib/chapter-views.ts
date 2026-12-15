import { runDeferred, transaction } from '../db/client.ts'
import { cache, PUBLIC_AGGREGATE_TTL_MS } from './cache.ts'

const pending = new Map<string, { bookId: string; count: number }>()
let timer: NodeJS.Timeout | undefined
let invalidationTimer: NodeJS.Timeout | undefined
let viewsDirty = false

export function pendingChapterViews(): number {
  return [...pending.values()].reduce((total, entry) => total + entry.count, 0)
}

export function chapterViewsDirty(): boolean {
  return viewsDirty
}

export function recordChapterView(chapterId: string, bookId: string): void {
  if (pending.size >= 10_000 && !pending.has(chapterId)) flushChapterViews()
  const entry = pending.get(chapterId) ?? { bookId, count: 0 }
  entry.count += 1
  pending.set(chapterId, entry)
}

export function flushChapterViews(): void {
  if (!pending.size) return
  const books = new Map<string, number>()
  transaction(() => {
    for (const [chapterId, entry] of pending) {
      runDeferred('UPDATE chapters SET views = views + ? WHERE id = ?', entry.count, chapterId)
      books.set(entry.bookId, (books.get(entry.bookId) ?? 0) + entry.count)
    }
    for (const [bookId, views] of books) runDeferred('UPDATE books SET views = views + ? WHERE id = ?', views, bookId)
  })
  pending.clear()
  // 浏览量只延迟一致：合并到每个周期统一失效一次，避免每 15 秒清空聚合缓存。
  viewsDirty = true
}

/** 合并失效公共聚合缓存；与 home/rankings 的 TTL 周期保持一致。 */
export function flushViewInvalidation(): boolean {
  if (!viewsDirty) return false
  viewsDirty = false
  cache.invalidate('home:', 'chapter-views')
  cache.invalidate('rankings:', 'chapter-views')
  cache.invalidate('book:', 'chapter-views')
  return true
}

export function startChapterViewFlush(onError: (error: unknown) => void): void {
  if (timer) return
  timer = setInterval(() => {
    try { flushChapterViews() } catch (error) { onError(error) }
  }, 15_000)
  timer.unref()
  invalidationTimer = setInterval(() => {
    try { flushViewInvalidation() } catch (error) { onError(error) }
  }, PUBLIC_AGGREGATE_TTL_MS)
  invalidationTimer.unref()
}

export function stopChapterViewFlush(): void {
  clearInterval(timer)
  timer = undefined
  clearInterval(invalidationTimer)
  invalidationTimer = undefined
}
