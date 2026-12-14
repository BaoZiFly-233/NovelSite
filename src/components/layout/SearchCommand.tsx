import { CircleX, Compass, History, Library, PenLine, Search, Trash2, Trophy, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { usePublicBooks } from '@/hooks/use-public-books'
import { useRouteNavigate } from '@/lib/route-motion'

import { BookCover } from '@/components/common/BookCover'
import { SEARCH_SUGGESTIONS } from '@/config/site'
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { useUIStore } from '@/services/ui.service'

const QUICK_NAV = [
  { label: '分类书库', href: '/browse', icon: Compass },
  { label: '排行榜', href: '/ranking', icon: Trophy },
  { label: '创作中心', href: '/creator', icon: PenLine },
  { label: '我的书架', href: '/shelf', icon: Library },
]

/** 全站搜索面板（⌘K / Ctrl+K） */
export function SearchCommand() {
  const navigate = useRouteNavigate()
  const open = useUIStore((s) => s.commandOpen)
  const setOpen = useUIStore((s) => s.setCommandOpen)
  const history = useUIStore((s) => s.searchHistory)
  const addSearch = useUIStore((s) => s.addSearch)
  const clearSearch = useUIStore((s) => s.clearSearch)
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const query = q.trim()
  const { books: results, loading, error } = usePublicBooks(
    open && query ? `books?pageSize=6&sort=hot&q=${encodeURIComponent(query)}` : null, [],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.isComposing && !e.repeat && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!open && document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
        setOpen(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  const go = (path: string) => {
    setOpen(false)
    setQ('')
    navigate(path)
  }

  const search = (keyword: string) => {
    addSearch(keyword)
    go(`/search?q=${encodeURIComponent(keyword)}`)
  }

  return (
    <CommandDialog open={open} onOpenChange={setOpen} className="library-search" title="搜索" description="搜索作品、作者、标签" initialFocus={input}>
      <Command label="搜索作品、作者、标签" shouldFilter={false} loop>
        <div className="search-entry">
          <CommandInput ref={input} value={q} onValueChange={setQ} placeholder="搜索书名、作者或标签" maxLength={100} enterKeyHint="search" />
          {q && <Button variant="ghost" size="icon" aria-label="清空关键词" title="清空关键词" onClick={() => { setQ(''); input.current?.focus() }}><CircleX /></Button>}
          <DialogClose asChild><Button variant="ghost" size="icon" aria-label="关闭搜索" title="关闭搜索"><X /></Button></DialogClose>
        </div>
        <CommandList aria-busy={loading}>
          {query ? (
            <>
              {!results.length && <p role="status" className="px-3 py-4 text-sm text-muted-foreground">
                {loading ? '正在查找作品…' : error ?? '没有匹配的作品，可查看全部搜索结果'}
              </p>}
              {results.length > 0 && (
                <CommandGroup heading="作品">
                  {results.map((b) => (
                    <CommandItem
                      key={b.id}
                      value={`book:${b.id}`}
                      onSelect={() => {
                        addSearch(query)
                        go(`/book/${b.id}`)
                      }}
                      className="gap-2.5"
                    >
                      <BookCover book={b} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{b.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {b.author} · {b.category}
                        </p>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandSeparator />
              <CommandGroup>
                <CommandItem value="search:all" onSelect={() => search(query)}>
                  <Search className="size-4" />
                  <span className="truncate">搜索「{query}」的全部结果</span>
                </CommandItem>
              </CommandGroup>
            </>
          ) : (
            <>
              {history.length > 0 && (
                <CommandGroup heading="最近搜索" className="search-recents">
                  {history.map(keyword => (
                    <CommandItem key={keyword} value={`history:${keyword}`} onSelect={() => search(keyword)}>
                      <History className="size-4 text-muted-foreground" /><span className="truncate">{keyword}</span>
                    </CommandItem>
                  ))}
                  <CommandItem value="history-clear" aria-label="清空搜索历史" title="清空搜索历史" onSelect={clearSearch} className="clear-recents"><Trash2 /></CommandItem>
                </CommandGroup>
              )}
              <CommandGroup heading="试试这些标签" className="search-keywords">
                {SEARCH_SUGGESTIONS.map(keyword => <CommandItem key={keyword} value={`tag:${keyword}`} onSelect={() => search(keyword)}>{keyword}</CommandItem>)}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup heading="快捷导航" className="search-shortcuts">
                {QUICK_NAV.map((n) => (
                  <CommandItem key={n.href} value={`nav:${n.href}`} onSelect={() => go(n.href)}>
                    <n.icon className="size-4 text-muted-foreground" />
                    {n.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
