import { ImagePlus, LoaderCircle, RotateCw, Send, Smile, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { CommentEditorHandle } from './CommentEditor'
import { apiRequest, assetUrl, getApiToken, saveSticker } from '@/lib/api'
import { readCommentDraft, saveCommentDraft } from '@/lib/comment-draft'
import type { commentUploads } from '@/lib/comment-uploads'
import { useSocialService } from '@/services/social.service'
import type { Comment } from '@/types'
import { commentMediaLimit, inlineComment, stickerLimit, stickerSlot, tiebaFaces, type CommentMedia } from '../../../shared/contracts/comment'
import { Textarea } from '@/components/ui/textarea'
import { circleTopics } from '../../../shared/contracts/comment'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const CommentEditor = lazy(() => import('./CommentEditor').catch(() => ({ default: BasicEditor })))

function BasicEditor({ ref, initial, stickers, placeholder, disabled, autoFocus, onText, onSubmit, onFiles }: import('./CommentEditor').EditorProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => ({
    insert: () => false,
    clear() { if (field.current) field.current.value = '' },
  }))
  return <Textarea ref={field} defaultValue={initial} placeholder={placeholder} disabled={disabled || !!stickers.length} autoFocus={autoFocus}
    onChange={event => onText(event.target.value.replaceAll(stickerSlot, ''), [])} onPaste={event => {
      const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'))
      if (files.length) { event.preventDefault(); onFiles(files) }
    }} onKeyDown={event => {
      if (!event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); onSubmit() }
    }} />
}

type Target = Pick<Comment, 'targetType' | 'targetId' | 'chapterId' | 'bookId' | 'paraIndex'> & { chapterVersion?: string }
export type Reply = { id: string; name: string }
type Attachment = { id: string; kind: CommentMedia['kind']; url?: string; file?: File; failed?: boolean; preview: string; percent?: number }

export function CommentComposer({ userId, target, placeholder, reply, onReply, onSent, editing }: {
  userId: string
  editing?: Comment
  target: Target; placeholder: string; reply: Reply | null; onReply: (reply: Reply | null) => void; onSent: (comment: Comment) => void
}) {
  const draftKey = `novelsite:comment:${JSON.stringify([userId, target.targetType, target.targetId, reply?.id])}` + (editing ? `:edit:${editing.id}:${editing.updatedAt}` : '')
  const [draft] = useState(() => readCommentDraft(draftKey))
  const canShare = target.targetType === 'chapter' && !reply && !editing
  const [topic, setTopic] = useState(canShare ? draft?.topic : undefined)
  const [draftVersion, setDraftVersion] = useState(draft?.chapterVersion ?? target.chapterVersion)
  const changed = !!draftVersion && !!target.chapterVersion && draftVersion !== target.chapterVersion
  const [initial] = useState(() => inlineComment(draft?.text ?? editing?.content ?? '', draft?.media ?? editing?.media))
  const [text, setText] = useState(initial.text)
  const [stickers, setStickers] = useState(initial.stickers)
  const [personal, setPersonal] = useState(false)
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<Attachment[]>(() => initial.images.map(item => ({ ...item, id: crypto.randomUUID(), preview: assetUrl(item.url) })))
  const [sending, setSending] = useState(false)
  const [saved, setSaved] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const input = useRef<CommentEditorHandle>(null)
  const picker = useRef<HTMLInputElement>(null)
  const kind = useRef<CommentMedia['kind']>('image')
  const attempt = useRef(draft?.attempt ?? null)
  const uploads = useRef<ReturnType<typeof commentUploads> | null>(null)
  const mounted = useRef(false)
  const active = useRef(new Map<string, AbortController>())
  const busy = useRef(false)
  const limit = commentMediaLimit(target.targetType)
  const full = items.length >= limit
  const enabled = !changed && !sending && text.length <= 1000 && stickers.length <= stickerLimit && (text.trim() || items.length) && items.every(item => item.url)
  const inlineFull = stickers.length >= stickerLimit

  useEffect(() => {
    mounted.current = true
    const requests = active.current
    return () => {
      mounted.current = false
      for (const [preview, controller] of requests) {
        controller.abort()
        URL.revokeObjectURL(preview)
      }
      requests.clear()
      uploads.current?.destroy()
      uploads.current = null
    }
  }, [])
  useEffect(() => {
    const media = [...stickers, ...items.flatMap(item => item.url ? [{ url: item.url, kind: item.kind }] : [])]
    saveCommentDraft(draftKey, { text, media, attempt: attempt.current, chapterVersion: draftVersion, topic })
  }, [draftKey, text, items, draftVersion, stickers, topic])
  useEffect(() => {
    if (!open || !personal) return
    const controller = new AbortController()
    apiRequest<string[]>('me/stickers', 'GET', undefined, controller.signal).then(setSaved).catch(() => {
      if (!controller.signal.aborted) toast.error('表情暂时无法加载')
    })
    return () => controller.abort()
  }, [open, personal])

  function pickFace(url: string) {
    if (sending) return
    if (tiebaFaces.has(url)) {
      if (inlineFull) return
      if (!input.current?.insert(url)) return toast.error('图文编辑器未就绪，请稍后重试')
    } else {
      if (full) return
      setItems(previous => [...previous, { id: crypto.randomUUID(), kind: 'sticker', url, preview: assetUrl(url) }])
    }
    setOpen(false)
    setSearch('')
  }

  function remove(item: Attachment) {
    active.current.get(item.preview)?.abort()
    active.current.delete(item.preview)
    if (item.file) URL.revokeObjectURL(item.preview)
    setItems(previous => previous.filter(entry => entry.id !== item.id))
  }

  async function upload(item: Attachment) {
    if (!item.file) return
    const controller = new AbortController()
    active.current.set(item.preview, controller)
    const update = (patch: Partial<Attachment>) => setItems(previous => previous.map(entry => entry.id === item.id ? { ...entry, ...patch } : entry))
    update({ failed: false, percent: 0 })
    const session = getApiToken()
    try {
      if (!session) throw new Error('请先登录')
      const { commentUploads } = await import('@/lib/comment-uploads')
      if (controller.signal.aborted || session !== getApiToken()) return
      uploads.current ??= commentUploads(session)
      const url = await uploads.current.upload(item.file, controller.signal, percent => update({ percent }))
      if (controller.signal.aborted || session !== getApiToken()) return
      if (item.kind === 'sticker') {
        setSaved(await saveSticker(url, true))
        if (controller.signal.aborted || session !== getApiToken()) return
      }
      update({ url })
    } catch (error) {
      if (controller.signal.aborted || session !== getApiToken()) return
      update({ failed: true })
      toast.error(error instanceof Error ? error.message : '上传失败')
    }
  }

  function attach(files: File[], type: CommentMedia['kind']) {
    if (sending || !files.length) return
    if (files.length > limit - items.length) return toast.error(`最多添加 ${limit} 张图片或表情`)
    if (files.some(file => !/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 4 * 1024 * 1024)) return toast.error('请使用 4MB 内的 PNG、JPG、WebP 或 GIF')
    for (const file of files) {
      const preview = URL.createObjectURL(file)
      const item = { id: preview, kind: type, file, preview }
      setItems(previous => [...previous, item])
      void upload(item)
    }
  }

  function select(type: CommentMedia['kind']) {
    kind.current = type
    setOpen(false)
    if (picker.current) picker.current.multiple = type === 'image' && limit > 1
    picker.current?.click()
  }

  async function submit() {
    if (!enabled || busy.current) return
    busy.current = true
    setSending(true)
    const data = { ...target, topic, content: text.trim(), replyToId: reply?.id, media: [...stickers, ...items.map(item => ({ url: item.url!, kind: item.kind }))] }
    const body = JSON.stringify(data)
    try {
      if (attempt.current?.body !== body) attempt.current = { body, id: crypto.randomUUID() }
      saveCommentDraft(draftKey, { text, media: data.media, attempt: attempt.current, chapterVersion: draftVersion, topic })
      const result = editing ? await apiRequest<Comment>(`comments/${editing.id}`, 'PATCH', { ...data, updatedAt: editing.updatedAt }) : await useSocialService.getState().addComment({ ...data, requestId: attempt.current.id })
      if (!result) return
      if (readCommentDraft(draftKey)?.attempt?.id === attempt.current.id) saveCommentDraft(draftKey, { text: '', media: [], attempt: null })
      if (!mounted.current) return
      attempt.current = null
      input.current?.clear()
      setTopic(undefined)
      setText('')
      setStickers([])
      items.forEach(remove)
      onReply(null)
      onSent(result)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存失败，请重试')
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return <div className="comment-compose rounded-lg border bg-background transition-colors focus-within:border-primary/60" data-drag={dragging} data-reply={!!(reply || editing?.replyToId)}
    onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
    onDrop={event => { event.preventDefault(); setDragging(false); attach(Array.from(event.dataTransfer.files), 'image') }}>
    {reply && <div className="flex items-center justify-between gap-2 px-3 pt-2 text-xs text-primary"><span className="truncate">回复 @{reply.name}</span><button aria-label="取消回复" onClick={() => onReply(null)}><X className="size-4" /></button></div>}
    {editing && <div className="flex items-center justify-between px-3 pt-2 text-xs text-primary">编辑评论<button disabled={sending} aria-label="取消编辑" onClick={() => { saveCommentDraft(draftKey, { text: '', media: [], attempt: null }); onReply(null) }}><X className="size-4" /></button></div>}
    {changed && <div className="px-3 pt-2 text-xs" role="status">正文已修订，请核对草稿对应的段落。<Button size="sm" variant="ghost" onClick={() => setDraftVersion(target.chapterVersion)}>已核对</Button></div>}
    {canShare && <div className="flex flex-wrap items-center gap-2 px-3 pt-2 text-xs text-muted-foreground">
      <Select value={topic ?? 'none'} disabled={sending} onValueChange={value => setTopic(value === 'none' ? undefined : value)}>
        <SelectTrigger size="sm" aria-label="同好广场话题"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="none">仅在本章讨论</SelectItem>{circleTopics.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
      </Select>
      {topic ? '发布后将在同好广场公开' : '选择话题可同步到同好广场'}
    </div>}
    <Suspense fallback={<div className="min-h-14 px-3 py-2 text-sm text-muted-foreground">{placeholder}</div>}>
      <CommentEditor ref={input} initial={initial.text} stickers={initial.stickers} disabled={sending} placeholder={placeholder} autoFocus={!!reply || !!editing}
        onText={(value, faces) => { setText(value); setStickers(faces) }} onFiles={files => attach(files, 'image')} onSubmit={submit} />
    </Suspense>
    <input ref={picker} hidden type="file" multiple={limit > 1} accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => {
      attach(Array.from(event.target.files ?? []), kind.current)
      event.target.value = ''
    }} />
    {items.length > 0 && <div className="flex flex-wrap gap-2 px-3 py-1">{items.map(item => <div key={item.id} className="relative size-14">
      <img src={item.preview} className="size-full rounded-md object-contain" alt={item.kind === 'image' ? '待发送图片' : '待发送表情'} />
      {!item.url && <div className="absolute inset-0 grid place-items-center rounded-md bg-black/55 text-white">{item.failed ? <button title="重试上传" aria-label="重试上传" onClick={() => upload(item)}><RotateCw className="size-5" /></button> : <span role="progressbar" aria-label="上传中" aria-valuenow={item.percent ?? 0} className="text-xs tabular-nums">{item.percent ?? 0}%</span>}</div>}
      <button className="absolute -top-1 -right-1 rounded-full bg-foreground p-0.5 text-background" disabled={sending} aria-label="移除附件" onClick={() => remove(item)}><X className="size-3" /></button>
    </div>)}</div>}
    <div className="flex items-center gap-0.5 px-1.5 py-1.5 text-muted-foreground">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild><Button variant="ghost" size="icon-sm" disabled={sending} title="贴吧表情" aria-label="插入表情"><Smile /></Button></PopoverTrigger>
        <PopoverContent align="start" side="top" className="comment-faces flex max-h-[min(52dvh,var(--radix-popover-content-available-height))] w-[min(342px,94vw)] flex-col gap-2 overflow-auto p-3" data-reader-panel="" data-vaul-no-drag="" onCloseAutoFocus={event => { if (!personal) event.preventDefault() }}>
          <div className="flex items-center gap-1 text-sm">
            <button className="px-1.5 py-1 aria-pressed:font-semibold aria-pressed:text-primary" aria-pressed={!personal} onClick={() => setPersonal(false)}>贴吧表情</button>
            <button className="px-1.5 py-1 aria-pressed:font-semibold aria-pressed:text-primary" aria-pressed={personal} onClick={() => setPersonal(true)}>我的收藏</button>
          </div>
          {(personal ? full : inlineFull) && <span role="status" className="text-xs text-muted-foreground">{personal ? '图片已满' : `最多插入 ${stickerLimit} 个行内表情`}</span>}
          {!personal ? <><input type="search" className="w-full rounded-md bg-muted px-3 py-1.5 text-sm" value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索贴吧表情" aria-label="搜索贴吧表情" />
            <div className="grid grid-cols-7 gap-1 overflow-y-auto overscroll-contain">{Array.from(tiebaFaces, ([url, name]) => name.includes(search.trim()) && <button key={url} disabled={inlineFull} title={name} aria-label={name} onClick={() => pickFace(url)} className="aspect-square rounded-md p-1 transition-transform hover:scale-110 hover:bg-muted active:scale-95 disabled:opacity-50"><img src={url} alt={name} className="size-full object-contain" /></button>)}
              {![...tiebaFaces.values()].some(name => name.includes(search.trim())) && <span className="col-span-full py-4 text-center text-sm text-muted-foreground">没有匹配的表情</span>}
            </div></> : <><Button variant="ghost" size="sm" disabled={full} onClick={() => select('sticker')}><ImagePlus />上传表情</Button>
          <div className="grid grid-cols-4 gap-2 overflow-auto p-1">{saved.map(url => <div key={url} className="relative">
            <button aria-label="插入收藏表情" className="aspect-square w-full rounded hover:bg-muted" disabled={full} onClick={() => pickFace(url)}><img src={assetUrl(url)} loading="lazy" alt="收藏表情" className="size-full object-contain" /></button>
            <button aria-label="移除收藏" className="absolute -top-1 -right-1 rounded-full bg-muted p-0.5" onClick={() => saveSticker(url, false).then(setSaved).catch(() => toast.error('移除失败'))}><X className="size-3" /></button>
          </div>)}</div>
          {!saved.length && <p className="py-6 text-center text-xs text-muted-foreground">还没有收藏表情</p>}</>}
        </PopoverContent>
      </Popover>
      <Button variant="ghost" size="icon-sm" disabled={sending || full} aria-label="添加图片" title="添加图片" onClick={() => select('image')}><ImagePlus /></Button>
      <span className={`ml-auto mr-2 text-[11px] tabular-nums ${text.length > 1000 ? 'text-destructive' : ''}`}>{text.length}/1000</span>
      <Button size="sm" disabled={!enabled} onClick={submit}>{sending ? <LoaderCircle className="animate-spin" /> : <Send />}{editing ? '保存' : reply ? '回复' : '发布'}</Button>
    </div>
  </div>
}
