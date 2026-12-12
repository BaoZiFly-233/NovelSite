import { createContext, useCallback, useContext, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useNavigate, useNavigationType, useViewTransitionState, type NavigateOptions, type To } from 'react-router-dom'

import { useUIStore } from '@/services/ui.service'

export const NativeRouteMotion = createContext(false)
export const reducedMotionQuery = '(prefers-reduced-motion: reduce)'

function subscribe(notify: () => void) {
  const query = window.matchMedia(reducedMotionQuery)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

export function useMotionMode() {
  const preference = useUIStore((s) => s.motion)
  const reduce = useSyncExternalStore(subscribe, () => window.matchMedia(reducedMotionQuery).matches, () => true)
  return preference === 'system' ? (reduce ? 'light' : 'full') : preference
}

export function useNativeMotion() {
  const mode = useMotionMode()
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = mode
  }, [mode])
  return mode === 'full' && typeof document !== 'undefined' && typeof document.startViewTransition === 'function'
}

let sourceCover: HTMLElement | null = null

export function clearCoverTransition() {
  sourceCover?.removeAttribute('data-cover-transition')
  sourceCover = null
}

export function markCoverTransition(cover: HTMLElement | null) {
  clearCoverTransition()
  sourceCover = cover
  cover?.setAttribute('data-cover-transition', '')
}

export function useRouteNavigate() {
  const navigate = useNavigate()
  const enabled = useContext(NativeRouteMotion)
  return useCallback((to: To, options?: NavigateOptions) => navigate(to, {
    ...options,
    // Chapter changes keep the reader chrome fixed. Only the article should move.
    viewTransition: enabled && (options?.viewTransition ?? true) && !isChapterTurn(to),
  }), [navigate, enabled])
}

function isChapterTurn(to: To) {
  const path = typeof to === 'string' ? to : to.pathname
  return window.location.pathname.startsWith('/read/') && path?.startsWith('/read/')
}

/** Animate the committed outlet, never a duplicate React tree or an initial SSR render. */
export function usePageMotion(pathname: string) {
  const ref = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)
  const mode = useMotionMode()
  const action = useNavigationType()
  const transitioning = useViewTransitionState(pathname)
  const onCommit = useEffectEvent((from: string) => {
    const reading = pathname.startsWith('/read/')
    const turning = reading && from.startsWith('/read/')
    const target = reading ? ref.current?.querySelector('article') ?? ref.current : ref.current
    if (!target || mode === 'off') return

    const light = mode === 'light'
    const returning = action === 'POP' || from.startsWith('/read/') || (from.startsWith('/book/') && !reading)
    const distance = returning ? -8 : 10
    let animation: Animation | undefined
    let cancelled = false
    const enter = () => {
      if (cancelled || !target.isConnected) return
      const start: Keyframe = { opacity: light ? 0.65 : 0.18 }
      if (!light) start.transform = turning ? 'translateX(6px)' : 'translateY(' + distance + 'px)'
      animation = target.animate?.([start, { opacity: 1, transform: 'none' }], {
        duration: light ? 120 : turning ? 160 : reading ? 240 : 220,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      })
    }

    // Capability alone does not mean this particular navigation got a snapshot.
    const active = (document as Document & { activeViewTransition?: ViewTransition | null }).activeViewTransition
    if (active && transitioning) void active.ready.catch(enter)
    else if (!transitioning || active === null) enter()
    return () => {
      cancelled = true
      animation?.cancel()
    }
  })

  useLayoutEffect(() => {
    const from = previousPath.current
    previousPath.current = pathname
    if (from !== pathname) return onCommit(from)
  }, [pathname, mode])
  return ref
}
