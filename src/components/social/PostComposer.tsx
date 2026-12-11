import { BookOpen, Hash, X } from 'lucide-react'
import { useState } from 'react'

import { BookCover } from '@/components/common/BookCover'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { SEED_TOPICS } from '@/data/community'
import { cn } from '@/lib/utils'
import { useBook, useBooks } from '@/services/book.service'
import { useSocialService } from '@/services/social.service'
import { useCurrentUser } from '@/services/user.service'
import type { Post } from '@/types'
import { EmojiPicker } from './EmojiPicker'

interface PostComposerProps {
  defaultTopic?: string
  quote?: Post['quote']
  onPosted?: () => void
  className?: string
}

/** 动态发布器：正文 + 话题 + 关联作品 + 引用段落 */
export function PostComposer({ defaultTopic, quote, onPosted, className }: PostComposerProps) {
  const me = useCurrentUser()
  const books = useBooks()
  const createPost = useSocialService((s) => s.createPost)
  const [content, setContent] = useState('')
  const [topics, setTopics] = useState<string[]>(defaultTopic ? [defaultTopic] : [])
  const [bookId, setBookId] = useState<string | undefined>()
  const [topicOpen, setTopicOpen] = useState(false)
  const [bookOpen, setBookOpen] = useState(false)
  const selectedBook = useBook(bookId)

  const toggleTopic = (name: string) => {
    setTopics((prev) => (prev.includes(name) ? prev.filter((t) => t !== name) : prev.length >= 3 ? prev : [...prev, name]))
  }

  const submit = () => {
    if (!content.trim()) return
    const post = createPost({ content, topics, bookId, quote })
    if (post) {
      setContent('')
      setTopics(defaultTopic ? [defaultTopic] : [])
      setBookId(undefined)
      onPosted?.()
    }
  }

  return (
    <div className={cn('rounded-lg border border-border/70 bg-card p-4', className)}>
      <div className="flex gap-3">
        {me && <UserAvatar user={me} size="md" />}
        <div className="min-w-0 flex-1">
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="分享你正在读的书、一段让你破防的段落，或者只是今天的读书心情…"
            rows={3}
            maxLength={1000}
            className="resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
          />

          {quote && (
            <blockquote className="mt-2 border-l-2 border-primary/50 pl-3 text-xs leading-relaxed text-muted-foreground italic">
              {quote.text}
            </blockquote>
          )}

          {(topics.length > 0 || selectedBook) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {topics.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                  #{t}#
                  <button onClick={() => toggleTopic(t)} aria-label={`移除话题 ${t}`}>
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              {selectedBook && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs">
                  <BookOpen className="size-3" />
                  {selectedBook.title}
                  <button onClick={() => setBookId(undefined)} aria-label="移除关联作品">
                    <X className="size-3" />
                  </button>
                </span>
              )}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2">
            <div className="flex items-center gap-1">
              <Popover open={topicOpen} onOpenChange={setTopicOpen}>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="添加话题">
                    <Hash className="size-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-64 p-2">
                  <p className="px-1 pb-1.5 text-[11px] text-muted-foreground">最多选择 3 个话题</p>
                  <div className="flex flex-wrap gap-1">
                    {SEED_TOPICS.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => toggleTopic(t.name)}
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-xs transition-colors',
                          topics.includes(t.name) ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted',
                        )}
                      >
                        #{t.name}#
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>

              <Popover open={bookOpen} onOpenChange={setBookOpen}>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="关联作品">
                    <BookOpen className="size-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 p-0">
                  <Command>
                    <CommandInput placeholder="搜索作品…" />
                    <CommandList>
                      <CommandEmpty>没有找到作品</CommandEmpty>
                      <CommandGroup>
                        {books.map((b) => (
                          <CommandItem
                            key={b.id}
                            value={`${b.title} ${b.author}`}
                            onSelect={() => {
                              setBookId(b.id)
                              setBookOpen(false)
                            }}
                            className="gap-2"
                          >
                            <BookCover book={b} size="xs" />
                            <span className="truncate text-sm">{b.title}</span>
                            <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{b.author}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              <EmojiPicker onPick={(e) => setContent((t) => t + e)} />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted-foreground">{content.length}/1000</span>
              <Button size="sm" disabled={!content.trim()} onClick={submit}>
                发布动态
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
