import { ChevronLeft, ChevronRight, Ellipsis, MessageCircle, MessageSquareText, Pencil, PlusCircle, ThumbsUp } from 'lucide-react'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { LevelBadge } from '@/components/common/LevelBadge'
import { TimeAgo } from '@/components/common/TimeAgo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { MaterialButton } from '@/components/ui/material-button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { CommentImages } from './CommentImages'
import { CommentGuide, CommentTreeMenu } from './CommentGuide'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { apiRequest, assetUrl, saveSticker } from '@/lib/api'
import { loadDiscussion, useDiscussion, type DiscussionComment, type DiscussionResult } from '@/hooks/use-discussion'
import { inlineComment, replyPageSize, stickerSlot, tiebaFaces } from '../../../shared/contracts/comment'
import { RouteLink as Link } from '@/lib/RouteLink'
import { cn } from '@/lib/utils'
import { levelOf } from '@/services/level.service'
import { useSocialService } from '@/services/social.service'
import { useUIStore, type CommentTreeMode } from '@/services/ui.service'
import { useCurrentUser, useUser } from '@/services/user.service'
import type { Comment } from '@/types'
import { CommentComposer, type Reply } from './CommentComposer'
import './comments.css'

interface CommentThreadProps extends Pick<Comment, 'targetType' | 'targetId' | 'bookId' | 'chapterId' | 'paraIndex'> {
  ownerId?: string
  placeholder?: string
  compact?: boolean
  initialCount?: number
  className?: string
  onTotal?: (count: number) => void
  chapterVersion?: string
  discussionUnit?: '页' | '段'
}

export function CommentThread({ ownerId, placeholder = '说点什么…', compact = false, initialCount = 5, className, onTotal, discussionUnit = '段', ...target }: CommentThreadProps) {
  const { targetType, targetId } = target
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [recipients, setRecipients] = useState<{ userId: string; reply: Reply | null; editing?: Comment } | null>(null)
  const [params] = useSearchParams()
  const me = useCurrentUser()
  const reply = recipients && recipients.userId === me?.id ? recipients.reply : null
  const editing = recipients && recipients.userId === me?.id ? recipients.editing : undefined
  const login = useUIStore(state => state.setAuthOpen)
  const discussion = targetType === 'paragraph' && compact
  const container = useRef<HTMLDivElement>(null)
  const focused = useRef('')
  const matches = discussion ? params.get('p') === String(target.paraIndex) : targetType === 'review' ? params.get('review') === targetId : !params.has('p')
  const linked = matches ? params.get('comment') : null
  const { data, enabled, focus, loading, error, more, refresh, revision, published, replies, append } = useDiscussion({ target, onTotal, initialCount, sort, linked, container })

  useEffect(() => {
    if (!focus || focused.current === focus) return
    const element = container.current?.querySelector<HTMLElement>(`[data-comment="${CSS.escape(focus)}"]`)
    if (!element) return
    focused.current = focus
    if (discussion) {
      const list = element.closest('.reader-replies')
      if (list) list.scrollTop += element.getBoundingClientRect().top - list.getBoundingClientRect().top - 12
    } else element.scrollIntoView({ block: 'center' })
  }, [data, focus, discussion])

  function respond(next: Reply | null, edit?: Comment) {
    if (!me) return login(true)
    setRecipients(next || edit ? { userId: me.id, reply: next, editing: edit } : null)
  }

  const inlineId = discussion ? undefined : editing?.id ?? reply?.id
  const composer = <div className={discussion ? 'reader-composer shrink-0 border-t px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]' : 'scroll-mt-24'}>
    {!enabled ? <div className="min-h-24" /> : me ? <CommentComposer key={JSON.stringify([me.id, targetType, targetId, reply?.id, editing?.id])} userId={me.id} target={target} placeholder={placeholder} reply={reply} editing={editing} onReply={respond} onSent={published} /> :
      targetType === 'chapter' ? <MaterialButton className="breeze-m3 chapter-login" variant="tonal" size="md"
        startIcon={<MessageSquareText size={20} aria-hidden />} aria-haspopup="dialog" onClick={() => login(true)}>登录后参与评论</MaterialButton> :
      <Button variant="outline" size="sm" className="w-full" onClick={() => login(true)}>登录后参与评论</Button>}
  </div>
  const total = data?.total ?? 0
  return <div ref={container} className={cn('comment-thread', discussion ? 'reader-thread flex min-h-0 flex-1 flex-col' : 'space-y-4', className)}>
    {!discussion && !inlineId && composer}
    {total > 0 && <div className={cn('flex items-center justify-between', discussion && 'shrink-0 border-b px-4 pb-2')}>
      {discussion ? <h3 className="text-sm font-medium">讨论</h3> : <span className="text-xs text-muted-foreground">{targetType === 'chapter' ? '全部评论' : `共 ${total} 条评论`}</span>}
      <div className="flex items-center gap-2">
        <CommentTreeMenu drawer={discussion} />
        <div className="reader-sort relative isolate flex gap-1 rounded-full bg-muted p-0.5 text-xs" data-sort={sort}>
          {(['hot', 'new'] as const).map(value => <button key={value} onClick={() => { if (value !== sort) { setRecipients(null); setSort(value); refresh() } }} aria-pressed={sort === value}
            className={cn('h-7 w-14 rounded-full transition-colors', sort === value ? 'font-medium text-foreground' : 'text-muted-foreground')}>{value === 'hot' ? '最热' : '最新'}</button>)}
        </div>
      </div>
    </div>}
    <CommentList discussion={discussion} unit={discussionUnit}>
      {discussion && data && !total && !loading && !error && <div className="flex h-full flex-col items-center justify-center gap-3 py-10 text-sm text-muted-foreground"><MessageSquareText className="size-10 opacity-60" strokeWidth={1.5} />这一{discussionUnit}还没有评论</div>}
      {linked && data && !data.path.length && <p role="status" className="py-3 text-sm text-muted-foreground">这条评论已不可见</p>}
      <div key={revision} className="comment-roots divide-y divide-border/60">{data?.items.map(node => <ReplyTree key={node.id} node={node} ownerId={ownerId} respond={respond} focus={focus} replies={replies} append={append} refresh={() => { setRecipients(null); refresh() }} inlineId={inlineId} composer={inlineId && composer} />)}</div>
      {(data?.hasMore || error || loading) && <Button variant="ghost" size="sm" className="w-full text-xs text-muted-foreground" disabled={loading} onClick={more}>{loading ? '加载中…' : error ? '重新加载评论' : '查看更多评论'}</Button>}
    </CommentList>
    {discussion && composer}
  </div>
}

function CommentList({ discussion, unit, children }: { discussion: boolean; unit: string; children: React.ReactNode }) {
  if (!discussion) return <div className="min-w-0 [overflow-wrap:anywhere]" role="region" aria-label="评论列表">{children}</div>
  return <ScrollArea className="reader-replies-area min-w-0 flex-1" viewportClassName="reader-replies px-4 [overflow-wrap:anywhere]"
    role="region" aria-label={`${unit}评列表`} overscrollContain>{children}</ScrollArea>
}

interface TreeProps {
  node: DiscussionComment
  ownerId?: string
  inlineId?: string
  composer: ReactNode
  respond: (reply: Reply | null, editing?: Comment) => void
  focus: string | null
  replies: Map<string, DiscussionComment[]>
  append: (parent: string, result: DiscussionResult) => void
  refresh: () => void
}

function ReplyTree(props: TreeProps) {
  const mode = useUIStore(state => state.commentTree)
  const height = useUIStore(state => state.commentHeight)
  const [folds, setFolds] = useState(new Map<string, string | null>())
  const pages = useRef(new Map<string, Map<number, string[]>>())
  const { replies, node } = props
  const levels = useMemo(() => {
    function depth(id: string, level: number): number {
      const children = replies.get(id)
      if (!children || level >= 10) return level
      return children.reduce((max, child) => Math.max(max, depth(child.id, level + 1)), level)
    }
    return Math.max(1, depth(node.id, 0) - 1)
  }, [node.id, replies])
  function toggle(id: string, open: boolean) {
    setFolds(previous => {
      const next = new Map(previous)
      if (open) next.delete(id)
      else next.set(id, props.focus)
      return next
    })
  }
  const branch = <Branch {...props} tree={{ mode, folds, toggle, levels, pages, host: node.authorId }} depth={0} />
  if (!height || node.targetType === 'paragraph' || !node.replyCount) return branch
  return <ScrollArea className="h-auto" viewportClassName="comment-scroll" style={{ '--tree-height': `${height}px` } as CSSProperties}
    role="region" aria-label="独立滚动讨论" scrollbarGutter>{branch}</ScrollArea>
}

interface BranchProps extends TreeProps {
  depth: number
  parent?: DiscussionComment
  tree: {
    mode: CommentTreeMode
    host: string
    folds: Map<string, string | null>
    toggle: (id: string, open: boolean) => void
    levels: number
    pages: React.RefObject<Map<string, Map<number, string[]>>>
  }
}

function Branch(props: BranchProps) {
  const { node, ownerId, depth, respond, focus, parent, replies, append, refresh, tree } = props
  const user = useUser(node.authorId)
  const me = useCurrentUser()
  const author = user ?? node.author
  const name = author?.name ?? '书友'
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [selected, setSelected] = useState<{ page: number; ids: string[] }>()
  const [tail, setTail] = useState<string>()
  const row = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const pageCount = Math.ceil(node.replyCount / replyPageSize)
  async function expand(batch = false, jump?: number) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setStatus('loading')
    try {
      const cache = tree.pages.current.get(node.id) ?? new Map<number, string[]>()
      tree.pages.current.set(node.id, cache)
      if (batch && jump === undefined) {
        const pages: number[] = []
        for (let page = 1; page <= pageCount && pages.length < 5; page++) if (!cache.has(page)) pages.push(page)
        let stopped = false
        for (let start = 0; start < pages.length && !stopped; start += 2) {
          const group = pages.slice(start, start + 2)
          const settled = await Promise.allSettled(group.map(page =>
            loadDiscussion(node, page, replyPageSize, controller.signal, { parent: node.id })))
          if (controller.signal.aborted) return
          let failed = false
          let hasMore = true
          for (let offset = 0; offset < group.length; offset++) {
            const entry = settled[offset]!
            const page = group[offset]!
            if (entry.status === 'rejected') { failed = true; continue }
            const result = entry.value
            append(node.id, result)
            cache.set(page, result.items.map(item => item.id))
            if (!result.hasMore) hasMore = false
          }
          if (failed) { setStatus('error'); return }
          if (!hasMore) stopped = true
        }
        setStatus('idle')
        return
      }
      let fetched = 0
      for (let page = jump ?? 1; page <= pageCount; page++) {
        if (cache.has(page)) {
          if (jump) break
          continue
        }
        const result = await loadDiscussion(node, page, replyPageSize, controller.signal, { parent: node.id })
        if (controller.signal.aborted) return
        append(node.id, result)
        cache.set(page, result.items.map(item => item.id))
        fetched++
        if (!result.hasMore || !batch || fetched === 5) break
      }
      if (jump) {
        setSelected({ page: jump, ids: cache.get(jump) ?? [] })
        setTail(undefined)
        row.current?.scrollIntoView({ block: 'nearest' })
      }
      setStatus('idle')
    } catch { if (!controller.signal.aborted) setStatus('error') }
    finally { request.current = null }
  }
  const liked = useSocialService(state => state.likedComments.includes(node.id))
  const likes = useSocialService(state => state.likes[node.id] ?? node.likes)
  const loaded = replies.get(node.id) ?? []
  const visible = selected ? loaded.filter(child => selected.ids.includes(child.id)) : loaded
  const remaining = node.replyCount - loaded.length
  const guided = tree.mode !== 'indent' && visible.length > 0
  const expanded = !guided || !tree.folds.has(node.id) || (focus !== tree.folds.get(node.id) && visible.some(child => child.id === focus))
  const compact = !expanded && tree.mode === 'compact'
  const boundary = guided && tail ? visible.findIndex(child => child.id === tail) : -1
  const shown = boundary < 0 ? visible : visible.slice(0, boundary + 1)
  const hidden = visible.length - shown.length
  const parentUser = useUser(node.replyToUserId)
  const parentName = parentUser?.name ?? (parent?.authorId === node.replyToUserId ? parent?.author?.name : undefined)
  const avatar = author ? { ...author, avatarUrl: author.avatarUrl ? assetUrl(author.avatarUrl) : undefined } : undefined
  const { text, stickers, images } = useMemo(() => inlineComment(node.content, node.media), [node.content, node.media])
  return <Collapsible open={expanded} onOpenChange={open => tree.toggle(node.id, open)} className="comment-branch" data-depth={depth}
    style={!depth ? { '--tree-levels': tree.levels } as CSSProperties : undefined}>
    <div ref={row} className="comment-row" data-comment={node.id} data-focused={node.id === focus} data-compact={compact}>
      <div className="comment-face"><span className="comment-avatar"><UserAvatar user={avatar} size={depth ? 'xs' : 'sm'} link /></span>
        {guided && <CommentGuide name={name} expanded={expanded} compact={compact} childrenIds={shown.map(child => child.id)} hidden={hidden} onTail={setTail} />}
      </div>
      {compact ? <span className="comment-name">{name}</span> : <div className="min-w-0 flex-1">
        <div className="flex min-h-7 flex-wrap items-center gap-x-1 gap-y-1">
          <Link to={`/u/${node.authorId}`} className="comment-name hover:text-primary">{name}</Link>
          <LevelBadge level={node.author?.level ?? levelOf(user?.exp)} size="xs" />
          {ownerId === node.authorId && <span className="comment-badge bg-primary text-primary-foreground">作者</span>}
          {depth > 0 && tree.host === node.authorId && <span className="comment-badge bg-primary/10 text-primary">楼主</span>}
          {!depth && node.originalParagraph != null && <span className="text-xs text-muted-foreground">原第 {node.originalParagraph + 1} 段 · 正文已修订</span>}
          {parentName && depth > 1 && <button className="comment-parent" onClick={event => {
            const ancestor = event.currentTarget.closest('.comment-children')?.parentElement?.querySelector<HTMLElement>(':scope > .comment-row')
            ancestor?.scrollIntoView({ block: 'nearest' })
            ancestor?.querySelector<HTMLElement>('.comment-name')?.focus({ preventScroll: true })
          }}>回复 @{parentName}</button>}
          {me && <CommentActions node={node} canDelete={node.authorId === me.id || me.role === 'admin'} refresh={refresh} />}
        </div>
        {text && <p className="comment-message mt-1 whitespace-pre-wrap">{text.split(stickerSlot).map((part, index) => {
          const face = stickers[index]
          const name = face && tiebaFaces.get(face.url)
          const image = face && <img className="comment-inline-face" loading="lazy" src={assetUrl(face.url)} alt={name ?? '表情'} title={name} />
          return <Fragment key={index}>{part}{face && me && !name ? <button title="收藏表情" onClick={() => saveSticker(face.url, true, node.id).then(() => toast.success('已收藏表情')).catch(error => toast.error(error.message))}>{image}</button> : image}</Fragment>
        })}</p>}
        {!!images.length && <CommentImages items={images} commentId={node.id} canSave={!!me} />}
        <div className="comment-actions mt-1 flex flex-wrap items-center gap-x-4 text-xs text-muted-foreground">
          <TimeAgo date={node.createdAt} />
          {node.updatedAt && node.updatedAt !== node.createdAt && <span>已编辑</span>}
          {me?.id === node.authorId && <button onClick={() => respond(null, node)}><Pencil className="size-3.5" />编辑</button>}
          <button aria-label="点赞" aria-pressed={liked} onClick={() => useSocialService.getState().toggleLikeComment(node.id, node.likes)}><ThumbsUp className={cn('size-3.5', liked && 'fill-current')} />{likes || '赞'}</button>
          <button onClick={() => { if (!expanded) tree.toggle(node.id, true); setTail(undefined); setSelected(undefined); respond({ id: node.id, name }) }}><MessageCircle className="size-3.5" />回复</button>
        </div>
      </div>}
    </div>
    {props.inlineId === node.id && <div className="comment-inline-editor">{props.composer}</div>}
    {(node.replyCount > 0 || visible.length > 0) && <>
      <CollapsibleContent className="comment-children">
        {shown.map(child => <Branch {...props} key={child.id} parent={node} node={child} depth={depth + 1} />)}
        {hidden > 0 ? <button className="comment-more" onClick={() => setTail(undefined)}>展开后续 {hidden} 条同级回复</button> : selected ? <div className="comment-pager">
          <button aria-label="上一页回复" disabled={selected.page <= 1 || status === 'loading'} onClick={() => expand(false, selected.page - 1)}><ChevronLeft size={16} /></button>
          <form key={selected.page} onSubmit={event => {
            event.preventDefault()
            void expand(false, Number(new FormData(event.currentTarget).get('page')))
          }}>
            <input name="page" type="number" inputMode="numeric" aria-label="回复页码" required min={1} max={pageCount} defaultValue={selected.page} disabled={status === 'loading'} />
            <button type="submit" disabled={status === 'loading'}> / {pageCount} 页 · 跳转</button>
          </form>
          <button aria-label="下一页回复" disabled={selected.page >= pageCount || status === 'loading'} onClick={() => expand(false, selected.page + 1)}><ChevronRight size={16} /></button>
          <button disabled={status === 'loading'} onClick={() => setSelected(undefined)}>连续查看</button>
          {status === 'error' && <span role="alert">加载失败，请重试</span>}
        </div> : <>
          {remaining > 0 && <button className="comment-more" disabled={status === 'loading'} onClick={() => expand()}><PlusCircle className="size-3.5" />{status === 'loading' ? '加载中…' : status === 'error' ? '重新加载回复' : `展开${visible.length ? '另外 ' : ' '}${remaining} 条回复`}</button>}
          {pageCount > 1 && <button className="comment-more ms-3" disabled={status === 'loading'} onClick={() => expand(false, 1)}>分页查看</button>}
          {remaining > replyPageSize && <button className="comment-more ms-3" disabled={status === 'loading'} onClick={() => expand(true)}>连续加载 {Math.min(5, Math.ceil(remaining / replyPageSize))} 页</button>}
        </>}
      </CollapsibleContent>
    </>}
  </Collapsible>
}

function CommentActions({ node, canDelete, refresh }: { node: Comment; canDelete: boolean; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [pending, setPending] = useState(false)
  async function report(reason: string) {
    setPending(true)
    try {
      await apiRequest('reports', 'POST', { targetType: 'comment', targetId: node.id, reason })
      toast.success('举报已提交')
      setOpen(false)
    } catch (error) { toast.error(error instanceof Error ? error.message : '举报失败') }
    finally { setPending(false) }
  }
  return <Popover open={open} onOpenChange={next => { setOpen(next); setConfirm(false) }}>
    <PopoverTrigger className="ml-auto p-1 text-muted-foreground" aria-label="评论操作"><Ellipsis className="size-4" /></PopoverTrigger>
    <PopoverContent data-reader-panel="" align="end" className="flex w-40 flex-col p-1">
      {canDelete && <Button variant="ghost" size="sm" className="text-destructive" disabled={pending} onClick={async () => {
        if (!confirm) return setConfirm(true)
        setPending(true)
        if (await useSocialService.getState().deleteComment(node.id)) { setOpen(false); refresh() }
        setPending(false)
      }}>{confirm ? '确认删除这条评论' : '删除评论'}</Button>}
      {!canDelete && <><p className="px-3 py-2 text-xs text-muted-foreground">举报原因</p>{['垃圾广告', '人身攻击', '违法违规', '其他'].map(reason => <Button key={reason} disabled={pending} variant="ghost" size="sm" onClick={() => report(reason)}>{reason}</Button>)}</>}
    </PopoverContent>
  </Popover>
}
