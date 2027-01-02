import { useEffect, useState } from 'react'

import { fetchDirectory } from '@/lib/chapter-cache'
import type { DirectoryPage as ChapterPage } from '@/lib/reader-turn'

export function useChapterPage(bookId: string, page: number | string, reverse: boolean, query = '', enabled = true, initial?: ChapterPage) {
  const key = JSON.stringify([bookId, page, reverse, query])
  const [result, setResult] = useState<{ key: string; bookId: string; value?: ChapterPage; error?: string }>()
  const preset = !reverse && !query && (page === 1 || initial?.data.some(chapter => chapter.id === page)) ? initial : undefined
  if (result && (preset || result.bookId !== bookId)) setResult(undefined)
  useEffect(() => {
    if (!enabled || preset) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void fetchDirectory(bookId, page, controller.signal, reverse, query)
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
