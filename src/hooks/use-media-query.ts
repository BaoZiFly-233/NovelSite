import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

/** 媒体查询 Hook（SSR 安全） */
export function useMediaQuery(query: string): boolean {
  const media = useMemo(() => {
    const list = typeof window === 'undefined' ? null : window.matchMedia(query)
    return {
      subscribe(notify: () => void) {
        list?.addEventListener('change', notify)
        return () => list?.removeEventListener('change', notify)
      },
      matches: () => list?.matches ?? false,
    }
  }, [query])
  return useSyncExternalStore(media.subscribe, media.matches, () => false)
}

/** 防抖值 */
export function useDebounced<T>(value: T, delay = 200): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), delay)
    return () => window.clearTimeout(t)
  }, [value, delay])
  return v
}
