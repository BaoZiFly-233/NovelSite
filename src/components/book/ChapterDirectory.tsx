import { Bookmark, BookOpen, ChevronDown, ChevronRight } from 'lucide-react'
import { MaterialList, MaterialListItem } from '@/components/ui/material-list'
import { RouteLink } from '@/lib/RouteLink'
import { toggleVolume } from '@/lib/chapter-volume'
import { useRouteNavigate } from '@/lib/route-motion'
import type { ChapterMeta } from '@/services/book.service'
import { splitChapterTitle } from '@/lib/chapter-title'
import './chapter-directory.css'

interface ChapterDirectoryProps {
  chapters: ChapterMeta[]
  bookId: string
  currentId?: string
  currentRef: (element: HTMLAnchorElement | null) => void
  onClose?: () => void
  partial?: boolean
}

export function ChapterDirectory({ chapters, bookId, currentId, currentRef, onClose, partial }: ChapterDirectoryProps) {
  const navigate = useRouteNavigate()
  const groups: ChapterMeta[][] = []
  for (const chapter of chapters) {
    const last = groups.at(-1)
    if (last && last[0].volume === chapter.volume) last.push(chapter)
    else groups.push([chapter])
  }
  return groups.map(group => {
    const { id, volume } = group[0]
    const items = onClose ? <ul key={id} aria-label={volume || '章节'} className="toc-rows">
      {group.map(chapter => {
        const active = chapter.id === currentId
        const { label, name } = splitChapterTitle(chapter.title)
        return <li key={chapter.id}>
          <RouteLink to={`/read/${bookId}/${chapter.id}`} viewTransition={false}
            ref={active ? currentRef : undefined} title={chapter.title}
            aria-current={active ? 'location' : undefined}
            onClick={event => {
              if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
              if (active) event.preventDefault()
              onClose()
            }}>
            {label && <span className="toc-number">{label}</span>}
            <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
            {!!chapter.pageCount && <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{chapter.pageCount} 页</span>}
            {chapter.isDemo && <span className="text-xs text-muted-foreground">演示</span>}
            {active && <span className="sr-only">在读</span>}
          </RouteLink>
        </li>
      })}
    </ul> : <MaterialList key={id} className="breeze-m3 chapter-list" variant="segmented" aria-label={volume || '章节'}>
      {group.map(chapter => {
        const active = chapter.id === currentId
        const { label, name } = splitChapterTitle(chapter.title)
        const href = `/read/${bookId}/${chapter.id}`
        return <MaterialListItem key={chapter.id} href={href} selected={active}
          ref={active ? element => currentRef(element?.querySelector('a') ?? null) : undefined}
          aria-current={active ? 'location' : undefined}
          aria-label={active ? `${chapter.title}，读至此处` : chapter.title}
          title={chapter.title}
          onClick={event => {
            if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            event.preventDefault()
            navigate(href)
          }}
          headline={<span id={`chapter-${chapter.id}`} className="chapter-name">{name}</span>}
          supportingText={<span className="chapter-meta">
            {label && <span>{label}</span>}
            <span>{chapter.pageCount ? `${chapter.pageCount} 页` : `${chapter.wordCount.toLocaleString('zh-CN')} 字`}</span>
            {chapter.isDemo && <span>演示</span>}
            {active && <strong>读至此处</strong>}
          </span>}
          trailing={active ? <span className="chapter-bookmark"><Bookmark size={16} fill="currentColor" /></span> : <ChevronRight className="chapter-arrow" size={17} />}
        />
      })}
    </MaterialList>
    if (!volume) return items
    return <details key={id} open className="chapter-volume">
      <summary onClick={toggleVolume}>
        <h3 className="flex items-center gap-3 text-base leading-6 font-semibold">
          {!onClose && <span className="chapter-volume-icon"><BookOpen aria-hidden size={19} /></span>}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{volume}</span>
          {!partial && <span className="chapter-volume-count">{group.length} {group[0].pageCount ? '话' : '章'}</span>}
          <ChevronDown aria-hidden className="chapter-disclosure" size={18} />
        </h3>
      </summary>
      <div className="chapter-volume-body">{items}</div>
    </details>
  })
}
