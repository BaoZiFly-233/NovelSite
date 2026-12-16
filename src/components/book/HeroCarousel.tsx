import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

import { Carousel, CarouselItem } from '@/components/ui/material-carousel'
import { IconButton } from '@/components/ui/icon-button'
import { MaterialRipple } from '@/components/ui/material-ripple'
import { BookCover } from '@/components/common/BookCover'
import { assetUrl } from '@/lib/api'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useMotionMode } from '@/lib/route-motion'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens } from '@/motion/tokens'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import type { Book, Promo } from '@/types'
import { homeThemes } from '../../../shared/contracts/site'
import './hero.css'

const carouselHistory = new Map<string, { id: string; paused: boolean }>()

function clampIndex(value: number, last: number) {
  return Math.max(0, Math.min(last, value))
}

export function HeroCarousel({ hero, autoplay = true }: { hero: Promo[]; autoplay?: boolean }) {
  const { key } = useLocation()
  const theme = useContentSnapshot()?.display?.theme ?? 'coast'
  const [saved] = useState(() => carouselHistory.get(key))
  const books = useBooks()
  const motionEnabled = useMotionMode() === 'full'
  const suspended = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const root = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const targets = useRef<number[]>([])
  const frame = useRef(0)
  const serial = useRef(0)
  const travelling = useRef(false)
  const waitForTravel = useRef<(() => void) | null>(null)
  const clock = useRef<Animation | null>(null)
  const goRef = useRef<((index: number) => void) | undefined>(undefined)
  const [selected, setSelected] = useState(() => Math.max(0, hero.findIndex(slide => slide.id === saved?.id)))
  const selectedRef = useRef(selected)
  const [revision, setRevision] = useState(0)
  const [paused, setPaused] = useState(saved?.paused ?? false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [visible, setVisible] = useState(true)
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden)
  const [isTravelling, setIsTravelling] = useState(false)

  const auto = motionEnabled && autoplay && hero.length > 1
  const playing = auto && !paused && !suspended && !hovered && !focused && !dragging && !isTravelling && visible && !hidden
  const playingRef = useRef(playing)
  const decorPaused = paused || suspended || !visible || hidden

  const select = useCallback((index: number) => {
    selectedRef.current = index
    setSelected(previous => previous === index ? previous : index)
  }, [])

  const measure = useCallback(() => {
    const element = track.current
    if (!element) return
    const slots = Array.from(element.querySelectorAll<HTMLElement>(':scope > [data-carousel-slot]'))
    const elementRect = element.getBoundingClientRect()
    const padding = parseFloat(getComputedStyle(element).scrollPaddingLeft) || 0
    const max = Math.max(0, element.scrollWidth - element.clientWidth)
    targets.current = slots.map(slot => {
      const margin = parseFloat(getComputedStyle(slot).scrollMarginInlineStart) || 0
      const contentLeft = slot.getBoundingClientRect().left - elementRect.left + element.scrollLeft
      return clampIndex(Math.round(contentLeft - margin - padding), max)
    })
  }, [])

  const align = useCallback((behavior: ScrollBehavior = 'instant') => {
    const element = track.current
    if (!element) return
    measure()
    const index = clampIndex(selectedRef.current, Math.max(0, hero.length - 1))
    const left = targets.current[index]
    if (left != null && Math.abs(element.scrollLeft - left) > 0.5) element.scrollTo({ left, behavior })
  }, [hero.length, measure])

  useLayoutEffect(() => {
    serial.current += 1
    waitForTravel.current?.()
    waitForTravel.current = null
    travelling.current = false
    setIsTravelling(false)
    align('instant')
    const first = requestAnimationFrame(() => align('instant'))
    let resizeFrame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame)
      resizeFrame = requestAnimationFrame(() => {
        if (!travelling.current && !track.current?.hasAttribute('data-dragging')) align('instant')
      })
    })
    if (track.current) observer.observe(track.current)
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(resizeFrame)
      observer.disconnect()
    }
  }, [align, hero.length, key])

  useLayoutEffect(() => {
    const id = hero[selected]?.id
    if (!id) return
    carouselHistory.set(key, { id, paused })
    if (carouselHistory.size > 32) carouselHistory.delete(carouselHistory.keys().next().value!)
  }, [key, selected, hero, paused])

  const cancelClock = useCallback(() => {
    const indicator = root.current?.querySelector<HTMLElement>('.hero-progress [aria-current=true] i, .hero-progress [aria-current] i')
    if (indicator) stopMotion(indicator, 'autoplay')
    if (clock.current) clock.current.onfinish = null
    clock.current = null
  }, [])

  const onAdvance = useCallback((index: number) => {
    goRef.current?.(index + 1)
  }, [])

  useLayoutEffect(() => {
    const indicator = root.current?.querySelector<HTMLElement>(`.hero-progress [data-hero-index="${selectedRef.current}"] i`)
    if (!indicator || !auto) return
    const animation = animateOwned(indicator, 'autoplay', [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: motionTokens.carousel.intervalMs,
      easing: 'linear',
      fill: 'both',
    })
    animation.onfinish = () => {
      if (playingRef.current) onAdvance(selectedRef.current)
    }
    clock.current = animation
    if (playingRef.current) animation.play()
    else animation.pause()
    return () => {
      animation.onfinish = null
      animation.cancel()
      stopMotion(indicator, 'autoplay')
      if (clock.current === animation) clock.current = null
    }
  }, [auto, selected, revision, onAdvance])

  useLayoutEffect(() => {
    playingRef.current = playing
    if (playing) clock.current?.play()
    else clock.current?.pause()
  }, [playing])

  const onScroll = useCallback(() => {
    if (frame.current || travelling.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      if (travelling.current) return
      const element = track.current
      const positions = targets.current
      if (!element || !positions.length) return
      let nearest = 0
      let distance = Infinity
      for (let index = 0; index < positions.length; index++) {
        const next = Math.abs(positions[index]! - element.scrollLeft)
        if (next < distance) {
          distance = next
          nearest = index
        }
      }
      nearest = clampIndex(nearest, Math.max(0, hero.length - 1))
      if (nearest !== selectedRef.current) select(nearest)
    })
  }, [hero.length, select])

  const go = useCallback((requested: number) => {
    const count = hero.length
    const element = track.current
    if (!element || !count) return
    measure()
    const positions = targets.current
    if (!positions.length) return
    serial.current += 1
    const token = serial.current
    waitForTravel.current?.()
    waitForTravel.current = null
    travelling.current = false
    setIsTravelling(false)
    cancelClock()
    setRevision(value => value + 1)
    const target = ((requested % count) + count) % count
    const left = positions[target]!
    if (!motionEnabled || Math.abs(element.scrollLeft - left) < 1) {
      element.scrollTo({ left, behavior: 'instant' })
      select(target)
      return
    }
    travelling.current = true
    setIsTravelling(true)
    select(target)
    element.scrollTo({ left, behavior: 'smooth' })
    let finished = false
    const settle = () => {
      if (finished) return
      finished = true
      element.removeEventListener('scrollend', settle)
      clearTimeout(timeout)
      if (token !== serial.current) return
      travelling.current = false
      waitForTravel.current = null
      setIsTravelling(false)
      select(target)
    }
    const timeout = window.setTimeout(settle, motionTokens.carousel.scrollTimeoutMs)
    element.addEventListener('scrollend', settle, { once: true })
    waitForTravel.current = () => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      element.removeEventListener('scrollend', settle)
      travelling.current = false
    }
  }, [cancelClock, hero.length, measure, motionEnabled, select])

  useEffect(() => { goRef.current = go }, [go])

  const interrupt = useCallback(() => {
    serial.current += 1
    waitForTravel.current?.()
    waitForTravel.current = null
    travelling.current = false
    setIsTravelling(false)
    cancelClock()
    setRevision(value => value + 1)
  }, [cancelClock])

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.15 })
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  useEffect(() => {
    if (!dragging) return
    const stop = () => {
      if (!track.current?.hasAttribute('data-dragging')) setDragging(false)
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [dragging])

  useEffect(() => () => {
    serial.current += 1
    if (frame.current) cancelAnimationFrame(frame.current)
    waitForTravel.current?.()
    waitForTravel.current = null
    travelling.current = false
    if (clock.current) clock.current.onfinish = null
    clock.current?.cancel()
    clock.current = null
  }, [])

  if (!hero.length) return null

  return <div ref={root} data-slot="carousel" data-variant="full-screen" data-paused={decorPaused}
    className="hero-shell" aria-label="首页推荐" role="region"
    onPointerEnter={event => setHovered(event.pointerType === 'mouse')} onPointerLeave={() => setHovered(false)}
    onFocus={event => { if (event.currentTarget.contains(event.target as Node)) setFocused(event.target.matches(':focus-visible')) }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false) }}
    onKeyDown={event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if ((event.target as HTMLElement).closest('.hero-controls')) return
      event.preventDefault()
      go(selectedRef.current + (event.key === 'ArrowLeft' ? -1 : 1))
    }}>
    <Carousel
      ref={track}
      variant="hero"
      itemHeight={392}
      spacing={12}
      aria-label="推荐内容"
      className="hero-track hero-md3e"
      onScroll={onScroll}
      data-travelling={isTravelling || undefined}
      onPointerDown={() => { interrupt(); setDragging(true) }}
    >
      {hero.map((promo, index) => {
        const book = books.find(entry => entry.id === promo.bookId)
        const layout = promo.id === 'library-intro' ? 'intro' : promo.image?.trim() ? 'poster' : book ? 'cover' : 'text'
        return <CarouselItem
          key={promo.id}
          className="hero-slide"
          data-promo-id={promo.id}
          data-hero-layout={layout}
          data-cover-area={`hero-${promo.id}`}
          data-active={selected === index}
        >
          <HeroSlide promo={promo} active={selected === index} book={book} theme={theme} layout={layout as HeroLayout} />
        </CarouselItem>
      })}
    </Carousel>
    {hero.length > 1 && <div className="hero-controls" role="group" aria-label="推荐轮播控制">
      <div className="hero-progress no-scrollbar">
        {hero.map((slide, index) => <button key={slide.id} type="button" data-hero-index={index} aria-label={`第 ${index + 1} 张：${slide.title}`} aria-current={selected === index}
          title={slide.title} onClick={() => go(index)}><span><i /></span></button>)}
      </div>
      <div className="hero-actions">
        {auto && <IconButton onClick={() => setPaused(!paused)} label={paused ? '继续轮播' : '暂停轮播'} icon={paused ? <Play /> : <Pause />} />}
        <IconButton onClick={() => go(selectedRef.current - 1)} label="上一张" icon={<ChevronLeft />} />
        <IconButton onClick={() => go(selectedRef.current + 1)} label="下一张" icon={<ChevronRight />} />
      </div>
    </div>}
  </div>
}

type HeroLayout = 'intro' | 'poster' | 'cover' | 'text'

interface HeroSlideProps {
  promo: Promo
  active: boolean
  book?: Book
  theme: string
  layout: HeroLayout
}

function HeroSlide({ promo, active, book, theme, layout }: HeroSlideProps) {
  const [failedPoster, setFailedPoster] = useState<string>()
  const poster = promo.image?.trim()
  const usablePoster = layout === 'poster' && poster && poster !== failedPoster ? poster : undefined
  const resolved: HeroLayout = layout === 'poster' && !usablePoster ? (book ? 'cover' : 'text') : layout
  const badge = layout === 'intro' && theme !== 'coast' ? `海风团 · ${homeThemes[theme as keyof typeof homeThemes]}` : promo.badge || '海风推荐'
  const scene = resolved === 'intro'
    ? { src: '/hero/reading-1600.webp', srcSet: '/hero/reading-800.webp 800w, /hero/reading-1600.webp 1600w', sizes: '(max-width: 960px) 100vw, 900px' }
    : usablePoster
      ? { src: assetUrl(usablePoster), srcSet: undefined, sizes: undefined }
      : { src: '/hero/shore.jpg', srcSet: undefined, sizes: undefined }

  return <Link to={promo.href} className="hero-link" aria-label={`${promo.title} · ${promo.cta}`} draggable={false}>
    <div className="hero-card" data-layout={resolved} data-active={active}>
      {resolved === 'cover' && book?.coverUrl && <img className="hero-ambient" src={assetUrl(book.coverUrl)} alt="" draggable={false} aria-hidden="true" />}
      <img className="hero-media" src={scene.src} srcSet={scene.srcSet} sizes={scene.sizes} alt={resolved === 'poster' ? promo.title : ''} draggable={false}
        fetchPriority={active ? 'high' : 'low'} onError={usablePoster ? () => setFailedPoster(usablePoster) : undefined} />
      <span className="hero-scrim" aria-hidden="true" />
      <span className="hero-halo" aria-hidden="true" />
      {resolved === 'poster' ? <div className="hero-body hero-body-poster">
        <div className="hero-copy hero-copy-poster">
          <span className="hero-cta hero-cta-poster">{promo.cta}<ArrowRight size={17} /></span>
        </div>
      </div> : <div className="hero-body">
        <div className="hero-copy">
          <span className="hero-eyebrow"><span className="hero-eyebrow-mark"><BookOpen size={14} /></span>{badge}</span>
          <h2 data-long={promo.title.length > 12}>{promo.title}</h2>
          {book && <div className="hero-byline">{book.author}{book.category && String(book.category) !== '未分类' && ` · ${book.category}`}</div>}
          <p>{promo.subtitle || promo.desc}</p>
          <span className="hero-cta">{promo.cta}<ArrowRight size={17} /></span>
        </div>
        {resolved === 'cover' && book && <div className="hero-art" aria-hidden="true">
          <div className="hero-jacket"><BookCover book={book} fluid priority={active} /></div>
        </div>}
      </div>}
      <span className="hero-sheen" aria-hidden="true" />
      <MaterialRipple />
    </div>
  </Link>
}
