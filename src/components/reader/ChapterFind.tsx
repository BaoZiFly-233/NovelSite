import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { chapterMatches, hitContext, hitsPerPage, type ChapterHit } from '@/lib/chapter-find'

interface ChapterFindProps {
  paragraphs: readonly string[]
  search: { query: string; page: number }
  onSearch: (value: ChapterFindProps['search']) => void
  onHit: (hit?: ChapterHit) => void
}

export function ChapterFind({ paragraphs, search, onSearch, onHit }: ChapterFindProps) {
  const input = useRef<HTMLInputElement>(null)
  const [composing, setComposing] = useState(false)
  const query = composing ? '' : search.query.trim()
  const term = useDeferredValue(query)
  const pending = term !== query || composing
  const page = search.page
  const { total, hits } = useMemo(() => chapterMatches(paragraphs, term, page), [paragraphs, term, page])
  const pages = Math.ceil(total / hitsPerPage)
  function change(value: string) {
    onSearch({ query: value, page: 0 })
    onHit()
  }

  return <>
    <div className="space-y-2 px-4 pt-3 pb-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={input} type="search" aria-label="查找本章正文" placeholder="输入本章中的字词" maxLength={120} autoFocus
          autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off" enterKeyHint="search"
          value={search.query} onChange={event => change(event.target.value)}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || composing || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            const first = pending ? chapterMatches(paragraphs, query, page).hits[0] : hits[0]
            if (first) onHit(first)
          }} className="[&>input]:px-9" />
        {search.query && <Button size="icon-sm" variant="ghost" aria-label="清空本章查找"
          className="absolute top-1/2 right-1 -translate-y-1/2"
          onClick={() => { change(''); input.current?.focus() }}><X /></Button>}
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {pending ? '正在查找…' : !query ? '只查找本章正文' : total ? `找到 ${total} 处` : '本章没有找到匹配的文字'}
      </p>
    </div>
    <ScrollArea key={JSON.stringify([term, page])} className="min-h-0 flex-1" overscrollContain>
      <ol className="px-2 pb-3" data-no-reveal="">
        {!pending && hits.map((hit, i) => {
          const context = hitContext(paragraphs[hit.index], hit)
          return <li key={hit.index + ':' + hit.offset}>
            <button type="button" className="block w-full rounded-lg p-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onHit(hit)}>
              <span className="block text-xs text-muted-foreground">第 {hit.index + 1} 段 · 第 {page * hitsPerPage + i + 1} 处</span>
              <span className="mt-1 block leading-relaxed [overflow-wrap:anywhere]">{context.before}<mark className="rounded-sm bg-primary text-primary-foreground">{context.match}</mark>{context.after}</span>
            </button>
          </li>
        })}
      </ol>
    </ScrollArea>
    {!pending && pages > 1 && <div className="flex items-center justify-between border-t p-2 text-xs">
      <Button variant="ghost" size="sm" disabled={!page} onClick={() => onSearch({ ...search, page: page - 1 })}><ChevronLeft />上一页</Button>
      <span>{page + 1} / {pages}</span>
      <Button variant="ghost" size="sm" disabled={page + 1 >= pages} onClick={() => onSearch({ ...search, page: page + 1 })}>下一页<ChevronRight /></Button>
    </div>}
  </>
}
