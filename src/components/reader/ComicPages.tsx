import { Images, MessageCircle } from 'lucide-react'
import useEmblaCarousel from 'embla-carousel-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { assetUrl } from '@/lib/api'
import { useMotionMode } from '@/lib/route-motion'
import { useReaderService } from '@/services/reader.service'
import type { ParaStat } from '@/services/social.service'
import type { Chapter } from '@/types'

interface PageControls {
  chapter: Chapter
  page: number
  seek: (index: number) => void
}

export function ComicNavigator({ chapter, page, seek }: PageControls) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const pages = chapter.illustrations!
  const highlighted = preview ?? page
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => strip.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [highlighted, open])
  return <Popover open={open} onOpenChange={value => { setOpen(value); setPreview(null) }}>
    <PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="缩略图" title="缩略图"><Images /></Button></PopoverTrigger>
    <PopoverContent align="end" className="reader-root w-[min(24rem,calc(100vw-24px))] space-y-3" aria-label="浏览画页">
      <div className="flex items-center justify-between text-sm"><strong>本话画页</strong><span className="tabular-nums" aria-live="polite">{highlighted + 1} / {pages.length}</span></div>
      <div className="flex gap-2 overflow-x-auto pb-1" ref={strip}>
        {pages.map((image, index) => <button key={index} aria-label={`跳至第 ${index + 1} 页`} aria-current={index === highlighted ? 'page' : undefined}
          className="w-20 shrink-0 rounded-xl border-2 border-transparent p-1 text-xs transition-colors hover:bg-muted aria-[current]:border-primary aria-[current]:text-primary"
          onClick={() => { seek(index); setOpen(false) }}>
          <img loading="lazy" src={assetUrl(image.url)} alt="" className="mb-1 aspect-[4/3] w-full rounded-lg object-cover" />{index + 1}
        </button>)}
      </div>
      {pages.length > 1 && <Slider label="漫画页码" min={1} max={pages.length} value={page + 1}
        onPreview={value => setPreview(value === null ? null : value - 1)} onValueChange={value => seek(value - 1)} />}
    </PopoverContent>
  </Popover>
}

interface ComicPagesProps extends PageControls {
  stats: Record<number, ParaStat>
  active: number | null
  quiet: boolean
  onSelect: (index: number) => void
  openGallery: (trigger: HTMLButtonElement) => void
}

export function ComicPages({ chapter, page, seek, stats, active, quiet, onSelect, openGallery }: ComicPagesProps) {
  const { comicMode, comicFit, showParaCount } = useReaderService(state => state.settings)
  const single = comicMode === 'single'
  const track = useRef<HTMLDivElement>(null)
  const [startIndex] = useState(() => Math.min(page, chapter.illustrations!.length - 1))
  const motion = useMotionMode()
  const [viewport, carousel] = useEmblaCarousel({
    active: single, startIndex, align: 'start', loop: false, duration: motion === 'full' ? 22 : 0,
    watchFocus: false, watchDrag: comicFit !== 'original',
  })
  useLayoutEffect(() => {
    const container = track.current
    if (!single || !container) return
    const slide = container.children[page]
    if (!slide) return
    const resize = () => {
      const height = slide.getBoundingClientRect().height
      if (height > 0) container.style.height = `${height}px`
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(slide)
    return () => observer.disconnect()
  }, [single, page])
  useLayoutEffect(() => {
    if (!single || !carousel) return
    const current = carousel.selectedScrollSnap()
    if (current !== page) carousel.scrollTo(page, motion !== 'full' || Math.abs(current - page) > 1)
    const selected = () => {
      const index = carousel.selectedScrollSnap()
      if (index !== page) seek(index)
    }
    carousel.on('select', selected)
    return () => { carousel.off('select', selected) }
  }, [carousel, single, page, seek, motion])

  return <div className="comic-pages" data-reading-body data-mode={comicMode} data-fit={comicFit} ref={viewport}>
    <div className="comic-track" ref={track}>
    {chapter.illustrations!.map((image, index) => <figure key={index} inert={single && index !== page} data-para={index}>
      <div className="comic-image">
        <button type="button" className="reader-illustration block w-full cursor-zoom-in" aria-haspopup="dialog" aria-label={`放大第 ${index + 1} 页`} onClick={event => openGallery(event.currentTarget)}>
          <img src={assetUrl(image.url)} alt={image.caption || `${chapter.title} · 第 ${index + 1} 页`} width={image.width} height={image.height}
            draggable={false} loading={Math.abs(index - page) <= 1 ? 'eager' : 'lazy'} decoding="async" />
        </button>
      </div>
      {!quiet && <figcaption className="flex items-center justify-between gap-3 py-1 font-sans text-xs text-muted-foreground">
        <span className="min-w-0 truncate" title={image.caption}>{single ? image.caption : `第 ${index + 1} 页${image.caption ? ` · ${image.caption}` : ''}`}</span>
        <Button size="xs" variant="ghost" aria-label={`第 ${index + 1} 页评论`} aria-expanded={active === index} className="shrink-0 rounded-full aria-expanded:bg-muted aria-expanded:text-primary" onClick={() => onSelect(index)}>
          <MessageCircle />{showParaCount && stats[index]?.count ? stats[index].count : '页评'}
        </Button>
      </figcaption>}
    </figure>)}
    </div>
  </div>
}
