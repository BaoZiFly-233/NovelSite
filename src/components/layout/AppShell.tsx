import { Suspense, useEffect } from 'react'
import { Outlet, useLocation, useNavigation } from 'react-router-dom'

import { Skeleton } from '@/components/ui/skeleton'
import { RouteSkeleton } from '@/components/common/RouteSkeleton'
import { usePageMotion } from '@/lib/route-motion'
import { useNotificationStream } from '@/hooks/use-notification-stream'
import { applyTheme, useUIStore } from '@/services/ui.service'
import { AnnouncementBar } from './AnnouncementBar'
import { AuthDialog } from './AuthDialog'
import { Footer } from './Footer'
import { MobileTabBar, Navbar } from './Navbar'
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
  const colorTheme = useUIStore((s) => s.colorTheme)
  const hydrated = useUIStore((s) => s.hydrated)
  const isReader = location.pathname.startsWith('/read/')

  useNotificationStream()

  // 主题同步（含「跟随系统」）
  useEffect(() => {
    // 等 localStorage 持久化完成再应用，首屏主题由 THEME_SCRIPT 提前设置
    if (!hydrated) return
    applyTheme(theme, colorTheme)
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system', colorTheme)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme, colorTheme, hydrated])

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
    <div className="flex min-h-svh flex-col overflow-x-clip">
      {pending}
      <AnnouncementBar />
      <Navbar />
      <main ref={pageRef} className="flex-1 pb-16 md:pb-0">
        <Suspense fallback={<RouteSkeleton pathname={location.pathname} />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      <MobileTabBar />
      <SearchCommand />
      <AuthDialog />
    </div>
  )
}
