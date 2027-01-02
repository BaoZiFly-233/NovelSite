import { Images, MessageCircle } from 'lucide-react'
import { type CSSProperties, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { assetUrl } from '@/lib/api'
import { galleryIntent } from '@/hooks/use-chapter-gallery'
import { canPrefetch } from '@/lib/preload'
import { useSwipeIntent } from '@/hooks/use-swipe-intent'
import { preparePage, showPage, useComicTurn, type ComicTurn } from '@/hooks/use-comic-turn'
import { useBookService } from '@/services/book.service'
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
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label="缩略图" title="缩略图"><Images /></Button>} />
    <PopoverContent align="end" className="reader-root w-[min(24rem,calc(100vw-24px))] space-y-3" aria-label="浏览画页">
      <div className="flex items-center justify-between text-sm"><strong>本话画页</strong><span className="tabular-nums" aria-live="polite">{highlighted + 1} / {pages.length}</span></div>
      <div className="flex gap-2 overflow-x-auto pb-1" ref={strip} data-reveal-list="option">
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

export type { ComicTurn }

interface ComicPagesProps extends Omit<PageControls, 'seek'> {
  turnRef: Ref<ComicTurn>
  onStep: (direction: number) => void
  resume: boolean
  stats: Record<number, ParaStat>
  active: number | null
  quiet: boolean
  onSelect: (index: number) => void
  openGallery: (trigger: HTMLButtonElement) => void
}

export function ComicPages({ chapter, page, stats, active, quiet, onSelect, openGallery, resume, turnRef, onStep }: ComicPagesProps) {
  const loading = useBookService(state => state.status === 'loading')
  const resolving = resume && loading
  const { comicMode, comicFit, showParaCount } = useReaderService(state => state.settings)
  const single = comicMode === 'single'
  const { viewport, track, carousel } = useComicTurn(page, single)
  useImperativeHandle(turnRef, () => ({
    prepare: (index, signal) => preparePage(track.current, index, signal),
    async show(from, index, duration) {
      const container = track.current
      if (!container || !carousel) throw new Error('画页未就绪')
      await showPage(container, from, index, duration, () => carousel.scrollTo(index, true))
    },
  }), [carousel, track])
  const [warmPage, setWarmPage] = useState<number>()
  const warm = warmPage === page
  useEffect(() => {
    if (!single || resolving) return
    const image = track.current?.children[page]?.querySelector('img')
    const sync = () => setWarmPage(canPrefetch() && image?.complete && image.naturalWidth > 0 ? page : undefined)
    image?.addEventListener('load', sync)
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      image?.removeEventListener('load', sync)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [single, resolving, page, track])
  useEffect(() => {
    if (!single || !warm) return
    for (const index of [page - 1, page + 1]) {
      const image = track.current?.children[index]?.querySelector('img')
      if (image) void image.decode().catch(() => undefined)
    }
  }, [page, single, warm, track])
  const keepImage = (index: number) => !single || index === page || (warm && Math.abs(index - page) === 1)
  const handlers = useSwipeIntent(target => single && comicFit !== 'original' && !!target.closest('.comic-image'), onStep)

  return <div className="comic-pages" data-reading-body data-resolving={resolving || undefined} data-mode={comicMode} data-fit={comicFit} ref={viewport} {...handlers}>
    <div className="comic-track" ref={track}>
    {chapter.illustrations!.map((image, index) => <figure key={index} inert={single && index !== page} data-para={index}>
      <div className="comic-image">
        <button type="button" className="reader-illustration block w-full cursor-zoom-in" aria-haspopup="dialog"
          style={resolving && page === index ? { '--comic-aspect': `${image.width} / ${image.height}` } as CSSProperties : undefined}
          aria-label={`放大第 ${index + 1} 页`} {...galleryIntent} onClick={event => openGallery(event.currentTarget)}>
          <img data-gallery-src={assetUrl(image.url)} src={keepImage(index) ? assetUrl(image.url) : undefined}
            fetchPriority={index === page ? 'high' : 'low'} alt={image.caption || `${chapter.title} · 第 ${index + 1} 页`} width={image.width} height={image.height}
            draggable={false} loading={!resolving && (single || index === page) ? 'eager' : 'lazy'} decoding="async" />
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
