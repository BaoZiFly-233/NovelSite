import { run, transaction } from '../db/client.ts'
import { cache } from './cache.ts'

const pending = new Map<string, { bookId: string; count: number }>()
let timer: NodeJS.Timeout | undefined

export function pendingChapterViews(): number {
  return [...pending.values()].reduce((total, entry) => total + entry.count, 0)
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
      run('UPDATE chapters SET views = views + ? WHERE id = ?', entry.count, chapterId)
      books.set(entry.bookId, (books.get(entry.bookId) ?? 0) + entry.count)
    }
    for (const [bookId, views] of books) run('UPDATE books SET views = views + ? WHERE id = ?', views, bookId)
  })
  pending.clear()
  cache.invalidate('home:')
  cache.invalidate('rankings:')
  for (const bookId of books.keys()) cache.invalidate(`book:${bookId}:`)
}

export function startChapterViewFlush(onError: (error: unknown) => void): void {
  if (timer) return
  timer = setInterval(() => {
    try { flushChapterViews() } catch (error) { onError(error) }
  }, 15_000)
  timer.unref()
}

export function stopChapterViewFlush(): void {
  clearInterval(timer)
  timer = undefined
}
