import { useEffect } from 'react'
import { useBookService } from '@/services/book.service'

export function useReaderOffline() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
    let cancelled = false
    const publish = () => {
      if (!cancelled) navigator.serviceWorker.controller?.postMessage({
        type: 'library', bookIds: useBookService.getState().shelf.map((item) => item.bookId),
        assets: performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => /\/assets\/.*\.(js|css|woff2?)$/.test(name)).slice(-160),
      })
    }
    void navigator.serviceWorker.register('/reader-sw.js', { scope: '/' }).then(publish).catch(() => {})
    navigator.serviceWorker.addEventListener('controllerchange', publish)
    const unsubscribe = useBookService.subscribe((state, previous) => { if (state.shelf !== previous.shelf) publish() })
    return () => { cancelled = true; unsubscribe(); navigator.serviceWorker.removeEventListener('controllerchange', publish) }
  }, [])
}
