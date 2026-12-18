import { createContext, useCallback, useContext, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType, useViewTransitionState, type NavigateOptions, type To } from 'react-router'

import { useMediaQuery } from '@/hooks/use-media-query'
import { useUIStore } from '@/services/ui.service'
import { motionTokens, standardEase } from '@/motion/tokens'
import { historyIndex, isChapterTurn, isPageChange, routeSlide } from '@/motion/navigation'
import { animateOwned } from '@/motion/session'

export const NativeRouteMotion = createContext(false)

export type ResolvedMotion = 'full' | 'off'

/** Resolve system reduced-motion once for CSS and imperative controllers. */
export function useMotionMode(): ResolvedMotion {
  const preference = useUIStore(state => state.motion)
  const systemReduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  if (preference === 'off' || systemReduced) return 'off'
  return 'full'
}

export function useNativeMotion() {
  const preference = useUIStore(state => state.motion)
  const mode = useMotionMode()
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = mode
    document.documentElement.dataset.motionPreference = preference
  }, [mode, preference])
  return mode === 'full' && typeof document !== 'undefined' && typeof document.startViewTransition === 'function'
}

let sourceCover: HTMLElement | null = null
type Origin = { id: string; area: string; index: number; rect: DOMRect; image?: string }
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

function coverImage(cover: HTMLElement | null | undefined): string | undefined {
  const image = cover instanceof HTMLImageElement ? cover : cover?.querySelector('img')
  if (!image) return undefined
  return image.currentSrc || image.src || undefined
}

function flyCover(cover: HTMLElement, from: DOMRect, end: DOMRect, imageSrc?: string) {
  if (!cover.animate || !visible(from) || !visible(end)) return
  const layer = cover.cloneNode(true) as HTMLElement
  layer.removeAttribute('data-book-id')
  layer.removeAttribute('data-detail-cover')
  layer.removeAttribute('data-cover-return')
  layer.removeAttribute('data-cover-transition')
  layer.removeAttribute('data-cover-target')
  layer.removeAttribute('data-original-src')
  layer.setAttribute('aria-hidden', 'true')
  layer.dataset.coverFlight = cover.hasAttribute('data-detail-cover') ? 'detail' : areaOf(cover)
  const cloneImage = layer instanceof HTMLImageElement ? layer : layer.querySelector('img')
  if (cloneImage) {
    const resolved = imageSrc || coverImage(cover) || cover.getAttribute('src') || ''
    cloneImage.removeAttribute('srcset')
    cloneImage.removeAttribute('sizes')
    if (resolved) cloneImage.src = resolved
    cloneImage.loading = 'eager'
    cloneImage.decoding = 'sync'
  }
  Object.assign(layer.style, {
    position: 'fixed', left: `${end.left}px`, top: `${end.top}px`, width: `${end.width}px`, height: `${end.height}px`,
    transformOrigin: '0 0', viewTransitionName: 'none', pointerEvents: 'none', zIndex: '45', transition: 'none',
  })
  const visibility = cover.style.visibility
  let animation: Animation | undefined
  let released = false
  const release = () => {
    if (released) return
    released = true
    layer.remove()
    cover.style.visibility = visibility
    window.removeEventListener('resize', cancel)
    window.removeEventListener('wheel', cancel)
    window.removeEventListener('pointerdown', cancel, true)
  }
  const cancel = () => {
    if (released) return
    animation?.cancel()
    release()
  }
  document.body.append(layer)
  cover.style.visibility = 'hidden'
  animation = layer.animate([
    { transform: `translate(${from.left - end.left}px, ${from.top - end.top}px) scale(${from.width / end.width}, ${from.height / end.height})` },
    { transform: 'none' },
  ], { duration: motionTokens.duration.flight * 1000, easing: standardEase })
  void animation.finished.then(release, release)
  window.addEventListener('resize', cancel)
  window.addEventListener('wheel', cancel, { passive: true })
  window.addEventListener('pointerdown', cancel, true)
  return cancel
}

export function clearCoverTransition() {
  sourceCover?.removeAttribute('data-cover-transition')
  sourceCover = null
  document.querySelectorAll('main [data-cover-transition]').forEach(element => element.removeAttribute('data-cover-transition'))
}

export function markCoverTransition(cover: HTMLElement | null, key: string) {
  clearCoverTransition()
  document.querySelectorAll('[data-cover-return], [data-cover-target]').forEach(element => {
    element.removeAttribute('data-cover-return')
    element.removeAttribute('data-cover-target')
  })
  origins.delete(key)
  const id = cover?.dataset.bookId
  if (!cover || !id) return
  const area = areaOf(cover)
  const index = candidates(id, area).indexOf(cover)
  const rect = cover.getBoundingClientRect()
  if (index < 0 || !visible(rect)) return
  origins.set(key, { id, area, index, rect, image: coverImage(cover) })
  if (origins.size > 32) origins.delete(origins.keys().next().value!)
  sourceCover = cover
  cover.setAttribute('data-cover-transition', '')
}

export function useRouteNavigate() {
  const navigate = useNavigate()
  const enabled = useContext(NativeRouteMotion)
  return useCallback((to: To, options?: NavigateOptions) => {
    const viewTransition = enabled && options?.viewTransition !== false && isPageChange(window.location.pathname, to)
    return navigate(to, { ...options, viewTransition })
  }, [navigate, enabled])
}

/** Animate the committed outlet, never a duplicate React tree or an initial SSR render. */
export function usePageMotion(pathname: string) {
  const ref = useRef<HTMLElement>(null)
  const { key, hash } = useLocation()
  const previous = useRef<{ pathname: string; key: string; index?: number }>({ pathname, key })
  const alternate = useRef(false)
  const detailRect = useRef<DOMRect | undefined>(undefined)
  const detailImage = useRef<string | undefined>(undefined)
  const chapter = useRef<number | undefined>(undefined)
  const mode = useMotionMode()
  const action = useNavigationType()
  const transitioning = useViewTransitionState(pathname)
  const onCommit = useEffectEvent((from: string, fromKey: string, previousChapter?: number, previousIndex?: number) => {
    const reading = pathname.startsWith('/read/')
    const turning = isChapterTurn(from, pathname)
    const target = reading ? ref.current?.querySelector('article') ?? ref.current : ref.current
    if (!target || mode === 'off' || hash) return

    const origin = origins.get(fromKey)
    const destination = action === 'POP' ? origins.get(key) : undefined
    let cover: HTMLElement | undefined
    let startRect: DOMRect | undefined
    let startImage: string | undefined
    if (origin && pathname === `/book/${encodeURIComponent(origin.id)}`) {
      cover = target.querySelector<HTMLElement>('[data-detail-cover]') ?? undefined
      startRect = origin.rect
      startImage = origin.image
    } else if (destination && from === `/book/${encodeURIComponent(destination.id)}`) {
      cover = candidates(destination.id, destination.area)[destination.index]
      startRect = detailRect.current
      startImage = detailImage.current
      if (cover?.closest('[inert]') || !startRect || !visible(startRect)) cover = undefined
    }
    const slide = routeSlide(from, pathname, action === 'POP', previousIndex, previous.current.index)
    const direction = turning ? (previousChapter !== undefined && Number(target.dataset.chapterIndex) < previousChapter ? -1 : 1) : slide.direction
    const distance = direction * (turning ? 28 : Math.min(128, Math.max(32, window.innerWidth * 0.1)))
    const duration = (turning ? motionTokens.duration.chapter : slide.duration) * 1000
    const root = document.documentElement
    if (transitioning) {
      root.style.setProperty('--route-offset', distance + 'px')
      root.style.setProperty('--route-time', duration + 'ms')
    }
    let animation: Animation | undefined
    let cancelFlight: (() => void) | undefined
    let frame: number | undefined
    let cancelled = false
    const enter = () => {
      if (cancelled || animation || !target.isConnected) return
      if (cover && startRect) cancelFlight = flyCover(cover, startRect, cover.getBoundingClientRect(), startImage)
      if (typeof target.animate !== 'function') return
      animation = animateOwned(target, 'route', [
        { transform: `translateX(${distance}px)` },
        { transform: 'none' },
      ], { duration, easing: standardEase })
    }

    // Capability alone does not mean this particular navigation got a snapshot.
    let released = false
    const release = () => {
      if (released) return
      released = true
      if (transitioning) {
        root.style.removeProperty('--route-offset')
        root.style.removeProperty('--route-time')
      }
      cover?.removeAttribute('data-cover-return')
      cover?.removeAttribute('data-cover-target')
    }
    let retries = 0
    const startMotion = () => {
      if (cancelled || !target.isConnected) return
      if (cover && !visible(cover.getBoundingClientRect())) {
        // Returning to a carousel can restore its selected slide in a layout
        // frame after commit. Wait briefly for the destination cover to enter
        // the viewport before deciding the fallback flight has no target.
        if (!transitioning && retries < 4) {
          retries += 1
          frame = requestAnimationFrame(startMotion)
          return
        }
        cover.removeAttribute('data-cover-return')
        cover.removeAttribute('data-cover-target')
        cover = undefined
      }
      if (!transitioning) {
        enter()
        return
      }
      const active = (document as Document & { activeViewTransition?: ViewTransition | null }).activeViewTransition
      if (active) {
        void active.ready.catch(() => { release(); enter() })
        void active.finished.then(release, release)
        return
      }
      // ViewTransition objects are not exposed everywhere; wait one frame and
      // let the real pseudo-element snapshots decide whether native owns this
      // navigation. Without snapshots the manual enter is the only fallback.
      frame = requestAnimationFrame(() => {
        if (cancelled) return
        const snapshots = document.getAnimations().filter(item => (item.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'))
        if (!snapshots.length) {
          release()
          enter()
          return
        }
        void Promise.allSettled(snapshots.map(item => item.finished)).then(release)
      })
    }
    if (cover) {
      // The destination marker must exist before the browser captures the new
      // snapshot; only set it for a navigation that actually requested a view
      // transition. Source and destination markers share one CSS name.
      if (transitioning) cover.setAttribute(destination ? 'data-cover-return' : 'data-cover-target', '')
      queueMicrotask(startMotion)
    } else startMotion()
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
    previous.current = { pathname, key, index: historyIndex() }
    if (from.pathname !== pathname) {
      alternate.current = !alternate.current
      ref.current?.toggleAttribute('data-route-alt', alternate.current)
    }
    const previousChapter = chapter.current
    const article = ref.current?.querySelector('article')
    chapter.current = article?.dataset.chapterIndex ? Number(article.dataset.chapterIndex) : undefined
    const cleanup = from.pathname !== pathname ? onCommit(from.pathname, from.key, previousChapter, from.index) : undefined
    const capture = () => {
      const cover = ref.current?.querySelector<HTMLElement>('[data-detail-cover]')
      if (!cover) return
      detailRect.current = cover.getBoundingClientRect()
      detailImage.current = coverImage(cover)
      // A POP back from a detail page has no RouteLink click to mark the old
      // cover. Mark it before the navigation commits so a native transition can
      // pair it with the returning card; it is removed again on cleanup.
      cover.setAttribute('data-cover-transition', '')
    }
    if (pathname.startsWith('/book/')) window.addEventListener('popstate', capture, true)
    return () => {
      window.removeEventListener('popstate', capture, true)
      cleanup?.()
    }
  }, [pathname, key, mode])
  return ref
}
