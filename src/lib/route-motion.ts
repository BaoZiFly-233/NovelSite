import { createContext, useCallback, useContext, useEffect, useRef } from 'react'
import { useNavigate, type NavigateOptions, type To } from 'react-router-dom'

export const NativeRouteMotion = createContext(false)
export const reducedMotionQuery = '(prefers-reduced-motion: reduce)'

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
    viewTransition: enabled && (options?.viewTransition ?? true),
  }), [navigate, enabled])
}

/** Animate the existing page container, without remounting a hydrated outlet. */
export function usePageMotion(pathname: string) {
  const ref = useRef<HTMLElement>(null)
  const nativeMotion = useContext(NativeRouteMotion)
  const previousPath = useRef(pathname)

  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    if (nativeMotion || window.matchMedia(reducedMotionQuery).matches) return

    const animation = ref.current?.animate?.(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
    return () => animation?.cancel()
  }, [pathname, nativeMotion])

  return ref
}
