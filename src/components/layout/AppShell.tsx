import { Suspense, useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

import { Skeleton } from '@/components/ui/skeleton'
import { reducedMotionQuery, usePageMotion } from '@/lib/route-motion'
import { useNotificationService } from '@/services/notification.service'
import { applyTheme, useUIStore } from '@/services/ui.service'
import { AnnouncementBar } from './AnnouncementBar'
import { AuthDialog } from './AuthDialog'
import { Footer } from './Footer'
import { MobileTabBar, Navbar } from './Navbar'
import { SearchCommand } from './SearchCommand'

/** 演示：模拟站内实时互动通知 */
function useRealtimeSimulation() {
  const simulate = useNotificationService((s) => s.simulate)
  const demoRealtime = useNotificationService((s) => s.prefs.demoRealtime)

  useEffect(() => {
    if (!demoRealtime) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (Math.random() < 0.6) simulate()
    }, 85_000)
    return () => window.clearInterval(timer)
  }, [demoRealtime, simulate])
}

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
  const pageRef = usePageMotion(location.pathname)
  const theme = useUIStore((s) => s.theme)
  const colorTheme = useUIStore((s) => s.colorTheme)
  const hydrated = useUIStore((s) => s.hydrated)
  const isReader = location.pathname.startsWith('/read/')

  useRealtimeSimulation()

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

  // 路由切换回顶部；有锚点时滚到锚点
  useEffect(() => {
    if (location.hash) {
      let id = location.hash.slice(1)
      try {
        id = decodeURIComponent(id)
      } catch {
        // A malformed percent escape can still be a literal element ID.
      }
      const el = document.getElementById(id)
      if (el) {
        const timer = window.setTimeout(() => el.scrollIntoView({
          behavior: window.matchMedia(reducedMotionQuery).matches ? 'auto' : 'smooth',
          block: 'start',
        }), 60)
        return () => window.clearTimeout(timer)
      }
    }
    window.scrollTo(0, 0)
  }, [location.pathname, location.hash])

  if (isReader) {
    return (
      <Suspense fallback={<div className="min-h-svh bg-background" />}>
        <Outlet />
      </Suspense>
    )
  }

  return (
    <div className="flex min-h-svh flex-col overflow-x-clip">
      <AnnouncementBar />
      <Navbar />
      <main ref={pageRef} className="flex-1 pb-16 md:pb-0">
        <Suspense fallback={<PageFallback />}>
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
