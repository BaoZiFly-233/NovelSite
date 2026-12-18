import useEmblaCarousel from 'embla-carousel-react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { IconButton } from '@/components/ui/icon-button'
import { useContentSnapshot } from '@/lib/content-context'
import { useSwipeIntent } from '@/hooks/use-swipe-intent'
import { canPrefetch } from '@/lib/preload'
import { useMotionMode } from '@/lib/route-motion'
import { animateOwned, stopMotion } from '@/motion/session'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import type { Promo } from '@/types'
import { defaultHero } from '../../../shared/contracts/hero'
import { HeroSlide, layoutOf, slideContent } from './HeroSlide'

const history = new Map<string, { id: string; paused: boolean }>()

function distance(left: number, right: number, count: number) {
  const gap = Math.abs(left - right)
  return Math.min(gap, count - gap)
}

function inPath(index: number, from: number, to: number, count: number) {
  return distance(index, from, count) + distance(index, to, count) === distance(from, to, count)
}

function canDrag(api: ReturnType<typeof useEmblaCarousel>[1]) {
  if (!api) return false
  const nodes = api.slideNodes()
  return nodes.every((node, index) => distance(index, api.selectedScrollSnap(), nodes.length) !== 1
    || (node.hasAttribute('data-media') && [...node.querySelectorAll('img')].every(image => image.complete && image.naturalWidth)))
}

export function HeroCarousel({ hero, autoplay = true, secondary }: { hero: Promo[]; autoplay?: boolean; secondary?: boolean }) {
  const key = useLocation().key + (secondary ? ':secondary' : '')
  const display = useContentSnapshot()?.display
  const config = display?.hero ?? defaultHero
  const books = useBooks()
  const slides = hero.map(slide => slide.design ? slideContent(slide.design, books) : slide)
  const motion = useMotionMode() === 'full'
  const suspended = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const [saved] = useState(() => history.get(key))
  const startIndex = Math.max(0, hero.findIndex(slide => slide.id === saved?.id))
  const [viewport, api] = useEmblaCarousel({ startIndex, loop: true, duration: motion ? 24 : 0, active: hero.length > 1, watchFocus: false, watchDrag: canDrag })
  const root = useRef<HTMLDivElement>(null)
  const serial = useRef(0)
  const clock = useRef<Animation | null>(null)
  const [selected, setSelected] = useState(startIndex)
  const [settled, setSettled] = useState(startIndex)
  const [requested, request] = useState<number | null>(null)
  const target = requested ?? selected
  const [paused, setPaused] = useState(saved?.paused ?? false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [visible, setVisible] = useState(false)
  const [moving, setMoving] = useState(false)
  const [warm, setWarm] = useState(false)
  useEffect(() => {
    if (warm || !visible || hero.length < 2 || !canPrefetch()) return
    const ready = () => { if (canPrefetch()) setWarm(true) }
    if (document.readyState === 'complete') ready()
    else window.addEventListener('load', ready, { once: true })
    return () => window.removeEventListener('load', ready)
  }, [warm, visible, hero.length])
  const [revision, setRevision] = useState(0)
  const auto = motion && autoplay && hero.length > 1
  const playing = auto && visible && !paused && !hovered && !focused && !suspended && !moving && requested === null
  const invalidate = useCallback(() => {
    serial.current++
    request(null)
    clock.current?.cancel()
    setRevision(value => value + 1)
  }, [])
  const go = useCallback((index: number) => {
    if (!api) return
    invalidate()
    const next = (index + hero.length) % hero.length
    if (next !== api.selectedScrollSnap()) request(next)
  }, [api, hero.length, invalidate])
  const swipe = useSwipeIntent(() => hero.length > 1 && !canDrag(api), direction => go(target + direction))

  useLayoutEffect(() => {
    if (!api || requested === null) return
    let cancelled = false
    const nodes = api.slideNodes()
    const images = nodes.flatMap((node, index) => index !== selected && inPath(index, selected, requested, nodes.length)
      ? [...node.querySelectorAll('img')] : [])
    void Promise.allSettled(images.map(image => image.decode())).then(() => {
      if (cancelled) return
      request(null)
      setMoving(motion)
      api.scrollTo(requested, !motion)
      if (!motion) setSettled(requested)
    })
    return () => { cancelled = true }
  }, [api, requested, selected, motion])

  useLayoutEffect(() => {
    if (!api) return
    const update = () => setSelected(api.selectedScrollSnap())
    const start = () => setMoving(true)
    const settle = () => { update(); setSettled(api.selectedScrollSnap()); setMoving(false) }
    settle()
    api.on('select', update).on('pointerDown', invalidate).on('scroll', start).on('settle', settle).on('reInit', settle)
    return () => { api.off('select', update).off('pointerDown', invalidate).off('scroll', start).off('settle', settle).off('reInit', settle) }
  }, [api, invalidate])

  useLayoutEffect(() => {
    const id = hero[selected]?.id
    if (!id) return
    history.set(key, { id, paused })
    if (history.size > 32) history.delete(history.keys().next().value!)
  }, [key, selected, hero, paused])

  useEffect(() => {
    if (!root.current) return
    let onScreen = false
    const update = () => setVisible(onScreen && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => { onScreen = entry.intersectionRatio >= 0.15; update() }, { threshold: 0.15 })
    observer.observe(root.current)
    document.addEventListener('visibilitychange', update)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', update) }
  }, [])

  useLayoutEffect(() => {
    const bar = root.current?.querySelector<HTMLElement>('.hero-progress [aria-current=true] i')
    if (!auto || !bar || !api || moving) return
    const token = ++serial.current
    const animation = animateOwned(bar, 'autoplay', [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: config.interval * 1000, easing: 'linear', fill: 'both',
    })
    clock.current = animation
    animation.onfinish = () => { if (serial.current === token) go(selected + 1) }
    return () => {
      animation.onfinish = null
      stopMotion(bar, 'autoplay')
      clock.current = null
    }
  }, [api, auto, config.interval, go, moving, revision, selected])

  useLayoutEffect(() => {
    if (playing) clock.current?.play()
    else clock.current?.pause()
  })

  if (!hero.length) return null
  return <div ref={root} className="hero-shell" aria-label={secondary ? '首页推荐第二组' : '首页推荐'} role="region" aria-roledescription="轮播"
    onPointerEnter={event => setHovered(event.pointerType === 'mouse')} onPointerLeave={() => setHovered(false)}
    onFocus={event => setFocused(event.target.matches(':focus-visible'))}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !api) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      if ((event.target as Element).closest('.hero-track')) root.current?.focus({ preventScroll: true })
      go(target + (event.key === 'ArrowLeft' ? -1 : 1))
    }} tabIndex={-1}>
    <div ref={viewport} className="hero-track" data-travelling={moving || undefined} aria-busy={requested !== null} {...swipe}>
      <div className="hero-strip">
        {slides.map((promo, index) => {
          const preparing = requested !== null && inPath(index, selected, requested, slides.length)
          const media = preparing || inPath(index, settled, selected, slides.length)
            || ((warm || moving) && distance(index, selected, slides.length) === 1)
          return <div className="hero-slide" key={promo.id} role="group" aria-label={`第 ${index + 1} 张，共 ${hero.length} 张`}
            inert={selected !== index} data-active={selected === index} data-media={media || undefined}
            data-cover-area={'hero-' + promo.id} data-hero-layout={layoutOf(promo)}>
            <HeroSlide promo={promo} books={books} priority={selected === index || preparing}
              theme={display?.theme} media={media} />
          </div>
        })}
      </div>
    </div>
    {hero.length > 1 && <div className="hero-controls" role="group" aria-label="推荐轮播控制">
      {auto && <IconButton onClick={() => setPaused(!paused)} label={paused ? '继续轮播' : '暂停轮播'} icon={paused ? <Play /> : <Pause />} />}
      <IconButton onClick={() => go(target - 1)} label="上一张" icon={<ChevronLeft />} />
      <div className="hero-progress" data-auto={auto && !paused}>
        {slides.map((slide, index) => <button key={slide.id} type="button" aria-label={`第 ${index + 1} 张：${slide.title}`} aria-current={selected === index}
          title={slide.title} onClick={() => go(index)}><span><i /></span></button>)}
      </div>
      <IconButton onClick={() => go(target + 1)} label="下一张" icon={<ChevronRight />} />
    </div>}
  </div>
}
