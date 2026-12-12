import { MessageCircle, ThumbsUp } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { levelOf } from '@/services/level.service'
import { type CommentNode, useSocialService, useThread } from '@/services/social.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser, useUser, useUserService } from '@/services/user.service'
import type { CommentTargetType } from '@/types'
import { EmojiPicker } from './EmojiPicker'

interface CommentThreadProps {
  targetType: CommentTargetType
  targetId: string
  bookId?: string
  chapterId?: string
  paraIndex?: number
  /** 内容作者（书作者 / 帖主），用于显示「作者」标签 */
  ownerId?: string
  placeholder?: string
  /** 紧凑模式：段评面板 / 移动端 */
  compact?: boolean
  /** 初始显示条数 */
  initialCount?: number
  className?: string
}

export function CommentThread({
  targetType,
  targetId,
  bookId,
  chapterId,
  paraIndex,
  ownerId,
  placeholder = '说点什么…',
  compact = false,
  initialCount = 5,
  className,
}: CommentThreadProps) {
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [showAll, setShowAll] = useState(false)
  const thread = useThread(targetType, targetId, sort)
  const visible = showAll ? thread : thread.slice(0, initialCount)

  return (
    <div className={cn('space-y-4', className)}>
      <Composer
        targetType={targetType}
        targetId={targetId}
        bookId={bookId}
        chapterId={chapterId}
        paraIndex={paraIndex}
        placeholder={placeholder}
        compact={compact}
      />

      {thread.length > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">共 {thread.reduce((n, c) => n + 1 + c.replies.length, 0)} 条评论</span>
          <div className="flex gap-1 text-xs">
            {(['hot', 'new'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSort(s)}
                className={cn('rounded-full px-2 py-0.5 transition-colors', sort === s ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground')}
              >
                {s === 'hot' ? '最热' : '最新'}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={cn('space-y-4', compact && 'space-y-3')}>
        {visible.map((c) => (
          <CommentItem key={c.id} c={c} ownerId={ownerId} targetId={targetId} targetType={targetType} bookId={bookId} chapterId={chapterId} paraIndex={paraIndex} />
        ))}
      </div>

      {thread.length > initialCount && (
        <Button variant="ghost" size="sm" className="w-full text-xs text-muted-foreground" onClick={() => setShowAll((v) => !v)}>
          {showAll ? '收起评论' : `展开全部 ${thread.length} 条评论`}
        </Button>
      )}
    </div>
  )
}

interface ComposerProps {
  targetType: CommentTargetType
  targetId: string
  bookId?: string
  chapterId?: string
  paraIndex?: number
  placeholder?: string
  compact?: boolean
  replyTo?: CommentNode | null
  onCancel?: () => void
  autoFocus?: boolean
}

function Composer({ targetType, targetId, bookId, chapterId, paraIndex, placeholder, compact, replyTo, onCancel, autoFocus }: ComposerProps) {
  const [text, setText] = useState('')
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  const addComment = useSocialService((s) => s.addComment)

  if (!me) {
    return (
      <Button variant="outline" size="sm" className="w-full" onClick={() => setAuthOpen(true)}>
        登录后参与评论
      </Button>
    )
  }

  const submit = async () => {
    if (!text.trim()) return
    const ok = await addComment({
      targetType,
      targetId,
      content: text,
      bookId,
      chapterId,
      paraIndex,
      replyToId: replyTo?.replyToId ?? replyTo?.id,
      replyToUserId: replyTo?.authorId,
    })
    if (ok) {
      setText('')
      onCancel?.()
    }
  }

  return (
    <div className="rounded-lg border border-border/80 bg-background focus-within:border-primary/50">
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        rows={compact ? 2 : 3}
        maxLength={500}
        autoFocus={autoFocus}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit()
        }}
        className="resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
      />
      <div className="flex items-center justify-between border-t border-border/60 px-2 py-1.5">
        <EmojiPicker onPick={(e) => setText((t) => t + e)} />
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">{text.length}/500</span>
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              取消
            </Button>
          )}
          <Button size="sm" disabled={!text.trim()} onClick={submit}>
            {replyTo ? '回复' : '发布'}
          </Button>
        </div>
      </div>
    </div>
  )
}

interface CommentItemProps {
  c: CommentNode
  ownerId?: string
  targetType: CommentTargetType
  targetId: string
  bookId?: string
  chapterId?: string
  paraIndex?: number
  depth?: number
}

function CommentItem({ c, ownerId, targetType, targetId, bookId, chapterId, paraIndex, depth = 0 }: CommentItemProps) {
  const user = useUser(c.authorId)
  const users = useUserService((s) => s.users)
  const me = useCurrentUser()
  const liked = useSocialService((s) => s.likedComments.includes(c.id))
  const likeCount = useSocialService((state) => state.likes[c.id] ?? c.likes)
  const toggleLike = useSocialService((s) => s.toggleLikeComment)
  const deleteComment = useSocialService((s) => s.deleteComment)
  const [replying, setReplying] = useState(false)

  const level = levelOf(user?.exp)
  const isOwner = !!ownerId && c.authorId === ownerId
  const isMine = me?.id === c.authorId
  const replyToUser = c.replyToUserId ? users[c.replyToUserId] : undefined

  return (
    <div className="flex gap-2.5">
      <UserAvatar user={user} size={depth ? 'xs' : 'sm'} link />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <Link
            to={`/u/${c.authorId}`}
            className="text-xs font-medium hover:text-primary"
          >
            {user?.name ?? '书友'}
          </Link>
          <LevelBadge level={level} size="xs" />
          {isOwner && <span className="rounded bg-primary/10 px-1 py-px text-[10px] leading-none text-primary">作者</span>}
          {replyToUser && (
            <span className="text-[11px] text-muted-foreground">
              回复 <span className="text-foreground/70">@{replyToUser.name}</span>
            </span>
          )}
        </div>
        <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">{c.content}</p>
        <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
          <span><TimeAgo date={c.createdAt} /></span>
          <button
            onClick={() => toggleLike(c.id, c.likes)}
            className={cn('inline-flex items-center gap-1 transition-colors hover:text-primary', liked && 'text-primary')}
          >
            <ThumbsUp className="size-3" />
            {likeCount || '赞'}
          </button>
          {depth === 0 && (
            <button onClick={() => setReplying((v) => !v)} className="inline-flex items-center gap-1 transition-colors hover:text-primary">
              <MessageCircle className="size-3" />
              回复
            </button>
          )}
          {isMine && (
            <button onClick={() => deleteComment(c.id)} className="transition-colors hover:text-destructive">
              删除
            </button>
          )}
        </div>

        {replying && (
          <div className="mt-2">
            <Composer
              targetType={targetType}
              targetId={targetId}
              bookId={bookId}
              chapterId={chapterId}
              paraIndex={paraIndex}
              replyTo={c}
              placeholder={`回复 @${user?.name ?? '书友'}…`}
              compact
              autoFocus
              onCancel={() => setReplying(false)}
            />
          </div>
        )}

        {c.replies.length > 0 && (
          <div className="mt-2.5 space-y-2.5 border-l-2 border-border/60 pl-3">
            {c.replies.map((r) => (
              <CommentItem
                key={r.id}
                c={r}
                ownerId={ownerId}
                targetType={targetType}
                targetId={targetId}
                bookId={bookId}
                chapterId={chapterId}
                paraIndex={paraIndex}
                depth={depth + 1}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
