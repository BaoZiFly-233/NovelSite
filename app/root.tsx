import { useEffect, useSyncExternalStore } from 'react'
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from 'react-router'

import { ViewTransitions } from '@/components/layout/ViewTransitions'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SITE } from '@/config/site'
import { THEME_SCRIPT } from './lib/theme-script'
import { apiMe, getApiToken } from '@/lib/api'
import { NativeRouteMotion, reducedMotionQuery } from '@/lib/route-motion'
import { resolveDark, useUIStore } from '@/services/ui.service'
import { useBookService } from '@/services/book.service'
import { useNotificationService } from '@/services/notification.service'
import { useReaderService } from '@/services/reader.service'
import { useSocialService } from '@/services/social.service'
import { useUserService } from '@/services/user.service'

import '../src/index.css'

/** 客户端首帧后再从 localStorage 水合，避免 SSR 与本地数据不一致。 */
function HydrateStores() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true'
    let cancelled = false
    Promise.all([
      Promise.resolve(useBookService.persist.rehydrate()),
      Promise.resolve(useNotificationService.persist.rehydrate()),
      Promise.resolve(useReaderService.persist.rehydrate()),
      Promise.resolve(useSocialService.persist.rehydrate()),
      Promise.resolve(useUIStore.persist.rehydrate()),
      Promise.resolve(useUserService.persist.rehydrate()),
    ]).finally(() => {
      if (!cancelled) useUIStore.getState().setHydrated(true)
    })
    if (getApiToken()) {
      void apiMe()
        .then((user) => {
          if (user) useUserService.getState().upsertApiUser(user)
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [])
  return null
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <meta name="theme-color" content="#ffffff" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

function subscribeToMotionPreference(notify: () => void) {
  const query = window.matchMedia(reducedMotionQuery)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

function canUseNativeMotion() {
  return typeof document.startViewTransition === 'function' && !window.matchMedia(reducedMotionQuery).matches
}

export default function App() {
  const theme = useUIStore((s) => s.theme)
  const nativeMotion = useSyncExternalStore(subscribeToMotionPreference, canUseNativeMotion, () => false)
  return (
    <NativeRouteMotion.Provider value={nativeMotion}>
      <TooltipProvider>
        <HydrateStores />
        <ViewTransitions />
        <Outlet />
        <Toaster position="top-center" theme={resolveDark(theme) ? 'dark' : 'light'} />
      </TooltipProvider>
    </NativeRouteMotion.Provider>
  )
}

export function ErrorBoundary() {
  const error = useRouteError()
  const title = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : '页面出了点问题'
  const detail = isRouteErrorResponse(error)
    ? error.data
    : error instanceof Error
      ? error.message
      : '未知错误'
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm text-muted-foreground">{SITE.name}</p>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">{String(detail).slice(0, 300)}</p>
      <a className="text-sm font-medium text-primary underline underline-offset-4" href="/">
        回到首页
      </a>
    </main>
  )
}

export function meta() {
  return [
    { title: `${SITE.name} · ${SITE.tagline}` },
    { name: 'description', content: SITE.desc },
    { property: 'og:site_name', content: SITE.name },
    { property: 'og:locale', content: 'zh_CN' },
    { property: 'og:type', content: 'website' },
  ]
}
