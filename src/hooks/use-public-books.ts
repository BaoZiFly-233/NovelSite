import { useEffect, useState } from 'react'

import { publicRequest } from '@/lib/api'
import type { Book } from '@/types'

type PublicList = { path: string; books: Book[]; error?: string }
const recent = new Map<string, PublicList>()

export function usePublicBooks(path: string | null, initial: Book[]) {
  const [result, setResult] = useState<PublicList | undefined>(() => path ? recent.get(path) : undefined)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void publicRequest<Book[]>(path, 'GET', controller.signal).then((books) => {
        if (controller.signal.aborted) return
        const list = { path, books }
        recent.set(path, list)
        if (recent.size > 12) recent.delete(recent.keys().next().value!)
        setResult(list)
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ path, books: [], error: '加载失败，请重新选择或刷新重试' })
      })
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [path])
  return { books: path ? (result?.path === path ? result.books : []) : initial, error: path && result?.path === path ? result.error : undefined, loading: !!path && result?.path !== path }
}
