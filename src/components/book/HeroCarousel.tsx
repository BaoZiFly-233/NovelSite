import Autoplay from 'embla-carousel-autoplay'
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Pause, Play, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'
import { BookCover } from '@/components/common/BookCover'
import { coverArtwork } from '@/components/common/DefaultCover'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from '@/components/ui/carousel'
import { assetUrl } from '@/lib/api'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useMotionMode } from '@/lib/route-motion'
import { cn } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import type { Book, Promo } from '@/types'

const carouselHistory = new Map<string, { id: string; paused: boolean }>()

export function HeroCarousel({ hero }: { hero: Promo[] }) {
  const { key } = useLocation()
  const [saved] = useState(() => carouselHistory.get(key))
  const startIndex = Math.max(0, hero.findIndex(slide => slide.id === saved?.id))
  const books = useBooks()
  const auto = useMotionMode() === 'full'
  const suspended = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const [paused, setPaused] = useState(saved?.paused ?? false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [api, setApi] = useState<CarouselApi>()
  const [changed, setChanged] = useState(false)
  const [current, setCurrent] = useState(startIndex)
  const playing = auto && !paused && !suspended && !hovered && !focused && hero.length > 1
  const plugins = useMemo(() => [Autoplay({ delay: 6500, playOnInit: false, stopOnFocusIn: false })], [])

  useEffect(() => {
    if (!hero[current]) return
    carouselHistory.set(key, { id: hero[current].id, paused })
    if (carouselHistory.size > 32) carouselHistory.delete(carouselHistory.keys().next().value!)
  }, [key, current, hero, paused])

  useEffect(() => {
    if (!api) return
    const onSelect = () => setCurrent(api.selectedScrollSnap())
    const onChange = () => {
      setChanged(true)
      onSelect()
    }
    onSelect()
    api.on('select', onChange).on('reInit', onSelect)
    return () => { api.off('select', onChange).off('reInit', onSelect) }
  }, [api])

  useEffect(() => {
    if (!api || !playing) return
    const resume = () => api.plugins().autoplay.play()
    resume()
    api.on('reInit', resume).on('pointerUp', resume)
    return () => {
      api.off('reInit', resume).off('pointerUp', resume)
      api.plugins().autoplay?.stop()
    }
  }, [api, playing])

  return (
    <Carousel aria-label="首页推荐" setApi={setApi} plugins={plugins} opts={{ startIndex, loop: hero.length > 1, duration: auto ? 25 : 0 }}
      onPointerEnter={event => setHovered(event.pointerType === 'mouse')} onPointerLeave={() => setHovered(false)}
      onFocus={event => setFocused(event.target.matches(':focus-visible'))} onBlur={() => setFocused(false)}>
      <CarouselContent className="ml-0 [transform:translateX(var(--hero-start))]" style={{ '--hero-start': `${-100 * startIndex}%` } as React.CSSProperties}>
        {hero.map((promo, index) => (
          <CarouselItem key={promo.id} data-cover-area={`hero-${promo.id}`} data-hero-enter={changed && index === current ? '' : undefined} className="pl-0" inert={index !== current}>
            <HeroSlide promo={promo} first={index === startIndex} book={books.find(book => book.id === promo.bookId)} />
          </CarouselItem>
        ))}
      </CarouselContent>
      {hero.length > 1 && <div className="hero-controls absolute right-2 bottom-2 flex max-w-[95%] items-center px-1 text-white sm:right-4 sm:bottom-3 [&_button]:text-white [&_button:hover]:bg-white/15 [&_button:hover]:text-white">
        <div className="no-scrollbar flex overflow-x-auto">
          {hero.map((slide, index) => <button key={slide.id} aria-label={`第 ${index + 1} 张：${slide.title}`} aria-current={current === index}
            className="grid h-8 min-w-6 cursor-pointer place-items-center px-1" onClick={() => api?.scrollTo(index)}>
            <span className={cn('h-1.5 rounded-full transition-[width,opacity]', current === index ? 'w-5 bg-white' : 'w-1.5 bg-white/65')} />
          </button>)}
        </div>
        {auto && <Button variant="ghost" size="icon-sm" onClick={() => setPaused(!paused)} aria-label={paused ? '继续轮播' : '暂停轮播'}>
          {paused ? <Play /> : <Pause />}
        </Button>}
        <Button variant="ghost" size="icon-sm" onClick={() => api?.scrollPrev()} aria-label="上一张"><ChevronLeft /></Button>
        <Button variant="ghost" size="icon-sm" onClick={() => api?.scrollNext()} aria-label="下一张"><ChevronRight /></Button>
      </div>}
    </Carousel>
  )
}

function HeroSlide({ promo, first, book }: { promo: Promo; first: boolean; book?: Book }) {
  const [failedPoster, setFailedPoster] = useState<string>()
  const [failedCover, setFailedCover] = useState<string | null>()
  const poster = promo.image?.trim()
  const showPoster = poster && poster !== failedPoster
  const cover = book?.coverUrl && book.coverUrl !== failedCover ? assetUrl(book.coverUrl) : book && coverArtwork
  if (promo.id === 'library-intro') return (
    <Link to={promo.href} className="library-intro" data-hero-layout="intro">
      <img src="/hero/reading-1600.webp" srcSet="/hero/reading-800.webp 800w, /hero/reading-1600.webp 1600w"
        sizes="(max-width: 960px) 100vw, 800px" alt="" draggable={false} fetchPriority={first ? 'high' : 'low'} />
      <div className="hero-copy">
        <small><BookOpen size={16} />{promo.badge}</small>
        <h2>{promo.title.replace('，', '，\n')}</h2>
        <p>{promo.subtitle}</p>
        <span>{promo.cta}<ArrowRight size={16} /></span>
      </div>
    </Link>
  )
  return (
    <div data-book-card=""
      data-hero-layout={showPoster ? 'poster' : book ? 'cover' : 'text'}
      className={cn('group relative isolate flex items-center justify-center overflow-hidden text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        promo.kind === 'recruit' ? 'bg-[#843953]' : promo.kind === 'book' ? 'bg-[#094a50]' : 'bg-[#342962]')}>
      {showPoster ? (
        <Link to={promo.href} data-promo-id={promo.id} className="size-full" aria-label={`${promo.title} · ${promo.subtitle} · ${promo.cta}`}>
          <img src={assetUrl(poster)} alt={promo.title} draggable={false} fetchPriority={first ? 'high' : 'low'}
            className="size-full object-cover" onError={() => setFailedPoster(poster)} />
        </Link>
      ) : (
        <>
          <img src={cover ?? '/hero/shore.jpg'} alt="" draggable={false} loading={first ? 'eager' : 'lazy'} decoding="async" className="absolute inset-0 -z-10 size-full object-cover object-[center_45%] opacity-70 [mask-image:linear-gradient(100deg,transparent_8%,#0002_32%,black_86%)]" />
          <div className="hero-feature flex w-full items-center justify-between gap-3 px-4 pb-8 sm:px-[7%]">
            <Link to={promo.href} data-promo-id={promo.id} aria-label={`${promo.title} · ${promo.subtitle} · ${promo.cta}`}
              className="hero-copy min-w-0 max-w-2xl [overflow-wrap:anywhere] after:absolute after:inset-0">
              <div className="flex items-center gap-2 text-xs">
                <Badge variant="outline" className="max-w-32 truncate border-white/40 bg-black/15 text-white">{promo.badge}</Badge>
                {book && <span className="truncate">{book.author}</span>}
              </div>
              <h2 className="mt-2 line-clamp-2 text-xl leading-tight font-bold sm:text-3xl lg:text-4xl">{promo.title}</h2>
              <p className="mt-2 line-clamp-2 text-sm sm:text-base">{promo.subtitle}</p>
              {promo.desc && <p className="mt-1 hidden text-sm sm:line-clamp-1">{promo.desc}</p>}
              <div className="mt-3 flex items-center gap-2 sm:mt-5">
                <span className="hero-cta">{promo.cta}<ArrowRight size={16} /></span>
                {book && <span className="hidden items-center gap-1 text-sm sm:flex"><BookOpen className="size-4" />{book.category}
                  {book.rating > 0 && <><Star className="ml-2 size-4 fill-amber-300 text-amber-300" />{book.rating.toFixed(1)}</>}
                </span>}
              </div>
            </Link>
            {book && <div className="relative w-[26%] max-w-[5.8rem] shrink-0 sm:mr-[4%] sm:max-w-[8rem] xl:max-w-[9.5rem]">
              <BookCover book={book} fluid zoom priority={first} onImageError={() => setFailedCover(book.coverUrl)} className="shadow-xl" />
            </div>}
          </div>
        </>
      )}
    </div>
  )
}
