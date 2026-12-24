import { ArrowRight, BookOpen, PanelsTopLeft, Waves } from 'lucide-react'
import { useState } from 'react'
import { BookCover } from '@/components/common/BookCover'
import { assetUrl } from '@/lib/api'
import { RouteLink } from '@/lib/RouteLink'
import { safeInternalHref } from '@/lib/utils'
import type { Book, Promo } from '@/types'
import { defaultSlide, type HeroSlide as Design } from '../../../shared/contracts/hero'
import { defaultDisplay, homeThemes } from '../../../shared/contracts/site'
import './hero.css'

export function slideContent(design: Design, books: Book[]): Promo {
  const book = books.find(entry => entry.id === design.bookIds[0])
  const single = design.template === 'comic' || design.template === 'book'
  const collection = design.template === 'collection'
  return {
    id: design.id, design, kind: book ? 'book' : 'notice', bookId: book?.id, icon: 'BookOpen',
    title: design.title || book?.title || '', image: design.image,
    badge: design.badge || (collection ? '主题专题' : single ? design.template === 'comic' ? '漫画推荐' : '作品推荐' : ''),
    subtitle: design.subtitle || (single && book ? book.tagline || book.synopsis : ''),
    cta: design.cta || (single ? '查看作品' : collection ? '探索书单' : ''),
    href: design.href || (single && book ? '/book/' + book.id : collection ? '/community' : ''),
  }
}

export function layoutOf(promo: Promo) {
  if (promo.design) return promo.design.template
  return promo.id === 'library-intro' ? 'intro' : promo.image?.trim() ? 'poster' : promo.bookId ? 'cover' : 'text'
}

export function HeroSlide({ promo, books, priority, media = true, theme = 'coast', preview = false }: {
  promo: Promo; books: Book[]; priority: boolean; media?: boolean; theme?: keyof typeof homeThemes; preview?: boolean
}) {
  const [failed, setFailed] = useState('')
  const design = promo.design
  const layout = layoutOf(promo)
  const ids = design?.bookIds ?? (promo.bookId ? [promo.bookId] : [])
  const works = ids.map(id => books.find(book => book.id === id)).filter((book): book is Book => !!book)
  const book = works[0]
  const intro = layout === 'intro'
  const [opening, closing] = intro && promo.title === defaultDisplay.title ? promo.title.split('，') : []
  const pure = layout === 'image' || layout === 'poster'
  const scene = promo.image?.trim() || (intro || layout === 'scene' ? '/hero/reading-1600.webp' : '')
  const hasScene = !!scene && scene !== failed
  const feature = book && !hasScene && (layout === 'cover' || layout === 'book' || layout === 'comic')
    ? layout === 'comic' || book.format === 'comic' ? 'comic' : 'book'
    : undefined
  const BadgeIcon = feature === 'comic' ? PanelsTopLeft : feature ? BookOpen : Waves
  const badge = intro && theme !== 'coast' ? '海风团 · ' + homeThemes[theme] : promo.badge
  const blocks = layout === 'custom' && design ? design.blocks : defaultSlide.blocks
  const parts = {
    badge: badge && <span className="hero-eyebrow" key="badge"><span className="hero-emblem"><BadgeIcon size={18} /></span>{badge}</span>,
    title: <h2 key="title" data-long={promo.title.length > 12}>{closing ? <>{opening}，<em>{closing}<svg aria-hidden="true" viewBox="0 0 156 12" preserveAspectRatio="none"><path d="M2 9 Q60 -2 153 5 Q68 4 6 12 Z" fill="currentColor" /></svg></em></> : promo.title}</h2>,
    subtitle: (promo.subtitle || promo.desc) && <p key="subtitle">{intro && promo.subtitle === defaultDisplay.subtitle
      ? promo.subtitle.split(/(?<=，)/).map(part => <span key={part}>{part}</span>)
      : promo.subtitle || promo.desc}</p>,
    cta: promo.cta && promo.href && <span key="cta" className="hero-cta">{promo.cta}<ArrowRight size={17} /></span>,
  }
  const image = hasScene && media && <img className="hero-media" src={assetUrl(scene)}
    srcSet={scene === '/hero/reading-1600.webp' ? '/hero/reading-800.webp 800w, /hero/reading-1600.webp 1600w' : undefined}
    sizes="(max-width: 960px) 100vw, 800px" alt={pure ? promo.title : ''} draggable={false}
    style={intro ? undefined : { objectPosition: (design?.focus ?? 67) + '% 44%' }} loading={priority ? 'eager' : 'lazy'}
    fetchPriority={priority ? 'high' : 'low'} decoding="async" onError={() => setFailed(scene)} />
  const content = <div className="hero-card" data-layout={layout} data-feature={feature} data-scene={hasScene} data-align={design?.align ?? 'left'} data-books={!!book && !pure}>
    {intro && <svg className="hero-breeze" aria-hidden="true" viewBox="0 0 128 80" fill="none">
      <path d="M2 66C43 80 74 56 58 43C42 30 29 64 62 58C80 55 83 38 94 27" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4 6" />
      <path d="M81 20 122 6 106 40 99 26Z" fill="currentColor" />
      <path d="m99 26 23-20-27 19 1 11 6-7" fill="white" />
    </svg>}
    {image && (design?.mobileImage ? <picture>
      <source media="(max-width: 600px)" srcSet={assetUrl(design.mobileImage)} />
      {image}
    </picture> : <div className="hero-scene">{image}</div>)}
    {(!pure || !hasScene) && <>
      <div className="hero-copy">
        {blocks.map(key => key === 'title' && book && layout !== 'collection' ? <div className="hero-heading" key={key}>
          {parts.title}
          <div className="hero-byline"><span>{book.author}</span>
            {feature && book.chapters > 0 && <small>{book.chapters}{feature === 'comic' ? ' 话' : ' 章'}</small>}
          </div>
        </div> : parts[key])}
      </div>
      {book && media && <div className="hero-art" aria-hidden="true">{works.map(work => <div key={work.id} className="hero-jacket"><BookCover book={work} fluid priority={priority} original={feature === 'comic'} /></div>)}</div>}
    </>}
  </div>
  const safeHref = safeInternalHref(promo.href, '')
  return safeHref && !preview ? <RouteLink to={safeHref} className="hero-link" aria-label={[promo.title, !pure && promo.cta].filter(Boolean).join(' · ')} draggable={false}>{content}</RouteLink> : content
}
