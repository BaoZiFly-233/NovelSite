import { useContext, useEffect } from 'react'
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteLoaderData, type HeadersArgs, type LoaderFunctionArgs } from 'react-router'
export { RouteErrorBoundary as ErrorBoundary } from './lib/route-error'
import { NonceContext } from './lib/nonce'

import { ViewTransitions } from '@/components/layout/ViewTransitions'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SITE } from '@/config/site'
import { THEME_SCRIPT } from './lib/theme-script'
import { getApiToken, restoreApiSession, setApiToken, SESSION_KEY, TOKEN_KEY } from '@/lib/api'
import { toast } from 'sonner'
import { NativeRouteMotion, useNativeMotion } from '@/lib/route-motion'
import { motionStyles } from '@/motion/tokens'
import { resolveDark, useUIStore } from '@/services/ui.service'
import { loadLibrary, resetLibrary, useBookService } from '@/services/book.service'
import { useNotificationService } from '@/services/notification.service'
import { useReaderService } from '@/services/reader.service'
import { resetSocialInteractions, useSocialService } from '@/services/social.service'
import { InitialUser, useUserService } from '@/services/user.service'
import { loadSession, resolveRequestNonce } from './lib/session.server'
import { useCrossTabSync } from '@/hooks/use-cross-tab-sync'
import { useReaderOffline } from '@/hooks/use-reader-offline'

import '../src/index.css'
import '@language-lit/material3-expressive/styles.css'

export async function loader({ request }: LoaderFunctionArgs) {
  const session = await loadSession(request)
  return { nonce: resolveRequestNonce(request, session), siteYear: new Date().getFullYear(), ...session }
}

export function shouldRevalidate() { return false }

/** 客户端首帧后再从 localStorage 水合，避免 SSR 与本地数据不一致。 */
function HydrateStores() {
  const initial = useRouteLoaderData<typeof loader>('root')
  useCrossTabSync()
  useReaderOffline()
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true'
    if (typeof FontFace !== 'undefined') {
      void new FontFace('Haifeng UI', 'local("Source Han Sans SC"), local("思源黑体")').load()
        .catch(() => import('@/lib/font-loaders').then(({ loadClientFont }) => loadClientFont('sans')))
        .catch(() => undefined)
    }
    let cancelled = false
    Promise.all([
      Promise.resolve(useReaderService.persist.rehydrate()),
      Promise.resolve(useUIStore.persist.rehydrate()),
    ]).finally(() => {
      if (!cancelled) useUIStore.getState().setHydrated(true)
    })
    const switchAccount = (id: string | null) => {
      resetLibrary()
      resetSocialInteractions()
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
    }
    const unsubscribe = useUserService.subscribe((state, previous) => {
      if (state.currentUserId !== previous.currentUserId) switchAccount(state.currentUserId)
    })
    const clear = () => {
      if (!useUserService.getState().currentUserId) switchAccount(null)
      else useUserService.getState().logout()
    }
    let restoreRevision = 0
    const restore = (clearFirst = true) => {
      const revision = ++restoreRevision
      if (clearFirst) clear()
      void restoreApiSession().then(({ user }) => {
        if (cancelled || revision !== restoreRevision) return
        if (user?.id) {
          useUserService.getState().upsertApiUser(user)
        } else if (!clearFirst && useUserService.getState().currentUserId) {
          clear()
        }
      }).catch(() => {
        if (cancelled || revision !== restoreRevision) return
        if (clearFirst) {
          useBookService.setState({ status: 'error' })
          toast.error('无法确认登录状态', { action: { label: '重试', onClick: () => restore(true) } })
        }
      })
    }
    const onOnline = () => restore(false)
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY || event.key === TOKEN_KEY || event.key === null) {
        setApiToken(null, false)
        restore(true)
      }
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('session-ended', clear)
    window.addEventListener('online', onOnline)
    if (initial?.user && initial.sessionId && !document.cookie.split(';').some((part) => part.trim().startsWith('novelsite-logout='))) {
      setApiToken(initial.sessionId, false)
      useUserService.getState().upsertApiUser(initial.user)
    } else restore()
    return () => {
      unsubscribe()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('session-ended', clear)
      cancelled = true
    }
  }, [initial?.sessionId, initial?.user])
  return null
}

const documentStyles = {
  ...motionStyles,
  ...(import.meta.env.PROD && {
    '--coast-wide': 'url("/breeze/coast-1440.webp")',
    '--coast-small': 'url("/breeze/coast-800.webp")',
  }),
} as React.CSSProperties

export function Layout({ children }: { children: React.ReactNode }) {
  const ssrNonce = useContext(NonceContext)
  const loaderNonce = useRouteLoaderData<typeof loader>('root')?.nonce
  const nonce = ssrNonce ?? loaderNonce
  return (
    <html lang="zh-CN" style={documentStyles} suppressHydrationWarning>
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
  const initial = useRouteLoaderData<typeof loader>('root')
  const theme = useUIStore((s) => s.theme)
  const nativeMotion = useNativeMotion()
  return (
    <InitialUser.Provider value={initial?.user ?? null}>
    <NativeRouteMotion.Provider value={nativeMotion}>
      <TooltipProvider>
        <HydrateStores />
        <ViewTransitions />
        <Outlet />
        <Toaster position="top-center" mobileOffset={{ top: 'calc(68px + env(safe-area-inset-top))' }} theme={resolveDark(theme) ? 'dark' : 'light'} />
      </TooltipProvider>
    </NativeRouteMotion.Provider>
    </InitialUser.Provider>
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
