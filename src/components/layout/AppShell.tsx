import { Suspense, useEffect, useLayoutEffect } from 'react'
import { OverlayScrollbars } from 'overlayscrollbars'
import { useReaderPaper } from '@/hooks/use-reader-paper'
import { Outlet, useLocation, useNavigation } from 'react-router'

import { Skeleton } from '@/components/ui/skeleton'
import { RouteSkeleton } from '@/components/common/RouteSkeleton'
import { usePageMotion } from '@/lib/route-motion'
import { useNotificationStream } from '@/hooks/use-notification-stream'
import { applyTheme, useUIStore } from '@/services/ui.service'
import './breeze.css'
import { AuthDialog } from './AuthDialog'
import { Footer } from './Footer'
import { Navbar } from './Navbar'
import { SearchCommand } from './SearchCommand'

export function PageFallback() {
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="mt-3 h-4 w-72" />
      <div className="mt-8 grid grid-cols-3 gap-4 sm:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="aspect-[2/3] w-full" />
        ))}
      </div>
    </div>
  )
}

export function AppShell() {
  const location = useLocation()
  const navigation = useNavigation()
  const pending = navigation.state === 'loading' ? <div className="route-pending" role="progressbar" aria-label="页面加载中" /> : null
  const pageRef = usePageMotion(location.pathname)
  const theme = useUIStore((s) => s.theme)
  const colorTheme = useUIStore(state => state.colorTheme)
  const paper = useReaderPaper()
  const hydrated = useUIStore((s) => s.hydrated)
  const isReader = location.pathname.startsWith('/read/')
  const backdrop = useUIStore(state => state.backdrop)
  const home = location.pathname === '/'

  useNotificationStream()

  useEffect(() => {
    const enabled = window.matchMedia('(any-pointer: fine) and (forced-colors: none)')
    let scrollbar: OverlayScrollbars | undefined
    const sync = () => {
      scrollbar?.destroy()
      scrollbar = enabled.matches ? OverlayScrollbars({ target: document.body, cancel: { body: null } }, {
        scrollbars: { theme: 'os-haifeng', clickScroll: 'instant', dragScroll: true },
      }) : undefined
    }
    sync()
    enabled.addEventListener('change', sync)
    return () => {
      enabled.removeEventListener('change', sync)
      scrollbar?.destroy()
    }
  }, [])

  // 主题同步（含「跟随系统」）
  useLayoutEffect(() => {
    // 等 localStorage 持久化完成再应用，首屏主题由 THEME_SCRIPT 提前设置
    if (!hydrated) return
    applyTheme(theme, colorTheme)
    document.documentElement.dataset.paper = paper
  }, [theme, colorTheme, hydrated, paper])

  if (isReader) {
    return (
      <main ref={pageRef}>
        {pending}
        <Suspense fallback={<RouteSkeleton pathname={location.pathname} />}>
          <Outlet />
        </Suspense>
        <AuthDialog />
      </main>
    )
  }

  return (
    <div className="breeze flex min-h-svh flex-col overflow-x-clip">
      <div className="breeze-coast" aria-hidden style={hydrated ? { opacity: backdrop / 100 } : undefined}>
        <i /><i /><i /><i /><i /><i />
      </div>
      {pending}
      <Navbar />
      <main ref={pageRef} className={home ? 'flex-1' : 'breeze-width breeze-page flex-1'}>
        <Suspense fallback={<RouteSkeleton pathname={location.pathname} />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      <SearchCommand />
      <AuthDialog />
    </div>
  )
}
