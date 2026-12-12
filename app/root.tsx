import { useEffect } from 'react'
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteLoaderData, type HeadersArgs } from 'react-router'
export { RouteErrorBoundary as ErrorBoundary } from './lib/route-error'

import { ViewTransitions } from '@/components/layout/ViewTransitions'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SITE } from '@/config/site'
import { THEME_SCRIPT } from './lib/theme-script'
import { apiMe, apiRequest, getApiToken, TOKEN_KEY } from '@/lib/api'
import { toast } from 'sonner'
import type { NotificationPrefs } from '@/types'
import { NativeRouteMotion, useNativeMotion } from '@/lib/route-motion'
import { resolveDark, useUIStore } from '@/services/ui.service'
import { loadLibrary, resetLibrary, useBookService } from '@/services/book.service'
import { useNotificationService } from '@/services/notification.service'
import { useReaderService } from '@/services/reader.service'
import { useSocialService } from '@/services/social.service'
import { useUserService } from '@/services/user.service'
import { useCrossTabSync } from '@/hooks/use-cross-tab-sync'
import { useReaderOffline } from '@/hooks/use-reader-offline'

import '../src/index.css'

export async function loader() {
  const { randomBytes } = await import('node:crypto')
  return { nonce: randomBytes(18).toString('base64') }
}

export function shouldRevalidate() { return false }

/** 客户端首帧后再从 localStorage 水合，避免 SSR 与本地数据不一致。 */
function HydrateStores() {
  useCrossTabSync()
  useReaderOffline()
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true'
    let cancelled = false
    Promise.all([
      Promise.resolve(useReaderService.persist.rehydrate()),
      Promise.resolve(useUIStore.persist.rehydrate()),
    ]).finally(() => {
      if (!cancelled) useUIStore.getState().setHydrated(true)
    })
    const switchAccount = (id: string | null) => {
      resetLibrary()
      useNotificationService.setState(useNotificationService.getInitialState())
      useSocialService.setState(useSocialService.getInitialState())
      if (!id) {
        if (!getApiToken()) {
          try {
            useReaderService.setState({ progress: JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}') ?? {} })
          } catch { useReaderService.setState({ progress: {} }) }
          useBookService.setState({ status: 'ready' })
        }
        return
      }
      void loadLibrary()
      void useNotificationService.getState().refresh()
      void apiRequest<NotificationPrefs>('notifications/prefs').then((prefs) => {
        useNotificationService.setState({ prefs: { ...prefs, demoRealtime: false } })
      }).catch(() => {})
      type Interactions = Pick<ReturnType<typeof useSocialService.getState>, 'following' | 'likedComments' | 'likedReviews' | 'likedLists' | 'savedLists'>
      void apiRequest<Interactions>('me/interactions').then((data) => useSocialService.setState(data)).catch(() => {})
    }
    const unsubscribe = useUserService.subscribe((state, previous) => {
      if (state.currentUserId !== previous.currentUserId) switchAccount(state.currentUserId)
    })
    const clear = () => {
      if (!useUserService.getState().currentUserId) switchAccount(null)
      else useUserService.getState().logout()
    }
    const restore = () => {
      const bearer = getApiToken()
      clear()
      if (!bearer) return
      void apiMe().then((user) => {
        if (!cancelled && user?.id && bearer === getApiToken()) useUserService.getState().upsertApiUser(user)
      }).catch(() => {
        if (cancelled || bearer !== getApiToken()) return
        useBookService.setState({ status: 'error' })
        toast.error('无法确认登录状态', { action: { label: '重试', onClick: restore } })
      })
    }
    const onOnline = () => { if (getApiToken() && !useUserService.getState().currentUserId) restore() }
    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_KEY || event.key === null) restore()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('session-ended', clear)
    window.addEventListener('online', onOnline)
    restore()
    return () => {
      unsubscribe()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('session-ended', clear)
      cancelled = true
    }
  }, [])
  return null
}

export function Layout({ children }: { children: React.ReactNode }) {
  const nonce = useRouteLoaderData<typeof loader>('root')?.nonce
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
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  )
}

export default function App() {
  const theme = useUIStore((s) => s.theme)
  const nativeMotion = useNativeMotion()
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

export function headers({ errorHeaders }: HeadersArgs) {
  return errorHeaders ?? {}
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
