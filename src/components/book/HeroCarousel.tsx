import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { lazy, Suspense, useLayoutEffect, useState } from 'react'
import { useLocation } from 'react-router'

import { ExpressiveCarousel } from '@/components/ui/expressive-carousel'
import { BookCover } from '@/components/common/BookCover'
import { IconButton } from '@/components/ui/icon-button'
import { assetUrl } from '@/lib/api'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useMotionMode } from '@/lib/route-motion'
import { useCarouselMotion } from '@/motion/use-carousel-motion'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import type { Book, Promo } from '@/types'
import { homeThemes } from '../../../shared/contracts/site'
import './hero.css'

const carouselHistory = new Map<string, { id: string; paused: boolean }>()
const HeroEffects = lazy(() => import('@/motion/hero-effects'))

export function HeroCarousel({ hero, autoplay = true }: { hero: Promo[]; autoplay?: boolean }) {
  const { key } = useLocation()
  const [saved] = useState(() => carouselHistory.get(key))
  const books = useBooks()
  const motionEnabled = useMotionMode() === 'full'
  const suspended = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const carousel = useCarouselMotion({
    count: hero.length,
    initialIndex: Math.max(0, hero.findIndex(slide => slide.id === saved?.id)),
    initialPaused: saved?.paused ?? false,
    autoplay,
    motionEnabled,
    suspended,
  })
  const { selected } = carousel

  useLayoutEffect(() => {
    const id = hero[selected]?.id
    if (!id) return
    carouselHistory.set(key, { id, paused: carousel.isPaused })
    if (carouselHistory.size > 32) carouselHistory.delete(carouselHistory.keys().next().value!)
  }, [key, selected, hero, carousel.isPaused])

  if (!hero.length) return null
  return <div data-slot="carousel" data-variant="full-screen" data-paused={carousel.decorPaused} aria-label="首页推荐" role="region"
    onPointerEnter={carousel.onPointerEnter} onPointerLeave={carousel.onPointerLeave}
    onFocus={carousel.onFocus} onBlur={carousel.onBlur} onKeyDown={carousel.onKeyDown}>
    <ExpressiveCarousel ref={carousel.track} className="hero-track no-scrollbar" aria-label="推荐内容"
      data-travelling={carousel.travelling || undefined}
      onPointerDown={carousel.onPointerDown}
      onSettle={carousel.settleDrag} onWheel={carousel.cancelTravel}>
      {hero.map((promo, index) => <div key={promo.id} data-slot="carousel-item" role="group" aria-label={`第 ${index + 1} 张，共 ${hero.length} 张`} data-cover-area={`hero-${promo.id}`} data-active={selected === index}>
        <HeroSlide promo={promo} active={index === selected} book={books.find(book => book.id === promo.bookId)} />
      </div>)}
    </ExpressiveCarousel>
    {motionEnabled && <Suspense fallback={null}><HeroEffects track={carousel.track} count={hero.length} /></Suspense>}
    {hero.length > 1 && <div className="hero-controls" role="group" aria-label="推荐轮播控制">
      <div className="hero-progress no-scrollbar">
        {hero.map((slide, index) => <button key={slide.id} data-hero-index={index} aria-label={`第 ${index + 1} 张：${slide.title}`} aria-current={selected === index}
          title={slide.title} onClick={() => carousel.go(index)}><span><i /></span></button>)}
      </div>
      {carousel.playing && <IconButton onClick={() => carousel.setPaused(!carousel.isPaused)} label={carousel.isPaused ? '继续轮播' : '暂停轮播'} icon={carousel.isPaused ? <Play /> : <Pause />} />}
      <IconButton onClick={() => carousel.go(selected - 1)} label="上一张" icon={<ChevronLeft />} />
      <IconButton onClick={() => carousel.go(selected + 1)} label="下一张" icon={<ChevronRight />} />
    </div>}
  </div>
}

interface HeroSlideProps {
  promo: Promo
  active: boolean
  book?: Book
}

function HeroSlide({ promo, active, book }: HeroSlideProps) {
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
