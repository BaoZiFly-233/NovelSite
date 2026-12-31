import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import type { OverlayScrollbars } from 'overlayscrollbars'
import { useOpened } from '@/hooks/use-opened'
import { loadAuth, loadSearch } from './panel-loaders'
import { useReaderPaper } from '@/hooks/use-reader-paper'
import { Outlet, useLocation, useMatch, useNavigation } from 'react-router'

import { Skeleton } from '@/components/ui/skeleton'
import { RouteSkeleton } from '@/components/common/RouteSkeleton'
import { usePageMotion } from '@/lib/route-motion'
import { useProgressiveMotion } from '@/motion/progressive'
import { useNotificationStream } from '@/hooks/use-notification-stream'
import { applyTheme, useUIStore } from '@/services/ui.service'
import './breeze.css'
import { Footer } from './Footer'
import { Navbar } from './Navbar'

const AuthDialog = lazy(loadAuth)
const SearchCommand = lazy(loadSearch)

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
  const browse = useMatch('/browse')
  const commandOpen = useUIStore(state => state.commandOpen)
  const setCommandOpen = useUIStore(state => state.setCommandOpen)
  const authOpen = useUIStore(state => state.authOpen)
  const searchMounted = useOpened(commandOpen)
  const authMounted = useOpened(authOpen)

  useProgressiveMotion()
  useNotificationStream()

  // 全站搜索快捷键始终可用；面板本身按需加载。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.isComposing && !e.repeat && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!commandOpen && document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
        setCommandOpen(!commandOpen)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [commandOpen, setCommandOpen])

  useEffect(() => {
    const enabled = window.matchMedia('(any-pointer: fine) and (forced-colors: none)')
    let scrollbar: OverlayScrollbars | undefined
    let disposed = false
    const sync = () => {
      if (!enabled.matches) {
        scrollbar?.destroy()
        scrollbar = undefined
        return
      }
      void import('./scrollbars').then(({ mountScrollbars }) => {
        if (!disposed && enabled.matches && !scrollbar) scrollbar = mountScrollbars()
      }).catch(() => undefined)
    }
    sync()
    enabled.addEventListener('change', sync)
    return () => {
      disposed = true
      enabled.removeEventListener('change', sync)
      scrollbar?.destroy()
    }
  }, [])

  // 阅读路由显式标记，替代高成本 :has(.reader-layout) 选择器
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-reader', isReader)
    document.body.toggleAttribute('data-reader', isReader)
  }, [isReader])

  // 主题同步（含「跟随系统」）
  useLayoutEffect(() => {
    // 等 localStorage 持久化完成再应用，首屏主题由 THEME_SCRIPT 提前设置
    if (!hydrated) return
    applyTheme(theme, colorTheme)
    document.documentElement.dataset.paper = paper
  }, [theme, colorTheme, hydrated, paper])

  if (isReader) {
    return (
      <main ref={pageRef} data-route-content="">
        {pending}
        <Suspense fallback={<RouteSkeleton pathname={location.pathname} />}>
          <Outlet />
        </Suspense>
        {authMounted && <Suspense fallback={null}><AuthDialog /></Suspense>}
      </main>
    )
  }

  const content = home ? <Outlet /> : <div className="breeze-width breeze-page flex-1"><Outlet /></div>
  return (
    <div className="breeze flex min-h-svh flex-col overflow-x-clip">
      <div className="breeze-coast" aria-hidden style={hydrated ? { opacity: backdrop / 100 } : undefined}>
        <i /><i /><i /><i /><i /><i />
      </div>
      {pending}
      <Navbar />
      <main ref={pageRef} data-route-content="" className="flex min-w-0 flex-1 flex-col">
        {/* 书库的原生分页表单需要直接出现在 HTML 中，不能依赖脚本替换加载占位。 */}
        {browse ? content :
          <Suspense fallback={<RouteSkeleton pathname={location.pathname} />}>{content}</Suspense>}
      </main>
      <Footer />
      {searchMounted && <Suspense fallback={null}><SearchCommand /></Suspense>}
      {authMounted && <Suspense fallback={null}><AuthDialog /></Suspense>}
    </div>
  )
}
