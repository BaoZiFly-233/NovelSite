import type { ChapterContent, ChapterResponse, ChapterSummary } from '../../shared/contracts/reader'

export interface ReadingLocation {
  chapter: ChapterContent
  navigation: ChapterResponse['navigation']
  page: number
}

export interface TurnIntent {
  offset: number
  pages: boolean
  target?: string
  index?: number
  discuss?: boolean
  end?: boolean
}

export interface DirectoryPage {
  data: ChapterSummary[]
  meta: { page: number; total: number; totalPages: number; hasMore: boolean }
}

type Directory = (bookId: string, anchor: string | number, signal: AbortSignal) => Promise<DirectoryPage>

export const chapterPageSize = 100

async function offsetChapter(bookId: string, id: string, offset: number, directory: Directory, signal: AbortSignal) {
  const first = await directory(bookId, id, signal)
  signal.throwIfAborted()
  const start = first.data.findIndex(item => item.id === id)
  if (start < 0) return
  const from = (first.meta.page - 1) * chapterPageSize + start
  const target = Math.max(0, Math.min(from + offset, first.meta.total - 1))
  const page = Math.floor(target / chapterPageSize) + 1
  const result = page === first.meta.page ? first : await directory(bookId, page, signal)
  signal.throwIfAborted()
  if (result.meta.total === first.meta.total) return result.data[target % chapterPageSize]?.id
}

export async function resolveTurn(
  start: ReadingLocation, intent: TurnIntent, fetch: (id: string) => Promise<ChapterResponse>, signal: AbortSignal, directory?: Directory,
) {
  signal.throwIfAborted()
  const load = async (id: string, end: boolean): Promise<ReadingLocation> => {
    signal.throwIfAborted()
    const { chapter, navigation, book } = await fetch(id)
    signal.throwIfAborted()
    if (chapter.id !== id || chapter.bookId !== start.chapter.bookId || book.id !== start.chapter.bookId) throw new Error('章节与作品不匹配')
    return { chapter, navigation, page: end ? Math.max(0, (chapter.illustrations?.length ?? 1) - 1) : 0 }
  }
  if (directory && !intent.pages && Math.abs(intent.offset) > 1) {
    const target = await offsetChapter(start.chapter.bookId, intent.target ?? start.chapter.id, intent.offset, directory, signal)
    if (target) return target === start.chapter.id ? start : load(target, false)
  }
  let location = intent.target ? await load(intent.target, !!intent.end) : start
  const direction = Math.sign(intent.offset)
  let remaining = Math.abs(intent.offset)
  let page = intent.index === undefined ? location.page : Math.min(Math.max(0, intent.index), Math.max(0, (location.chapter.illustrations?.length ?? 1) - 1))
  const seen = new Set([location.chapter.id])
  while (remaining) {
    if (intent.pages) {
      const last = Math.max(0, (location.chapter.illustrations?.length ?? 1) - 1)
      const advance = Math.min(remaining, direction > 0 ? last - page : page)
      page += direction * advance
      remaining -= advance
      if (!remaining) break
    }
    const entry = direction > 0 ? location.navigation.next : location.navigation.prev
    if (!entry || seen.has(entry.id)) break
    seen.add(entry.id)
    location = await load(entry.id, intent.pages && direction < 0)
    remaining--
    page = location.page
  }
  return { ...location, page }
}
