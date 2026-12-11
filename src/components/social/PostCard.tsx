import { MessageCircle, MoreHorizontal, Quote, Repeat2, Star, ThumbsUp, Trash2 } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { BookCover } from '@/components/common/BookCover'
import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn, formatCount } from '@/lib/utils'
import { useBook } from '@/services/book.service'
import { levelOf } from '@/services/level.service'
import { useSocialService, useThread } from '@/services/social.service'
import { ROLE_LABEL, useCurrentUser, useUser, useUserService } from '@/services/user.service'
import type { Post } from '@/types'
import { CommentThread } from './CommentThread'

/** 把 #话题# 与 @昵称 渲染成链接 */
function renderContent(text: string, users: Record<string, { id: string; name: string }>) {
  const parts = text.split(/(#[^#\s]{1,20}#|@[一-龥A-Za-z0-9_]{1,16})/g)
  return parts.map((part, i) => {
    if (part.length > 2 && part.startsWith('#') && part.endsWith('#')) {
      return (
        <Link key={i} to={`/community?topic=${encodeURIComponent(part.slice(1, -1))}`} className="whitespace-nowrap text-primary hover:underline">
          {part}
        </Link>
      )
    }
    if (part.startsWith('@')) {
      const name = part.slice(1)
      const target = Object.values(users).find((u) => u.name === name)
      return target ? (
        <Link key={i} to={`/u/${target.id}`} className="text-primary hover:underline">
          {part}
        </Link>
      ) : (
        <span key={i} className="text-primary">
          {part}
        </span>
      )
    }
    return <span key={i}>{part}</span>
  })
}

export function PostCard({ post }: { post: Post }) {
  const author = useUser(post.authorId)
  const me = useCurrentUser()
  const users = useUserService((s) => s.users)
  const book = useBook(post.bookId)
  const origin = useSocialService((s) => (post.repostOf ? s.posts.find((p) => p.id === post.repostOf) : undefined))
  const originAuthor = useUser(origin?.authorId)
  const liked = useSocialService((s) => s.likedPosts.includes(post.id))
  const toggleLike = useSocialService((s) => s.toggleLikePost)
  const repost = useSocialService((s) => s.repost)
  const deletePost = useSocialService((s) => s.deletePost)
  const thread = useThread('post', post.id)
  const [open, setOpen] = useState(false)

  const level = levelOf(author?.exp ?? 0).level
  const isMine = me?.id === post.authorId

  return (
    <article className="rounded-lg border border-border/70 bg-card p-4 transition-colors">
      <header className="flex items-start gap-3">
        <UserAvatar user={author} size="md" link />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link to={`/u/${post.authorId}`} className={cn('text-sm font-medium hover:text-primary', level >= 6 && 'text-primary')}>
              {author?.name ?? '书友'}
            </Link>
            <LevelBadge level={level} size="xs" />
            {author && author.role !== 'reader' && (
              <span className="rounded bg-primary/10 px-1 py-px text-[10px] leading-none text-primary">{ROLE_LABEL[author.role]}</span>
            )}
            <span className="text-[11px] text-muted-foreground">· <TimeAgo date={post.createdAt} /></span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap">{renderContent(post.content, users)}</p>

          {post.quote && (
            <Link
              to={`/read/${post.bookId ?? ''}/${post.quote.chapterId}?p=${post.quote.paraIndex}`}
              className="mt-2 flex gap-2 rounded-lg border-l-2 border-primary/60 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground transition-colors hover:bg-muted"
            >
              <Quote className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
              <span className="italic">{post.quote.text}</span>
            </Link>
          )}

          {origin && (
            <div className="mt-2 rounded-lg border border-border/60 bg-muted/30 p-3">
              <p className="text-[11px] text-muted-foreground">@{originAuthor?.name ?? '书友'} 的动态</p>
              <p className="mt-1 text-xs leading-relaxed">{origin.content}</p>
            </div>
          )}

          {book && (
            <Link
              to={`/book/${book.id}`}
              className="mt-2.5 flex items-center gap-3 rounded-lg border border-border/60 p-2 transition-colors hover:bg-muted/50"
            >
              <BookCover book={book} size="xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{book.title}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {book.author} · {book.category}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-primary">
                <Star className="size-3 fill-primary" />
                {book.rating.toFixed(1)}
              </span>
            </Link>
          )}

          <div className="mt-3 flex items-center gap-1">
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setOpen((v) => !v)}>
              <MessageCircle className="size-4" />
              {thread.length || '评论'}
            </Button>
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => repost(post.id)}>
              <Repeat2 className="size-4" />
              {post.reposts || '转发'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={cn('text-muted-foreground', liked && 'text-primary')}
              onClick={() => toggleLike(post.id)}
            >
              <ThumbsUp className={cn('size-4', liked && 'fill-primary/20')} />
              {post.likes ? formatCount(post.likes) : '赞'}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground" aria-label="更多">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {isMine && (
                  <DropdownMenuItem onClick={() => deletePost(post.id)} className="text-destructive">
                    <Trash2 className="size-4" />
                    删除动态
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/community`)}>
                  复制链接
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {open && (
            <div className="mt-3 border-t border-border/60 pt-3">
              <CommentThread targetType="post" targetId={post.id} ownerId={post.authorId} initialCount={3} />
            </div>
          )}
        </div>
      </header>
    </article>
  )
}
