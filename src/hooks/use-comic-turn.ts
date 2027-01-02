import { useLayoutEffect, useRef, useState } from 'react'
import useEmblaCarousel from 'embla-carousel-react'
import { animateOwned, stopMotion } from '@/motion/session'
import { standardEase } from '@/motion/tokens'
import { observeRequest } from '@/lib/inflight'

export interface ComicTurn {
  prepare: (index: number, signal: AbortSignal) => Promise<void>
  show: (from: number, index: number, duration: number) => Promise<void>
}

export function useComicTurn(page: number, single: boolean) {
  const track = useRef<HTMLDivElement>(null)
  const [startIndex] = useState(page)
  const [viewport, carousel] = useEmblaCarousel({
    active: single, startIndex, align: 'start', loop: false, duration: 0,
    watchFocus: false, watchDrag: false,
  })
  useLayoutEffect(() => {
    const container = track.current
    const slide = container?.children[page]
    if (!single || !container || !slide || !carousel) return
    if (container.dataset.turning === String(page)) delete container.dataset.turning
    const resize = () => {
      if (container.hasAttribute('data-turning')) return
      const height = slide.getBoundingClientRect().height
      if (height > 0) container.style.height = `${height}px`
      if (carousel.selectedScrollSnap() !== page) carousel.scrollTo(page, true)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(slide)
    return () => observer.disconnect()
  }, [single, page, carousel])
  return { viewport, track, carousel }
}

export async function preparePage(container: HTMLElement | null, index: number, signal: AbortSignal) {
  const image = container?.children[index]?.querySelector('img')
  if (!image?.dataset.gallerySrc) throw new Error('画页不可用')
  signal.throwIfAborted()
  const temporary = !image.hasAttribute('src')
  if (temporary || (image.complete && !image.naturalWidth)) image.src = image.dataset.gallerySrc
  try {
    await observeRequest(image.decode(), signal)
    if (!image.isConnected || !image.naturalWidth) throw new Error('画页不可用')
  } catch (error) {
    if (temporary && image.closest('figure[inert]')) image.removeAttribute('src')
    throw error
  }
}

export async function showPage(container: HTMLElement, from: number, to: number, duration: number, position: () => void) {
  const layer = container.children[to] as HTMLElement
  const previous = container.children[from] as HTMLElement
  const height = layer.getBoundingClientRect().height
  const before = container.getBoundingClientRect().height
  const left = Math.sign(to - from) * 12
  const scroll = window.scrollY
  container.dataset.turning = String(to)
  position()
  if (!duration || document.hidden || typeof layer.animate !== 'function') {
    container.style.height = `${height}px`
    return
  }
  previous.dataset.readerLeaving = ''
  previous.style.left = `${(to - from) * 100}%`
  layer.dataset.readerIncoming = ''
  layer.querySelector('.comic-image')?.scrollTo({ left: 0, top: 0, behavior: 'instant' })
  const options = { duration, easing: standardEase, fill: 'both' as const }
  const fade = animateOwned(layer, 'reader-turn', [
    { opacity: 0, transform: `translateX(${left}px)` },
    { opacity: 1, transform: 'none' },
  ], { ...options, id: 'reader-turn' })
  const resize = animateOwned(container, 'reader-height', [
    { height: `${before}px` }, { height: `${height}px` },
  ], { ...options, id: 'reader-height' })
  try {
    if (scroll > 0) {
      const follow = () => {
        const progress = fade.effect?.getComputedTiming().progress ?? 1
        window.scrollTo({ top: scroll * (1 - progress), behavior: 'instant' })
        if (fade.playState === 'running' && progress < 1) requestAnimationFrame(follow)
      }
      requestAnimationFrame(follow)
    }
    await Promise.all([fade.finished, resize.finished])
    container.style.height = `${height}px`
  } finally {
    stopMotion(container, 'reader-height')
    stopMotion(layer, 'reader-turn')
    previous.style.removeProperty('left')
    delete previous.dataset.readerLeaving
    delete layer.dataset.readerIncoming
  }
}
