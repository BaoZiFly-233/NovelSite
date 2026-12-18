import { useEffect } from 'react'
import { useBookService } from '@/services/book.service'

interface ModuleManifestEntry {
  module?: string
  imports?: string[]
  css?: string[]
}
interface RouterManifest {
  routes?: Record<string, ModuleManifestEntry>
}

/** 读取构建清单，精确列出阅读路由与公共外壳的 JS/CSS 依赖，不预热全部历史字体资源。 */
function readerRouteAssets(): string[] {
  const manifest = (window as typeof window & { __reactRouterManifest?: RouterManifest }).__reactRouterManifest
  const routes = manifest?.routes
  if (!routes) return []
  const urls = new Set<string>()
  for (const id of ['root', 'routes/shell', 'routes/read']) {
    const entry = routes[id]
    if (!entry) continue
    if (entry.module) urls.add(entry.module)
    for (const url of entry.imports ?? []) urls.add(url)
    for (const url of entry.css ?? []) urls.add(url.split('#', 1)[0]!)
  }
  return [...urls].filter(url => /\/assets\/.*\.(?:js|css)(?:$|\?)/.test(url))
}

export function useReaderOffline() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
    let cancelled = false
    let unsubscribe: () => void = () => {}
    let cancelIdle: (() => void) | undefined
    const publish = () => {
      if (cancelled) return
      const controller = navigator.serviceWorker.controller
      if (!controller) return
      const bookIds = useBookService.getState().shelf.map((item) => item.bookId)
      controller.postMessage({
        type: 'library',
        bookIds,
        assets: bookIds.length ? readerRouteAssets() : [],
      })
    }
    const register = () => {
      if (cancelled) return
      navigator.serviceWorker.register('/reader-sw.js', { scope: '/' }).then(() => {
        if (cancelled) return
        publish()
      }).catch(() => {})
      navigator.serviceWorker.addEventListener('controllerchange', publish)
      unsubscribe = useBookService.subscribe((state, previous) => {
        if (state.shelf !== previous.shelf) publish()
      })
    }
    const whenIdle = () => {
      if (cancelled) return
      const idleWindow = window as Window & {
        requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number
        cancelIdleCallback?: (id: number) => void
      }
      if (typeof idleWindow.requestIdleCallback === 'function' && typeof idleWindow.cancelIdleCallback === 'function') {
        const id = idleWindow.requestIdleCallback(register, { timeout: 3000 })
        cancelIdle = () => idleWindow.cancelIdleCallback?.(id)
      } else {
        const timer = globalThis.setTimeout(register, 1200)
        cancelIdle = () => globalThis.clearTimeout(timer)
      }
    }
    if (document.readyState === 'complete') whenIdle()
    else window.addEventListener('load', whenIdle, { once: true })
    return () => {
      cancelled = true
      window.removeEventListener('load', whenIdle)
      cancelIdle?.()
      unsubscribe()
      navigator.serviceWorker.removeEventListener('controllerchange', publish)
    }
  }, [])
}
