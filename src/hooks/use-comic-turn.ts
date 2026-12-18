import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import useEmblaCarousel from 'embla-carousel-react'
import { toast } from 'sonner'
import { useMotionMode } from '@/lib/route-motion'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens, standardEase } from '@/motion/tokens'

export interface ComicTurn {
  go: (index: number, discuss?: boolean) => void
  step: (direction: number) => boolean
}

interface Destination {
  index: number
  discuss: boolean
}

interface ComicTurnOptions {
  turnRef: Ref<ComicTurn>
  page: number
  count: number
  single: boolean
  resolving: boolean
  seek: (index: number, discuss?: boolean) => void
  onWaiting: (index: number | null) => void
}

export function useComicTurn({ turnRef, page, count, single, resolving, seek, onWaiting }: ComicTurnOptions) {
  const track = useRef<HTMLDivElement>(null)
  const [requested, request] = useState<Destination | null>(null)
  const [moving, move] = useState<Destination | null>(null)
  const [failed, setFailed] = useState<number | null>(null)
  const [startIndex] = useState(() => Math.min(page, count - 1))
  const motion = useMotionMode()
  const [viewport, carousel] = useEmblaCarousel({
    active: single, startIndex, align: 'start', loop: false, duration: 0, watchFocus: false, watchDrag: false,
  })
  const target = moving?.index ?? page
  const controller = useRef<ComicTurn>(null)
  useImperativeHandle(controller, () => {
    function go(index: number, discuss = false) {
      if (index < 0 || index >= count) return
      if (!single) { if (index !== page || discuss) seek(index, discuss); return }
      if (index === target) {
        request(null)
        if (!moving && discuss) seek(index, true)
      } else if (index !== requested?.index || discuss !== requested.discuss) request({ index, discuss })
    }
    return {
      go,
      step(direction) {
        if (!single) return false
        const index = (requested?.index ?? target) + direction
        if (index < 0 || index >= count) return !!requested || !!moving
        go(index)
        return true
      },
    }
  }, [count, single, seek, target, moving, requested, page])
  useImperativeHandle(turnRef, () => controller.current!)

  useLayoutEffect(() => {
    if (!requested || moving || !carousel || resolving) return
    const image = track.current?.children[requested.index]?.querySelector('img')
    if (!image) return
    let cancelled = false
    const timer = window.setTimeout(() => onWaiting(requested.index), motionTokens.loading.indicatorMs)
    void image.decode().then(() => {
      if (cancelled) return
      if (!image.naturalWidth) throw new Error('Empty page')
      setFailed(null)
      move(requested)
      request(null)
    }).catch(() => {
      if (cancelled) return
      setFailed(requested.index)
      request(null)
      toast.error(`第 ${requested.index + 1} 页加载失败，已保留当前页`, {
        id: 'comic-turn',
        action: { label: '重试', onClick: () => controller.current?.go(requested.index, requested.discuss) },
      })
    })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      onWaiting(null)
    }
  }, [requested, moving, carousel, resolving, onWaiting, track])

  useLayoutEffect(() => {
    const container = track.current
    const slide = container?.children[target]
    if (!single || !container || !slide) return
    const resize = () => {
      const height = slide.getBoundingClientRect().height
      if (height > 0) container.style.height = `${height}px`
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(slide)
    return () => observer.disconnect()
  }, [single, target, track])

  useLayoutEffect(() => {
    if (!single || !carousel || resolving) return
    if (!moving) {
      if (carousel.selectedScrollSnap() !== page) carousel.scrollTo(page, true)
      return
    }
    const container = track.current
    const previous = container?.children[page] as HTMLElement | undefined
    const animate = motion === 'full' && !document.hidden
    const finish = () => {
      seek(target, moving.discuss)
      move(null)
    }
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: animate ? 'smooth' : 'instant' })
    carousel.scrollTo(target, true)
    if (!animate || !container || !previous) {
      finish()
      return
    }
    const shift = (target - page) * 100
    const adjacent = Math.abs(target - page) === 1
    const layer = adjacent ? container : previous
    const animation = animateOwned(layer, 'comic-turn', adjacent ? [
      { translate: `${shift}%` },
      { translate: '0%' },
    ] : [
      { translate: `${shift}%`, opacity: 1, zIndex: 1 },
      { translate: `${shift - Math.sign(shift) * 12}%`, opacity: 0, zIndex: 1 },
    ], { duration: adjacent ? motionTokens.duration.flight * 1000 : motionTokens.loading.replaceMs, easing: standardEase })
    animation.onfinish = finish
    return () => {
      animation.onfinish = null
      stopMotion(layer, 'comic-turn')
    }
  }, [carousel, single, page, seek, motion, resolving, moving, target, track])

  return {
    viewport, track,
    keepImage: (index: number, warm: boolean) => !single || index === page || index === target || index === requested?.index
      || (warm && index !== failed && Math.abs(index - page) === 1),
    swipe: (direction: number) => controller.current?.step(direction),
  }
}
