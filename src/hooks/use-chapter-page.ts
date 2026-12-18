import { useEffect, useState } from 'react'

import { publicEnvelope } from '@/lib/api'
import type { ChapterMeta } from '@/services/book.service'

interface ChapterPage {
  data: ChapterMeta[]
  meta: { page: number; total: number; totalPages: number; hasMore: boolean }
}

export function useChapterPage(bookId: string, page: number | string, reverse: boolean, query = '', enabled = true, initial?: ChapterPage) {
  const key = JSON.stringify([bookId, page, reverse, query])
  const [result, setResult] = useState<{ key: string; bookId: string; value?: ChapterPage; error?: string }>()
  const preset = !reverse && !query && (page === 1 || initial?.data.some(chapter => chapter.id === page)) ? initial : undefined
  if (result && (preset || result.bookId !== bookId)) setResult(undefined)
  useEffect(() => {
    if (!enabled || preset) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ pageSize: '100', order: reverse ? 'desc' : 'asc', q: query })
      params.set(typeof page === 'number' ? 'page' : 'anchor', String(page))
      void publicEnvelope<ChapterPage>(`books/${encodeURIComponent(bookId)}/chapters?${params}`, controller.signal)
        .then(value => {
          if (!controller.signal.aborted) setResult({ key, bookId, value })
        }).catch((error) => {
          if (!controller.signal.aborted) setResult({ key, bookId, error: error instanceof Error ? error.message : '目录加载失败' })
        })
    }, query ? 200 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [bookId, page, reverse, query, enabled, preset, key])
  const loading = enabled && !preset && result?.key !== key
  const previous = result?.bookId === bookId ? result.value : undefined
  return {
    value: preset ?? (result?.key === key ? result.value : previous ?? initial),
    loading,
    error: result?.key === key ? result.error : undefined,
  }
}
