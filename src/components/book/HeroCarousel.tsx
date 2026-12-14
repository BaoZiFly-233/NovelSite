import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { ExpressiveCarousel } from '@/components/ui/expressive-carousel'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { BookCover } from '@/components/common/BookCover'
import { IconButton } from '@/components/ui/icon-button'
import { assetUrl } from '@/lib/api'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useMotionMode } from '@/lib/route-motion'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import type { Book, Promo } from '@/types'
import { homeThemes } from '../../../shared/contracts/site'
import './hero.css'

const carouselHistory = new Map<string, { id: string; paused: boolean }>()

function measureSlides(track: HTMLDivElement) {
  const targets = Array.from(track.querySelectorAll<HTMLElement>('[data-slot=carousel-item]'), slide => slide.offsetLeft)
  const last = targets.length - 1
  const span = last > 0 ? targets[last] / last : 1
  function paint(left: number) {
    const position = Math.max(0, Math.min(last, left / (span || 1)))
    const nearest = Math.round(position)
    track.parentElement?.style.setProperty('--page', String(Math.abs(left - targets[nearest]) < 1 ? nearest : position))
    return nearest
  }
  return { targets, paint }
}

export function HeroCarousel({ hero, autoplay = true }: { hero: Promo[]; autoplay?: boolean }) {
  const { key } = useLocation()
  const [saved] = useState(() => carouselHistory.get(key))
  const [current, setCurrent] = useState(() => Math.max(0, hero.findIndex(slide => slide.id === saved?.id)))
  const [paused, setPaused] = useState(saved?.paused ?? false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const track = useRef<HTMLDivElement>(null)
  const layout = useRef<ReturnType<typeof measureSlides> | null>(null)
  const frame = useRef<number | null>(null)
  const destination = useRef<number | null>(null)
  const selected = useRef(current)
  const books = useBooks()
  const motion = useMotionMode() === 'full'
  const suspended = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const auto = motion && autoplay && hero.length > 1
  const playing = auto && !paused && !suspended && !hovered && !focused && !dragging

  const stopTravel = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    destination.current = null
    track.current?.removeAttribute('data-travelling')
  }, [])

  useLayoutEffect(() => {
    const element = track.current
    if (!element) return
    function align() {
      if (!element) return
      stopTravel()
      layout.current = measureSlides(element)
      const index = Math.max(0, Math.min(selected.current, hero.length - 1))
      const left = layout.current.targets[index] ?? 0
      element.scrollTo({ left, behavior: 'instant' })
      layout.current.paint(left)
      if (selected.current !== index) setCurrent(index)
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(element)
    return () => { observer.disconnect(); stopTravel() }
  }, [hero, motion, stopTravel])

  const go = useCallback((index: number) => {
    const targets = layout.current?.targets
    const element = track.current
    if (!element || !targets?.length) return
    const target = (index + targets.length) % targets.length
    const start = element.scrollLeft
    const distance = targets[target] - start
    stopTravel()
    if (!motion || Math.abs(distance) < 1) {
      element.scrollTo({ left: targets[target], behavior: 'instant' })
      layout.current?.paint(targets[target])
      setCurrent(target)
      return
    }
    destination.current = target
    element.setAttribute('data-travelling', '')
    const duration = Math.min(760, 480 + Math.abs(distance) / element.clientWidth * 120)
    const started = performance.now()
    function advance(now: number) {
      if (!element) return
      const progress = Math.max(0, Math.min(1, (now - started) / duration))
      const eased = 1 - (1 - progress) ** 4 * (1 + 4 * progress)
      const left = start + distance * eased
      element.scrollTo({ left, behavior: 'instant' })
      layout.current?.paint(left)
      if (progress < 1) frame.current = requestAnimationFrame(advance)
      else {
        stopTravel()
        setCurrent(target)
      }
    }
    frame.current = requestAnimationFrame(advance)
  }, [motion, stopTravel])

  const step = (direction: number) => go((destination.current ?? current) + direction)

  function settleDrag(left: number, origin: number) {
    const span = layout.current?.targets[1]
    if (!span) return
    const start = Math.round(origin / span)
    const distance = left - start * span
    go(Math.abs(distance) > span * .24 ? start + Math.sign(distance) : start)
  }

  useLayoutEffect(() => {
    selected.current = current
    if (!hero[current]) return
    carouselHistory.set(key, { id: hero[current].id, paused })
    if (carouselHistory.size > 32) carouselHistory.delete(carouselHistory.keys().next().value!)
  }, [key, current, hero, paused])

  useLayoutEffect(() => {
    const indicator = track.current?.parentElement?.querySelector<HTMLElement>('.hero-progress [aria-current=true] i')
    if (!indicator || !auto) return
    const timer = indicator.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 5500, fill: 'forwards' })
    timer.onfinish = () => go(current + 1)
    return () => { timer.cancel() }
  }, [auto, current, go])

  useLayoutEffect(() => {
    const update = () => {
      const indicator = track.current?.parentElement?.querySelector('.hero-progress [aria-current=true] i')
      for (const animation of indicator?.getAnimations() ?? []) {
        if (playing && !document.hidden) animation.play()
        else animation.pause()
      }
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [playing, current, auto])

  useEffect(() => {
    if (!dragging) return
    const stop = () => {
      if (!track.current?.hasAttribute('data-dragging')) setDragging(false)
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => { window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop) }
  }, [dragging])

  if (!hero.length) return null
  return <div data-slot="carousel" data-variant="full-screen" data-paused={paused || suspended} aria-label="首页推荐" role="region"
    onPointerEnter={event => setHovered(event.pointerType === 'mouse')} onPointerLeave={() => setHovered(false)}
    onFocus={event => setFocused(event.target.matches(':focus-visible'))} onBlur={() => setFocused(false)}
    onKeyDown={event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    }}>
    <ExpressiveCarousel ref={track} className="hero-track no-scrollbar" aria-label="推荐内容"
      onPointerDown={() => { stopTravel(); setDragging(true) }}
      onSettle={settleDrag} onWheel={stopTravel} onScroll={event => {
        if (frame.current !== null || !layout.current) return
        const index = layout.current.paint(event.currentTarget.scrollLeft)
        if (selected.current !== index) setCurrent(index)
      }}>
      {hero.map((promo, index) => <div key={promo.id} data-slot="carousel-item" role="group" aria-label={`第 ${index + 1} 张，共 ${hero.length} 张`} data-cover-area={`hero-${promo.id}`} data-active={current === index}
        style={{ '--index': index } as React.CSSProperties}>
        <HeroSlide promo={promo} active={index === current} book={books.find(book => book.id === promo.bookId)} />
      </div>)}
    </ExpressiveCarousel>
    {hero.length > 1 && <div className="hero-controls" role="group" aria-label="推荐轮播控制">
      <div className="hero-progress no-scrollbar">
        {hero.map((slide, index) => <button key={slide.id} aria-label={`第 ${index + 1} 张：${slide.title}`} aria-current={current === index}
          style={{ '--index': index } as React.CSSProperties} title={slide.title} onClick={() => go(index)}><span><i /></span></button>)}
      </div>
      {auto && <IconButton onClick={() => setPaused(!paused)} label={paused ? '继续轮播' : '暂停轮播'} icon={paused ? <Play /> : <Pause />} />}
      <IconButton onClick={() => step(-1)} label="上一张" icon={<ChevronLeft />} />
      <IconButton onClick={() => step(1)} label="下一张" icon={<ChevronRight />} />
    </div>}
  </div>
}

function HeroSlide({ promo, active, book }: { promo: Promo; active: boolean; book?: Book }) {
  const theme = useContentSnapshot()?.display?.theme ?? 'coast'
  const [failedPoster, setFailedPoster] = useState<string>()
  const poster = promo.image?.trim()
  const intro = promo.id === 'library-intro'
  const layout = intro ? 'intro' : poster && poster !== failedPoster ? 'poster' : book ? 'cover' : 'text'
  const badge = intro && theme !== 'coast' ? `海风团 · ${homeThemes[theme]}` : promo.badge
  return <Link to={promo.href} data-promo-id={promo.id} data-hero-layout={layout} inert={!active}
    aria-label={`${promo.title} · ${promo.cta}`} draggable={false}>
    {layout === 'poster' && poster ? <img className="hero-scene" src={assetUrl(poster)} alt={promo.title} draggable={false}
      fetchPriority={active ? 'high' : 'low'} onError={() => setFailedPoster(poster)} /> : <>
      {intro ? <img className="hero-scene" src="/hero/reading-1600.webp" srcSet="/hero/reading-800.webp 800w, /hero/reading-1600.webp 1600w"
        sizes="(max-width: 960px) 100vw, 800px" alt="" draggable={false} fetchPriority={active ? 'high' : 'low'} /> :
        <img className="hero-scene" src="/hero/shore.jpg" alt="" draggable={false} />}
      {intro && <div className="hero-petals" aria-hidden="true"><i /><i /><i /><i /></div>}
      {book && <div className="hero-jacket"><BookCover book={book} fluid priority={active} /></div>}
      <div className="hero-copy">
        <small><BookOpen size={16} />{badge}</small>
        <h2 data-long={promo.title.length > 12}>{promo.title}</h2>
        {book && <div className="hero-byline">{book.author}{book.category && String(book.category) !== '未分类' && ` · ${book.category}`}</div>}
        <p>{promo.subtitle || promo.desc}</p>
        <span className="hero-cta">{promo.cta}<ArrowRight size={16} /></span>
      </div>
    </>}
  </Link>
}
