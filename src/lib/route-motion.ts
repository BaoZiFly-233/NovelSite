import { createContext, useCallback, useContext, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType, useViewTransitionState, type NavigateOptions, type To } from 'react-router'

import { useUIStore } from '@/services/ui.service'

export const NativeRouteMotion = createContext(false)

export function useMotionMode() {
  return useUIStore(state => state.motion)
}

export function useNativeMotion() {
  const mode = useMotionMode()
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = mode
  }, [mode])
  return mode === 'full' && typeof document !== 'undefined' && typeof document.startViewTransition === 'function'
}

let sourceCover: HTMLElement | null = null
type Origin = { id: string; area: string; index: number; rect: DOMRect }
const origins = new Map<string, Origin>()

function areaOf(cover: HTMLElement) {
  return cover.closest<HTMLElement>('[data-cover-area]')?.dataset.coverArea ?? ''
}

function candidates(id: string, area: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(`main [data-book-id="${CSS.escape(id)}"]`))
    .filter(cover => areaOf(cover) === area)
}

function visible(rect: DOMRect) {
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth
}

function flyCover(cover: HTMLElement, start: DOMRect, end: DOMRect) {
  if (!cover.animate || !visible(start) || !visible(end)) return
  const layer = cover.cloneNode(true) as HTMLElement
  layer.removeAttribute('data-book-id')
  layer.removeAttribute('data-detail-cover')
  layer.removeAttribute('data-cover-return')
  layer.removeAttribute('data-cover-transition')
  layer.setAttribute('aria-hidden', 'true')
  layer.dataset.coverFlight = cover.hasAttribute('data-detail-cover') ? 'detail' : areaOf(cover)
  if (layer instanceof HTMLImageElement) layer.loading = 'eager'
  Object.assign(layer.style, {
    position: 'fixed', left: `${end.left}px`, top: `${end.top}px`, width: `${end.width}px`, height: `${end.height}px`,
    transformOrigin: '0 0', viewTransitionName: 'none', pointerEvents: 'none', zIndex: '45', transition: 'none',
  })
  document.body.append(layer)
  const animation = layer.animate([
    { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width}, ${start.height / end.height})` },
    { transform: 'none' },
  ], { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' })
  const visibility = cover.style.visibility
  cover.style.visibility = 'hidden'
  const release = () => {
    if (!layer.isConnected) return
    layer.remove()
    cover.style.visibility = visibility
    window.removeEventListener('resize', cancel)
    window.removeEventListener('wheel', cancel)
    window.removeEventListener('pointerdown', cancel, true)
  }
  const cancel = () => {
    animation.cancel()
    release()
  }
  window.addEventListener('resize', cancel)
  window.addEventListener('wheel', cancel, { passive: true })
  window.addEventListener('pointerdown', cancel, true)
  void animation.finished.then(release, release)
  return cancel
}

export function clearCoverTransition() {
  sourceCover?.removeAttribute('data-cover-transition')
  sourceCover = null
}

export function markCoverTransition(cover: HTMLElement | null, key: string) {
  clearCoverTransition()
  document.querySelector('[data-cover-return]')?.removeAttribute('data-cover-return')
  origins.delete(key)
  const id = cover?.dataset.bookId
  if (!cover || !id) return
  const area = areaOf(cover)
  const index = candidates(id, area).indexOf(cover)
  const rect = cover.getBoundingClientRect()
  if (index < 0 || !visible(rect)) return
  origins.set(key, { id, area, index, rect })
  if (origins.size > 32) origins.delete(origins.keys().next().value!)
  sourceCover = cover
  cover.setAttribute('data-cover-transition', '')
}

export function useRouteNavigate() {
  const navigate = useNavigate()
  const enabled = useContext(NativeRouteMotion)
  return useCallback((to: To, options?: NavigateOptions) => navigate(to, {
    ...options,
    // Chapter changes keep the reader chrome fixed. Only the article should move.
    viewTransition: enabled && (options?.viewTransition ?? true) && !isChapterTurn(window.location.pathname, to),
  }), [navigate, enabled])
}

export function isChapterTurn(from: string, to: To) {
  const path = typeof to === 'string' ? to : to.pathname
  return from.startsWith('/read/') && path?.startsWith('/read/')
}

/** Animate the committed outlet, never a duplicate React tree or an initial SSR render. */
export function usePageMotion(pathname: string) {
  const ref = useRef<HTMLElement>(null)
  const { key } = useLocation()
  const previous = useRef({ pathname, key })
  const detailRect = useRef<DOMRect | undefined>(undefined)
  const chapter = useRef<number | undefined>(undefined)
  const mode = useMotionMode()
  const action = useNavigationType()
  const transitioning = useViewTransitionState(pathname)
  const onCommit = useEffectEvent((from: string, fromKey: string, previousChapter?: number) => {
    const reading = pathname.startsWith('/read/')
    const turning = isChapterTurn(from, pathname)
    const target = reading ? ref.current?.querySelector('article') ?? ref.current : ref.current
    if (!target || mode === 'off') return

    const origin = origins.get(fromKey)
    const destination = action === 'POP' ? origins.get(key) : undefined
    let cover: HTMLElement | undefined
    let startRect: DOMRect | undefined
    if (origin && pathname === `/book/${encodeURIComponent(origin.id)}`) {
      cover = target.querySelector<HTMLElement>('[data-detail-cover]') ?? undefined
      startRect = origin.rect
    } else if (destination && from === `/book/${encodeURIComponent(destination.id)}`) {
      cover = candidates(destination.id, destination.area)[destination.index]
      startRect = detailRect.current
      if (cover?.closest('[inert]') || !startRect || !visible(startRect)) cover = undefined
    }
    const direction = previousChapter !== undefined && Number(target.dataset.chapterIndex) < previousChapter ? -1 : 1
    const returning = action === 'POP' || from.startsWith('/read/') || (from.startsWith('/book/') && !reading)
    const distance = returning ? -8 : 10
    let animation: Animation | undefined
    let cancelFlight: (() => void) | undefined
    let frame: number | undefined
    let cancelled = false
    const enter = () => {
      if (cancelled || animation || !target.isConnected) return
      if (cover && startRect) cancelFlight = flyCover(cover, startRect, cover.getBoundingClientRect())
      const start: Keyframe = { opacity: 0.18 }
      if (!cancelFlight) start.transform = turning ? `translateX(${direction * 8}px)` : `translateY(${distance}px)`
      animation = target.animate?.([start, { opacity: 1, transform: 'none' }], {
        duration: turning ? 160 : reading ? 240 : 220,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      })
    }

    // Capability alone does not mean this particular navigation got a snapshot.
    const release = () => cover?.removeAttribute('data-cover-return')
    const startMotion = () => {
      if (cancelled || !target.isConnected) return
      if (cover && !visible(cover.getBoundingClientRect())) cover = undefined
      const active = (document as Document & { activeViewTransition?: ViewTransition | null }).activeViewTransition
      if (!transitioning || active === null) {
        enter()
        return
      }
      if (cover && destination) cover.setAttribute('data-cover-return', '')
      if (active) {
        void active.ready.catch(enter)
        void active.finished.then(release, release)
        return
      }
      frame = requestAnimationFrame(() => {
        const snapshots = document.getAnimations().filter(item => (item.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'))
        if (!snapshots.length) enter()
        void Promise.allSettled(snapshots.map(item => item.finished)).then(release)
      })
    }
    if (cover) queueMicrotask(startMotion)
    else startMotion()
    return () => {
      cancelled = true
      if (frame !== undefined) cancelAnimationFrame(frame)
      release()
      cancelFlight?.()
      animation?.cancel()
    }
  })

  useLayoutEffect(() => {
    const from = previous.current
    previous.current = { pathname, key }
    const previousChapter = chapter.current
    const article = ref.current?.querySelector('article')
    chapter.current = article?.dataset.chapterIndex ? Number(article.dataset.chapterIndex) : undefined
    const cleanup = from.pathname !== pathname ? onCommit(from.pathname, from.key, previousChapter) : undefined
    const capture = () => {
      detailRect.current = ref.current?.querySelector('[data-detail-cover]')?.getBoundingClientRect()
    }
    if (pathname.startsWith('/book/')) window.addEventListener('popstate', capture, true)
    return () => {
      window.removeEventListener('popstate', capture, true)
      cleanup?.()
    }
  }, [pathname, key, mode])
  return ref
}
