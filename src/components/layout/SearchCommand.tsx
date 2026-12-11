import { Compass, Flame, History, Search, Sparkles, Trophy, User, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { BookCover } from '@/components/common/BookCover'
import { HOT_SEARCHES } from '@/config/site'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { searchBooks, useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'

const QUICK_NAV = [
  { label: '分类书库', href: '/browse', icon: Compass },
  { label: '排行榜', href: '/ranking', icon: Trophy },
  { label: '社区动态', href: '/community', icon: Users },
  { label: '创作中心', href: '/creator', icon: Sparkles },
  { label: '我的书架', href: '/shelf', icon: User },
]

/** 全站搜索面板（⌘K / Ctrl+K） */
export function SearchCommand() {
  const navigate = useNavigate()
  const open = useUIStore((s) => s.commandOpen)
  const setOpen = useUIStore((s) => s.setCommandOpen)
  const history = useUIStore((s) => s.searchHistory)
  const addSearch = useUIStore((s) => s.addSearch)
  const clearSearch = useUIStore((s) => s.clearSearch)
  const books = useBooks()
  const [q, setQ] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  const results = useMemo(() => searchBooks(books, q).slice(0, 6), [books, q])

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
    <CommandDialog open={open} onOpenChange={setOpen} title="搜索" description="搜索作品、作者、标签">
      <Command shouldFilter={false} loop>
        <CommandInput
          value={q}
          onValueChange={setQ}
          placeholder="搜索书名 / 作者 / 标签…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && q.trim()) search(q.trim())
          }}
        />
        <CommandList>
          {q.trim() ? (
            <>
              <CommandEmpty>没有找到「{q}」相关的作品</CommandEmpty>
              {results.length > 0 && (
                <CommandGroup heading="作品">
                  {results.map((b) => (
                    <CommandItem
                      key={b.id}
                      value={b.id}
                      onSelect={() => {
                        addSearch(q)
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
                <CommandItem onSelect={() => search(q.trim())}>
                  <Search className="size-4" />
                  搜索「{q.trim()}」的全部结果
                </CommandItem>
              </CommandGroup>
            </>
          ) : (
            <>
              <CommandGroup heading="热搜">
                {HOT_SEARCHES.map((h, i) => (
                  <CommandItem key={h} onSelect={() => search(h)}>
                    <Flame className={i < 3 ? 'size-4 text-primary' : 'size-4 text-muted-foreground'} />
                    {h}
                  </CommandItem>
                ))}
              </CommandGroup>
              {history.length > 0 && (
                <>
                  <CommandSeparator />
                  <CommandGroup
                    heading="最近搜索"
                    className="[&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:justify-between"
                  >
                    {history.map((h) => (
                      <CommandItem key={h} onSelect={() => search(h)}>
                        <History className="size-4 text-muted-foreground" />
                        {h}
                      </CommandItem>
                    ))}
                    <CommandItem onSelect={clearSearch} className="text-xs text-muted-foreground">
                      清空搜索历史
                    </CommandItem>
                  </CommandGroup>
                </>
              )}
              <CommandSeparator />
              <CommandGroup heading="快捷导航">
                {QUICK_NAV.map((n) => (
                  <CommandItem key={n.href} onSelect={() => go(n.href)}>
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
