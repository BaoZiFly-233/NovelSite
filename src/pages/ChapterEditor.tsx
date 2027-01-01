import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Expand, Save, Send } from 'lucide-react'
import { toast } from 'sonner'
import { BookCover } from '@/components/common/BookCover'
import { TimeAgo } from '@/components/common/TimeAgo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PanelSelect } from '@/components/ui/panel-select'
import { Textarea } from '@/components/ui/textarea'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { ApiError, apiPublishChapter, apiRequest, getApiToken } from '@/lib/api'
import { RouteLink as Link } from '@/lib/RouteLink'
import { conflictPreview } from '@/lib/paragraph-diff'
import { countWords } from '@/lib/utils'
import { readDraft, useBookService, type Draft } from '@/services/book.service'
import type { Book, Chapter } from '@/types'
import { chapterContentError } from '../../shared/contracts/content-rules'
import { equalArt, moveArt, splitParagraphs } from '../../shared/contracts/illustrations'
import type { Illustration } from '../../shared/contracts/reader'
import { DraftConflictComparison, DraftTools } from './DraftTools'
import { IllustrationEditor } from './IllustrationEditor'
import { ManuscriptBox } from './ManuscriptBox'
import { ChapterHistory } from './ChapterHistory'
import { SubmitButton } from './SubmissionTools'
import { WritingGoal } from './WritingGoal'

function measureManuscript(content: string) {
  return {
    words: countWords(content),
    paragraphs: splitParagraphs(content).length,
  }
}

export default function ChapterEditor({
  focused = false,
  review,
  onReviewRequired,
  draftKey,
  book,
  onPublished,
  books,
  onBookChange,
}: {
  focused?: boolean
  book: Book
  review: boolean
  onReviewRequired: () => void
  draftKey: string
  onPublished: (chapter: Chapter) => void
  books: { id: string; title: string }[]
  onBookChange: (id: string) => void
}) {
  const bookId = book.id
  const { ask, confirmation } = useConfirmation()
  const [draft] = useState(() => readDraft(draftKey))
  const pending = useRef<Draft | undefined>(draft)
  const [publicationPending, setPublicationPending] = useState(!!draft?.requestId)
  const [session] = useState(getApiToken)
  const path = 'creator/drafts/' + encodeURIComponent(bookId)
  const [sync, setSync] = useState<'loading' | 'offline' | 'dirty' | 'saving' | 'saved' | 'conflict'>('loading')
  const [remote, setRemote] = useState<Draft | null>(null)
  const remotePreview = useMemo(() => conflictPreview(remote?.content ?? ''), [remote?.content])
  const version = useRef(draft?.baseVersion ?? null)
  const busy = useRef(false)
  const edited = useRef(false)
  const alive = useRef(true)
  const [publishing, setPublishing] = useState(false)
  const [title, setTitle] = useState(draft?.title ?? '')
  const [content, setContent] = useState(draft?.content ?? '')
  const [illustrations, setIllustrations] = useState<Illustration[]>(draft?.illustrations ?? [])
  const [uploading, setUploading] = useState(false)
  const matchesEditor = (value?: Draft | null) => value?.title === title && value.content === content && equalArt(value.illustrations, illustrations)
  const [savedAt, setSavedAt] = useState<string | null>(draft?.updatedAt ?? null)
  const measuredContent = useRef(draft?.content ?? '')
  const [stats, setStats] = useState(() => measureManuscript(draft?.content ?? ''))
  const [writingGoal, setWritingGoal] = useState<number | null>(null)

  function refreshStats(nextContent: string) {
    if (nextContent === measuredContent.current) return
    measuredContent.current = nextContent
    const measured = measureManuscript(nextContent)
    setStats(previous => previous.words === measured.words && previous.paragraphs === measured.paragraphs ? previous : measured)
  }

  function save(synced = false) {
    refreshStats(content)
    const updatedAt = new Date().toISOString()
    try {
      const previous = pending.current
      const requestId = matchesEditor(previous) ? previous?.requestId : undefined
      pending.current = { title, content, illustrations, updatedAt, requestId, baseVersion: version.current, synced }
      useBookService.getState().saveDraft(draftKey, pending.current)
      setSavedAt(updatedAt)
    } catch {
      setSavedAt(null)
      toast.error('未能保存本机草稿，请先备份正文')
    }
  }

  function change(nextTitle: string, nextContent: string, pictures?: Illustration[]) {
    if (pending.current?.requestId) return
    edited.current = true
    setTitle(nextTitle)
    setContent(nextContent)
    setIllustrations(pictures ?? moveArt(illustrations, content, nextContent))
    setSavedAt(null)
    setSync(previous => previous === 'saved' ? 'dirty' : previous)
  }

  function adopt(value: Draft | null) {
    setPublicationPending(false)
    version.current = value?.updatedAt ?? null
    edited.current = false
    setTitle(value?.title ?? '')
    setContent(value?.content ?? '')
    setIllustrations(value?.illustrations ?? [])
    setSavedAt(value?.updatedAt ?? null)
    refreshStats(value?.content ?? '')
    pending.current = value ? { ...value, baseVersion: value.updatedAt, synced: true } : undefined
    try {
      if (pending.current) useBookService.getState().saveDraft(draftKey, pending.current)
      else useBookService.getState().clearDraft(draftKey)
    } catch { toast.warning('本机副本更新失败') }
    setSync('saved')
  }

  const reconcile = useEffectEvent((value: Draft | null) => {
    const prior = pending.current
    if (!edited.current && !prior?.requestId && (!prior || prior.synced)) return adopt(value)
    if (prior?.requestId) {
      setRemote(value)
      setSync('conflict')
    } else if (value && matchesEditor(value)) {
      version.current = value.updatedAt
      save(true)
      setSync('saved')
    } else if ((value?.updatedAt ?? null) !== version.current || prior?.requestId) {
      setRemote(value)
      setSync('conflict')
    } else setSync('dirty')
  })

  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    if (session === getApiToken()) {
      void apiRequest<Draft | null>(path, 'GET', undefined, controller.signal).then(value => {
        if (!controller.signal.aborted) reconcile(value)
      }).catch(() => { if (!controller.signal.aborted) setSync('offline') })
    }
    return () => { controller.abort(); alive.current = false }
  }, [path, refresh, session])

  function retry() {
    setSync('loading')
    setRefresh(previous => previous + 1)
  }

  useEffect(() => {
    if (sync !== 'offline') return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [sync])

  const acknowledge = useEffectEvent((result: Draft) => {
    version.current = result.updatedAt
    const matches = matchesEditor(result)
    edited.current = !matches
    save(matches)
    setSync(matches ? 'saved' : 'dirty')
  })

  useEffect(() => {
    if (sync !== 'dirty' || publishing || pending.current?.requestId) return
    const timer = window.setTimeout(() => {
      if (busy.current || session !== getApiToken()) return
      busy.current = true
      setSync('saving')
      void apiRequest<Draft>(path, 'PUT', { title, content, illustrations, baseVersion: version.current }).then(value => {
        if (alive.current && session === getApiToken()) acknowledge(value)
      }).catch(error => {
        if (!alive.current || session !== getApiToken()) return
        if (error instanceof ApiError && error.code === 'DRAFT_CONFLICT') retry()
        else setSync('offline')
      }).finally(() => { busy.current = false })
    }, 1600)
    return () => window.clearTimeout(timer)
  }, [sync, title, content, illustrations, path, publishing, session])

  const flush = useEffectEvent(() => {
    if (publishing || (!title && !content && !illustrations.length && !pending.current)) return
    if (!matchesEditor(pending.current)) save()
  })
  useEffect(() => {
    const onHide = () => flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      flush()
    }
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(() => flush(), 800)
    return () => window.clearTimeout(timer)
  }, [title, content, illustrations])

  async function publish() {
    if (publishing || busy.current || sync === 'loading' || (sync === 'conflict' && !pending.current?.requestId) || session !== getApiToken() || !title.trim() || !content.trim()) return
    const message = chapterContentError(content)
    if (message) return toast.error(message)
    const previous = pending.current
    const existingId = matchesEditor(previous) ? previous?.requestId : undefined
    const requestId = existingId ?? crypto.randomUUID()
    busy.current = true
    save()
    setPublishing(true)
    try {
      if (!existingId) {
        const result = await apiRequest<Draft>(path, 'PUT', { title: title.trim(), content, illustrations, baseVersion: version.current })
        version.current = result.updatedAt
      }
      if (!alive.current || session !== getApiToken()) throw new Error('登录账号或作品已更改')
      pending.current = { title, content, illustrations, requestId, updatedAt: new Date().toISOString(), baseVersion: version.current }
      setPublicationPending(true)
      useBookService.getState().saveDraft(draftKey, pending.current)
      const chapter = await apiPublishChapter(bookId, title.trim(), content, requestId, illustrations)
      const store = useBookService.getState()
      try {
        if (readDraft(draftKey)?.requestId === requestId) store.clearDraft(draftKey)
      } catch { toast.warning('章节已发布，本机草稿未能清除') }
      if (!alive.current || session !== getApiToken()) return
      onPublished(chapter)
      pending.current = undefined
      setPublicationPending(false)
      version.current = null
      edited.current = false
      setSync('saved')
      setTitle('')
      setContent('')
      setIllustrations([])
      refreshStats('')
      setWritingGoal(null)
      setSavedAt(null)
      toast.success('章节已发布', { description: chapter.title })
    } catch (err) {
      if (!alive.current || session !== getApiToken()) return
      if (err instanceof ApiError && err.code === 'REVIEW_REQUIRED') {
        pending.current = undefined
        setPublicationPending(false)
        save()
        onReviewRequired()
        retry()
        toast.info('作品现在需要双审，已保留草稿，请提交审核')
        return
      }
      if (err instanceof ApiError && err.code === 'DRAFT_CONFLICT') retry()
      else setSync('offline')
      toast.error('未确认发布，请先核对目录', { description: err instanceof Error ? err.message : '请稍后重试' })
    } finally {
      busy.current = false
      setPublishing(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className={focused ? 'mx-auto max-w-4xl' : 'grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]'}>
        {confirmation}
        <div className="min-w-0 rounded-3xl border border-border/70 bg-card p-4 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{focused ? '专注写作' : '章节草稿'}</h2>
            {publishing || uploading ? <span role="status" className="text-xs text-muted-foreground">正在处理稿件…</span> :
              <Button asChild size="sm" variant="ghost"><Link onClick={() => { if (!matchesEditor(pending.current) && edited.current) save() }} to={focused ? `/creator?tab=write&book=${encodeURIComponent(bookId)}` : `/creator/write/${encodeURIComponent(bookId)}`}>
                {focused ? <><ArrowLeft />返回创作中心</> : <><Expand />专注写作</>}
              </Link></Button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
            <div className="space-y-1.5">
              <Label>作品</Label>
              <PanelSelect label="作品" value={bookId} disabled={publishing || uploading} onChange={onBookChange}
                items={books.map(book => ({ value: book.id, label: book.title }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-title">章节标题</Label>
              <Input disabled={publishing || publicationPending} id="ch-title" value={title} onChange={(event) => change(event.target.value, content)} placeholder="如：第一章 山中一日" maxLength={80} />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div role="status" className="text-xs text-muted-foreground">
              {{ loading: '核对云端草稿中…', saving: '同步中…', dirty: '待同步', conflict: '版本冲突', saved: '已与云端同步', offline: '云端同步中断' }[sync]}
              {sync === 'offline' && <Button variant="link" size="xs" onClick={retry} disabled={publishing}>重新同步</Button>}
            </div>
            <DraftTools path={path} title={title} content={content} illustrations={illustrations} disabled={publishing || uploading || publicationPending || sync === 'loading' || sync === 'conflict'} onRestore={change} />
          </div>
          {sync === 'conflict' && <div className="mt-3 rounded-lg border p-4 text-sm [overflow-wrap:anywhere]">
            <div role="alert">
              <strong>本机和云端的草稿不同，请先核对版本和已发布目录。</strong>
              <p className="mt-2">{remote ? `云端 · ${remote.title || '无标题'}` : '云端没有这份草稿，可能已发布或删除。'}</p>
            </div>
            {remotePreview && <pre className="my-2 max-h-48 overflow-auto font-sans whitespace-pre-wrap">{remotePreview}</pre>}
            <div className="flex flex-wrap gap-2">
              {remote && <DraftConflictComparison remote={remote} local={{ title, content, illustrations }} />}
              {publicationPending ? <Button size="sm" disabled={publishing} onClick={publish}>核对原发布请求</Button> :
                <Button size="sm" onClick={() => { version.current = remote?.updatedAt ?? null; save(); setSync('dirty') }}>保留本机并同步</Button>}
              <Button size="sm" variant="outline" disabled={publishing || publicationPending} onClick={() => ask({ title: '放弃本机修改？', description: '将以云端草稿为准，未同步的修改将丢失。', action: '放弃修改', destructive: true }, () => adopt(remote))}>放弃本机修改</Button>
            </div>
          </div>}
          <Textarea
            disabled={publishing || publicationPending}
            value={content}
            onChange={(event) => change(title, event.target.value)}
            placeholder="在这里写作。每行一段，发布时会自动按段落切分。"
            rows={focused ? 26 : 18}
            className="mt-4 resize-y text-base leading-relaxed"
          />
          <IllustrationEditor content={content} illustrations={illustrations} disabled={publishing || publicationPending || sync === 'loading' || sync === 'conflict'} onBusy={setUploading} onChange={pictures => change(title, content, pictures)} />
          {publicationPending && <p className="mt-2 text-sm text-muted-foreground" role="status">上次发布尚未确认，正文已暂时锁定。点击核对并重试，将沿用原请求避免重复发布。</p>}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <p>
                {stats.words} 字 · {stats.paragraphs} 段
                {savedAt && <span className="ml-2">草稿已保存 <TimeAgo date={savedAt} /></span>}
              </p>
              <WritingGoal words={stats.words} goal={writingGoal} onChange={setWritingGoal} />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => save(sync === 'saved')} disabled={publishing}>
                <Save className="size-3.5" />
                保存草稿
              </Button>
              {review && !publicationPending ? <SubmitButton bookId={bookId} draft={{ kind: 'chapter', title, content, illustrations }}
                disabled={publishing || uploading || ['loading', 'saving', 'conflict'].includes(sync) || !title.trim() || !content.trim()} /> :
              <Button size="sm" disabled={publishing || uploading || ['loading', 'saving', 'conflict'].includes(sync) || !title.trim() || !content.trim()} onClick={publish}>
                <Send className="size-3.5" />
                {publishing ? '发布中…' : publicationPending ? '核对并重试原请求' : '发布章节'}
              </Button>}
            </div>
          </div>
        </div>

        {!focused && <aside className="min-w-0 space-y-4">
          <ManuscriptBox review={review} bookId={bookId} title={title} content={content} illustrations={illustrations} disabled={publishing || uploading || publicationPending || ['loading', 'conflict'].includes(sync)} onRestore={change} onPublished={onPublished} />
          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">发布提示</h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
              <li>· 每行会成为一个段落，阅读页支持点击段落发段评。</li>
              <li>{review ? '· 双审通过后按所选方式发布，进度见投稿记录。' : '· 发布后可以在书页与阅读页立即看到。'}</li>
              <li>· 云端保留最近 20 次修订。</li>
            </ul>
          </div>
          {book && (
            <div className="rounded-lg border border-border/70 bg-card p-4">
              <h3 className="text-base font-bold">当前作品</h3>
              <div className="mt-3 flex gap-3">
                <BookCover book={book} size="xs" zoom />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{book.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{book.chapters} 章 · {book.status === 'done' ? '完结' : '连载'}</p>
                  <Button asChild variant="link" size="xs" className="mt-1 px-0">
                    <Link to={`/book/${book.id}`}>查看书页</Link>
                  </Button>
                </div>
              </div>
            </div>
          )}
        </aside>}
      </div>
      {!focused && <ChapterHistory key={bookId} review={review} bookId={bookId} />}
    </div>
  )
}
