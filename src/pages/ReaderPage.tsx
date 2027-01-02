import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Feather,
  Focus,
  Headphones,
  LoaderCircle,
  List,
  MessageCircle,
  MessageSquareText,
  Moon,
  Pause,
  Play,
  Settings,
  Square,
  Sun,
} from 'lucide-react'
import { type CSSProperties, createRef, Fragment, lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { assetUrl } from '@/lib/api'
import { splitChapterTitle } from '@/lib/chapter-title'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useLocation, useNavigationType, useParams, useSearchParams } from 'react-router'
import type { ChapterHit } from '@/lib/chapter-find'
import { useMotionMode } from '@/lib/route-motion'
import { ReaderBuffer } from '@/components/reader/ReaderBuffer'
import { prepareImage, useReaderTransition } from '@/hooks/use-reader-transition'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/EmptyState'
import { SectionErrorBoundary } from '@/components/common/SectionErrorBoundary'
import { canPrefetch, preloadOnIntent } from '@/lib/preload'
import { ChapterComments } from '@/components/reader/ChapterComments'
import { ComicNavigator, ComicPages, type ComicTurn } from '@/components/reader/ComicPages'
import { DanmakuLayer } from '@/components/reader/DanmakuLayer'
import { SelectionToolbar } from '@/components/reader/SelectionToolbar'
import { Button } from '@/components/ui/button'
import { MaterialButton } from '@/components/ui/material-button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useOpened } from '@/hooks/use-opened'
import { galleryIntent, useChapterGallery } from '@/hooks/use-chapter-gallery'
import { useReaderPaper } from '@/hooks/use-reader-paper'
import { isNightPaper } from '@/lib/reader-paper'
import { useUIStore } from '@/services/ui.service'
import { useTts } from '@/hooks/use-tts'
import { findFont, loadReaderFont } from '@/lib/fonts'
import { cn } from '@/lib/utils'
import { useBook, useChapter } from '@/services/book.service'
import { useContentSnapshot } from '@/lib/content-context'
import { useReadingPercent, useReadingPosition, type ReadingProgressSource } from '@/hooks/use-reading-position'
import { useBookmarkToggle, useChapterBookmarks } from '@/hooks/use-chapter-bookmarks'
import { loadBookProgress, loadChapterNotes, useReaderService } from '@/services/reader.service'
import { useParaStats } from '@/services/social.service'
import { useCurrentUser } from '@/services/user.service'
import type { Note } from '@/types'
import { fetchChapter } from '@/lib/chapter-cache'
import '@/components/reader/reader.css'

const loadToc = () => import('@/components/reader/TocSheet').then(module => ({ default: module.TocSheet }))
const loadSettings = () => import('@/components/reader/ReaderSettingsPanel').then(module => ({ default: module.ReaderSettingsPanel }))
const loadDiscussion = () => import('@/components/reader/ParaCommentPanel')
const TocSheet = lazy(loadToc)
const ReaderSettingsPanel = lazy(loadSettings)
const DiscussionDrawer = lazy(loadDiscussion)
const QuoteShareDialog = lazy(() => import('@/components/reader/QuoteShareDialog').then(module => ({ default: module.QuoteShareDialog })))

/** 保持笔记范围不变，查找命中可跨越笔记与段评前的末尾文字。 */
function renderMarks(text: string, notes: Note[], hit: ChapterHit | undefined, from: number, to = text.length) {
  function fragment(start: number, end: number) {
    if (!hit || hit.offset >= end || hit.end <= start || end <= start) return text.slice(start, end)
    const left = Math.max(start, hit.offset)
    const right = Math.min(end, hit.end)
    return <>{text.slice(start, left)}<mark data-chapter-hit="" className="rounded-sm bg-primary text-primary-foreground">{text.slice(left, right)}</mark>{text.slice(right, end)}</>
  }
  if (!notes.length) return fragment(from, to)
  const ranges = notes.flatMap(note => {
    const start = note.startOffset ?? text.indexOf(note.text)
    const end = note.endOffset ?? start + note.text.length
    return start >= 0 && end > start && start < to && end > from && text.slice(start, end) === note.text
      ? [{ start: Math.max(start, from), end: Math.min(end, to) }] : []
  }).sort((left, right) => left.start - right.start)
  const merged: { start: number; end: number }[] = []
  for (const range of ranges) {
    const previous = merged.at(-1)
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end)
    else merged.push({ ...range })
  }
  const parts: React.ReactNode[] = []
  let offset = from
  for (const range of merged) {
    parts.push(<Fragment key={range.start}>{fragment(offset, range.start)}<mark className="reader-mark">{fragment(range.start, range.end)}</mark></Fragment>)
    offset = range.end
  }
  parts.push(<Fragment key="end">{fragment(offset, to)}</Fragment>)
  return parts
}

export default function ReaderPage() {
  const { bookId, chapterId } = useParams()
  const book = useBook(bookId)
  const chapter = useChapter(bookId, chapterId)
  const reading = !!chapter
  useEffect(() => {
    if (!reading) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') useReaderService.getState().logReading(1)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [reading])
  const comic = book?.format === 'comic' && !!chapter?.illustrations?.length
  const [searchParams] = useSearchParams()
  const paragraph = searchParams.get('para')
  const noteTarget = paragraph && /^\d+$/.test(paragraph) ? paragraph : null
  const location = useLocation()
  const historyAction = useNavigationType()
  const entry = historyAction === 'POP' ? undefined : location.state?.readerEntry
  const buffer = useRef<ReaderBuffer>(null)
  const motion = useMotionMode()
  const navigation = useContentSnapshot()?.navigation
  const openGallery = useChapterGallery(chapterId)
  const artwork = useMemo(() => {
    const groups = new Map<string, React.ReactNode[]>()
    if (comic) return groups
    chapter?.illustrations?.forEach((picture, index) => {
      const key = `${picture.anchor}:${picture.position}`
      const group = groups.get(key) ?? []
      group.push(<figure key={index} data-reveal="block" className="my-5 max-w-full" style={{ width: `${picture.sizePercent || 100}%`, marginInline: picture.align === 'left' ? '0 auto' : picture.align === 'right' ? 'auto 0' : 'auto' }}>
        <button type="button" className="reader-illustration block w-full cursor-zoom-in focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`放大查看${picture.caption || `第 ${index + 1} 张图片`}`} aria-haspopup="dialog"
          {...galleryIntent} onClick={event => void openGallery(event.currentTarget)}>
          <img src={assetUrl(picture.url)} width={picture.width} height={picture.height} alt={picture.caption || '章节插画'} loading="lazy" decoding="async" className="h-auto w-full" />
        </button>
        {picture.caption && <figcaption className="mt-2 text-center text-sm opacity-75">{picture.caption}</figcaption>}
      </figure>)
      groups.set(key, group)
    })
    return groups
  }, [comic, chapter?.illustrations, openGallery])
  const me = useCurrentUser()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const viewerId = me?.id
  const [restored, setRestored] = useState<{ viewerId: string; bookId: string }>()
  const bookContextReady = !viewerId || (restored?.viewerId === viewerId && restored.bookId === bookId)
  useEffect(() => {
    if (!viewerId || !bookId) return
    let cancelled = false
    void loadBookProgress(bookId).then(() => {
      if (!cancelled) setRestored({ viewerId, bookId })
    })
    return () => { cancelled = true }
  }, [viewerId, bookId])

  useEffect(() => {
    if (!viewerId || !bookId || !chapterId || comic) return
    const controller = new AbortController()
    const load = () => {
      if (controller.signal.aborted) return
      void loadChapterNotes(bookId, chapterId, controller.signal, noteTarget !== null).catch(() => {
        if (!controller.signal.aborted) toast.error('划线加载失败', { id: 'chapter-notes', action: { label: '重试', onClick: load } })
      })
    }
    load()
    return () => {
      controller.abort()
      toast.dismiss('chapter-notes')
    }
  }, [viewerId, bookId, chapterId, comic, noteTarget])

  const settings = useReaderService((s) => s.settings)
  const setSetting = useReaderService((s) => s.setSetting)
  const customFonts = useReaderService((s) => s.customFonts)
  const notes = useReaderService((s) => s.notes)
  const stats = useParaStats(chapter?.id ?? '')

  const [selected, setSelected] = useState<{ chapterId?: string; target: string | null; index: number | null }>()
  const [tool, setTool] = useState<'toc' | 'settings' | null>(null)
  const [quiet, setQuiet] = useState(false)
  const target = searchParams.get('p')
  const linkedPara = target !== null && /^\d+$/.test(target) && chapter?.paragraphs[Number(target)] ? Number(target) : null
  const activePara = quiet ? null : selected && selected.chapterId === chapterId && selected.target === target ? selected.index : linkedPara
  const setActivePara = useCallback((index: number | null) => setSelected({ chapterId, target, index }), [chapterId, target])
  const openTool = useCallback((name: 'toc' | 'settings') => {
    setActivePara(null)
    setTool(name)
  }, [setActivePara])
  const paged = comic ? settings.comicMode === 'single' : settings.readingMode === 'page'
  const { pending: locating, jump, items } = useChapterBookmarks(chapter, viewerId, comic)
  const positionTarget = jump
    ? jump.position && jump.position.kind !== 'start' ? String(jump.position.index) : 'start'
    : target ?? noteTarget ?? (searchParams.get('entry') === 'start' ? 'start' : entry ?? null)
  const { progress: readingProgress, barVisible, page, seek, seekText, capture, positionReady } = useReadingPosition(
    chapter, positionTarget, comic ? settings.comicMode : undefined, bookContextReady && !locating, jump, buffer,
  )
  const locationKey = useLocation().key
  const findScope = JSON.stringify([viewerId, bookId, chapterId, chapter?.version])
  const [hit, setHit] = useState<(ChapterHit & { scope: string })>()
  if (hit && hit.scope !== findScope + locationKey) setHit(undefined)
  useEffect(() => {
    if (!hit || !positionReady) return
    const frame = requestAnimationFrame(() => seekText.current(hit.index, hit.offset))
    return () => cancelAnimationFrame(frame)
  }, [hit, positionReady, seekText])
  const { bookmarked, toggle: toggleBookmark } = useBookmarkToggle(chapter, viewerId, positionReady ? items : undefined, capture, page, jump?.id)
  const pageCount = chapter?.illustrations?.length ?? 0
  const comicTurn = useMemo(() => chapterId && settings.comicMode === 'single' ? createRef<ComicTurn>() : null, [chapterId, settings.comicMode])
  const idleTurn = useRef<ComicTurn>(null)
  const commitPage = useCallback((index: number, discuss = false) => {
    seek.current(index)
    setActivePara(discuss ? index : null)
  }, [seek, setActivePara])
  const { step: turnPage, seekPage, waiting, goChapter, chapterLink } = useReaderTransition({
    chapter, navigation, page, comic, paged, animate: motion === 'full', smooth: settings.smoothPage !== false,
    turnRef: comicTurn ?? idleTurn, buffer, seek: commitPage,
  })
  const [share, setShare] = useState<{ paraIndex: number; text: string } | null>(null)
  const discussionMounted = useOpened(activePara !== null)
  const tocMounted = useOpened(tool === 'toc')
  const settingsMounted = useOpened(tool === 'settings')
  const quoteMounted = useOpened(share !== null)
  const [dmText, setDmText] = useState('')
  const contentRef = useRef<HTMLElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const prev = navigation?.prev
  const next = navigation?.next
  const nextId = next?.id
  useEffect(() => {
    if (!nextId) return
    let requested = false
    let cancelled = false
    const check = () => {
      if (requested || readingProgress.get() < 70 || !canPrefetch()) return
      requested = true
      void fetchChapter(nextId).then(payload => {
        const first = payload.chapter.illustrations?.[0]
        if (!cancelled && comic && first && canPrefetch()) return prepareImage(first.url)
      }).catch(() => undefined)
    }
    check()
    const unsubscribe = readingProgress.subscribe(check)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      cancelled = true
      unsubscribe()
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [comic, nextId, readingProgress])
  const font = findFont(settings.fontId, customFonts)
  useEffect(() => {
    if (comic) return
    void loadReaderFont(settings.fontId).catch(() => toast.error('字体加载失败，将使用系统字体'))
  }, [comic, settings.fontId])
  const tts = useTts(chapter?.paragraphs ?? [], settings.ttsRate)
  useEffect(() => {
    if (!settings.ttsFollow || tts.currentIndex === null || tts.paused) return
    const paragraph = contentRef.current?.querySelector<HTMLElement>(`[data-reader-live] [data-para="${tts.currentIndex}"]`)
    if (!paragraph) return
    const bounds = paragraph.getBoundingClientRect()
    if (bounds.top < 64 || bounds.bottom > window.innerHeight - 100) paragraph.scrollIntoView({ block: 'center', behavior: motion === 'full' ? 'smooth' : 'instant' })
  }, [tts.currentIndex, tts.paused, settings.ttsFollow, motion])
  const paper = useReaderPaper()
  const isDark = isNightPaper(paper)

  const chapterNotes = useMemo(
    () => (chapter ? notes.filter((n) => n.chapterId === chapter.id) : []),
    [notes, chapter],
  )
  const notesByParagraph = useMemo(() => {
    const groups = new Map<number, Note[]>()
    for (const note of chapterNotes) {
      const notes = groups.get(note.paraIndex) ?? []
      notes.push(note)
      groups.set(note.paraIndex, notes)
    }
    return groups
  }, [chapterNotes])
  const selectParagraph = useCallback((index: number) => {
    setSelected(previous => {
      const current = previous && previous.chapterId === chapterId && previous.target === target ? previous.index : linkedPara
      return { chapterId, target, index: current === index ? null : index }
    })
  }, [chapterId, target, linkedPara])



  const toggleNight = useUIStore(state => state.toggleTheme)

  // 快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null
      if (e.defaultPrevented || e.isComposing || el?.isContentEditable || el?.closest('textarea,input,select,[role="slider"]')) return
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]:not([data-reader-panel="discussion"]), [role="listbox"]')) return
      const k = e.key.toLowerCase()
      if (el?.closest('[data-reader-panel], [role="radiogroup"]') || (!isDesktop && activePara !== null)) return
      if (k === ' ' && el?.closest('button,a')) return
      if ((paged || comic) && (k === 'arrowleft' || k === 'pageup' || k === 'arrowright' || k === 'pagedown' || k === ' ')) { e.preventDefault(); turnPage(k === 'arrowleft' || k === 'pageup' || e.shiftKey ? -1 : 1) }
      else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); turnPage(k === 'arrowleft' ? -1 : 1) }
      else if (k === 't') openTool('toc')
      else if (k === 's') openTool('settings')
      else if (k === 'n') toggleNight()
      else if (k === 'f') setQuiet(value => !value)
      else if (k === 'b') toggleBookmark()
      else if (k === 'escape') setActivePara(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnPage, prev?.id, next?.id, book?.id, chapter?.id, isDark, setActivePara, paged, comic, page, pageCount, motion, settings.smoothPage, openTool, toggleBookmark, activePara, isDesktop])

  if (!book) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4">
        <p className="text-lg">没有找到这本书</p>
        <Button asChild variant="outline">
          <Link to="/browse">去书库看看</Link>
        </Button>
      </div>
    )
  }

  if (!chapter) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4">
        <p className="text-lg">这一章不存在或已被删除</p>
        <Button asChild variant="outline">
          <Link to={`/book/${book.id}`}>返回书页</Link>
        </Button>
      </div>
    )
  }

  const heading = splitChapterTitle(chapter.title)
  const sendDanmaku = async () => {
    const text = dmText.trim()
    if (!text) return
    if (!me) {
      toast.error('请先登录')
      return
    }
    if (!await useReaderService.getState().addDanmaku(chapter.id, comic ? page : activePara ?? 0, text)) return
    setDmText('')
    if (!settings.danmaku) setSetting('danmaku', true)
    toast.success('弹幕已发送')
  }

  const addNote = async (paraIndex: number, text: string, thought: string, startOffset: number, endOffset: number) => {
    const saved = await useReaderService.getState().addNote({
      bookId: book.id,
      chapterId: chapter.id,
      chapterIndex: chapter.index,
      chapterTitle: chapter.title,
      paraIndex,
      startOffset,
      endOffset,
      text,
      thought,
    })
    if (saved) toast.success(`已${thought ? '保存笔记' : '划线'}`)
    return saved
  }

  return (
    <div className="reader-root relative min-h-svh overflow-x-clip" data-theme={paper} data-quiet={quiet || undefined}>
      {/* 阅读进度 */}
      <ReadingProgressBar progress={readingProgress} comic={comic} />

      <div className="reader-layout" data-single={comic && paged || undefined} style={{ '--page-width': `${settings.pageWidth}px` } as CSSProperties}>
      {/* 顶栏 */}
      <header
        className={cn(
          'reader-tools sticky top-2 z-40 flex h-12 items-center gap-0.5 rounded-full border border-border/60 bg-background/95 px-1.5 shadow-sm backdrop-blur-md transition-transform duration-300 focus-within:translate-y-0 sm:gap-2 sm:px-3',
          barVisible || paged ? 'translate-y-0' : '-translate-y-[calc(100%+16px)]',
        )}
      >
        <Button variant="ghost" size="icon" asChild aria-label="返回书页">
          <Link to={`/book/${book.id}`}>
            <ChevronLeft className="size-4" />
          </Link>
        </Button>
        <Button variant="ghost" size="icon" {...preloadOnIntent(loadToc)} onClick={() => openTool('toc')} aria-label="目录 (T)" title="目录">
          <List className="size-4" />
        </Button>
        <div className="reader-title min-w-0 flex-1 px-1">
          <p className="truncate text-sm font-medium">{book.title}</p>
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            {chapter.volume && <span className="max-w-[35%] truncate" title={chapter.volume}>{chapter.volume}</span>}
            <span className="truncate">{chapter.title}</span>
            <span className="shrink-0">· {comic ? `${page + 1}/${pageCount} 页` : <ReadingPercent progress={readingProgress} suffix="%" />}</span>
          </p>
        </div>

        <Button variant="ghost" size="icon" onClick={() => setQuiet(value => !value)} aria-label="纯净阅读 (F)" title="纯净阅读 (F)" aria-pressed={quiet} className="rounded-full aria-pressed:bg-primary/10 aria-pressed:text-primary">
          <Focus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleBookmark}
          className={cn(bookmarked && 'text-primary')}
          aria-label="书签 (B)"
          title={bookmarked ? '移除当前位置的书签' : '在当前位置添加书签'}
          aria-pressed={bookmarked}
        >
          <Bookmark className={cn('size-4', bookmarked && 'fill-primary')} />
        </Button>

        {/* 朗读 */}
        {comic ? <ComicNavigator key={chapter.id} chapter={chapter} page={page} seek={seekPage} /> : <Button
          variant="ghost"
          size="icon"
          className={cn(tts.speaking && 'text-primary')}
          onClick={() => (tts.speaking ? tts.stop() : tts.speakFrom(activePara ?? 0))}
          disabled={!tts.supported}
          aria-label={tts.speaking ? '停止朗读' : '朗读本章'}
        >
          {tts.speaking ? <Square className="size-4" /> : <Headphones className="size-4" />}
        </Button>}

        {/* 弹幕 */}
        {!quiet && motion === 'full' && <Popover>
          <PopoverTrigger render={<Button
              variant="ghost"
              size="icon"
              className={cn('hidden sm:inline-flex', settings.danmaku && 'text-primary')}
              aria-label="弹幕"
            >
              <MessageSquareText className="size-4" />
            </Button>} />
          <PopoverContent align="end" className="w-72 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{comic ? '本话弹幕' : '本章弹幕'}</span>
              <Switch aria-label={comic ? '本话弹幕' : '本章弹幕'} checked={settings.danmaku} onCheckedChange={(v) => setSetting('danmaku', v)} />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              弹幕会从{comic ? `第 ${page + 1} 页` : activePara !== null ? `第 ${activePara + 1} 段` : '本章开头'}上方飘过。
            </p>
            <div className="flex gap-2">
              <Input
                value={dmText}
                onChange={(e) => setDmText(e.target.value)}
                placeholder="发个弹幕…"
                maxLength={40}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') sendDanmaku()
                }}
              />
              <Button size="sm" onClick={sendDanmaku}>
                发送
              </Button>
            </div>
          </PopoverContent>
        </Popover>}

        <Button variant="ghost" size="icon" onClick={toggleNight} aria-label={isDark ? '白天模式 (N)' : '夜间模式 (N)'}>
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        <Button variant="ghost" size="icon" {...preloadOnIntent(loadSettings)} onClick={() => openTool('settings')} aria-label="阅读设置 (S)">
          <Settings className="size-4" />
        </Button>
      </header>

      {/* 朗读中提示条 */}
      {tts.speaking && (
        <div className={cn('fixed left-1/2 z-40 flex w-max max-w-[95vw] -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg', settings.readingMode === 'page' ? 'bottom-20' : 'bottom-4')}>
          <Headphones className="size-3.5 animate-pulse text-primary" />
          <span>{tts.paused ? '已暂停' : '正在朗读'} · 第 {(tts.currentIndex ?? tts.startIndex) + 1} 段{tts.remainingSeconds > 0 ? ` · ${Math.ceil(tts.remainingSeconds / 60)} 分钟后停止` : ''}</span>
          <Button variant="ghost" size="icon" onClick={tts.togglePause} aria-label={tts.paused ? '继续朗读' : '暂停朗读'}>{tts.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}</Button>
          <Button variant="ghost" size="xs" onClick={tts.stop}>
            停止
          </Button>
        </div>
      )}

      {/* 正文 */}
      <div className="reader-column min-w-0 pb-24">
        <article
          data-chapter-index={chapter.index}
          ref={contentRef}
          style={{
            fontFamily: comic ? 'var(--font-sans)' : font.family,
            fontSize: `var(--preview-size, ${settings.fontSize}px)`,
            lineHeight: `var(--preview-line, ${settings.lineHeight})`,
          }}
          className="reader-paper min-w-0 [overflow-wrap:anywhere]"
        >
          <ReaderBuffer key={book.id} ref={buffer} footer={quiet ? <div className="mt-8 text-center font-sans"><Button variant="ghost" onClick={() => setQuiet(false)}>退出纯净阅读</Button></div> : <ChapterComments key={chapter.id} book={book} chapter={chapter} />}
            id={chapter.id} index={chapter.index} comic={comic} single={comic && paged}
            animate={motion === 'full'} rapid={historyAction !== 'POP' && !!location.state?.readerRapid}>
          {comic && paged ? <h1 className="sr-only">{chapter.title}</h1> : <header className="mb-7 pt-4 text-center sm:mb-10 sm:pt-8">
            {book.title !== chapter.title && <Link to={`/book/${book.id}`} className="block font-sans text-xs leading-5 tracking-wide text-balance text-muted-foreground hover:text-primary">{book.title}</Link>}
            {chapter.volume && <p className="mt-2 font-sans text-sm leading-6 font-medium text-balance text-primary">{chapter.volume}</p>}
            <h1 className="mt-4 text-2xl leading-snug font-bold tracking-wide text-balance sm:text-4xl" title={chapter.title}>
              {heading.label && <span className="inline-block text-[0.72em] font-medium text-primary">{heading.label} </span>}{heading.label && ' '}{heading.name}
            </h1>
            <p className="mt-4 flex flex-wrap justify-center gap-x-3 gap-y-1 font-sans text-xs leading-5 text-muted-foreground">
              <span>{book.author}</span>
              <span>{comic ? `共 ${pageCount} 页` : `${chapter.wordCount.toLocaleString('zh-CN')} 字`}</span>
              {chapter.wordCount >= 500 && <span>约 {Math.ceil(chapter.wordCount / 500)} 分钟</span>}
            </p>
            {chapter.isDemo && (
              <p className="mt-2 inline-block rounded-full border border-dashed border-border px-2.5 py-0.5 text-[11px] text-muted-foreground">
                演示章节 · 由生成器自动拼出
              </p>
            )}
            <div className="reader-ornament" aria-hidden="true"><Feather className="size-4" /></div>
          </header>}

          {comic ? <ComicPages key={`${chapter.id}:${settings.comicMode}`} chapter={chapter} page={page} turnRef={comicTurn} onStep={turnPage} resume={positionTarget === null} stats={stats} active={activePara}
            quiet={quiet} onSelect={selectParagraph} openGallery={trigger => void openGallery(trigger, seekPage)} /> : <div data-reading-body
              style={{ touchAction: paged ? 'pan-y pinch-zoom' : undefined }}
              onTouchStart={event => {
                const touch = event.touches[0]
                swipe.current = paged && event.touches.length === 1 && !(event.target as Element).closest('button, a, mark') ? { x: touch.clientX, y: touch.clientY } : null
              }}
              onTouchCancel={() => { swipe.current = null }}
              onTouchEnd={event => {
                const start = swipe.current
                swipe.current = null
                if (!start || !window.getSelection()?.isCollapsed) return
                const touch = event.changedTouches[0]
                const delta = touch.clientX - start.x
                if (Math.abs(delta) > 60 && Math.abs(delta) > 2 * Math.abs(touch.clientY - start.y)) turnPage(delta < 0 ? 1 : -1)
              }}
              onClickCapture={event => {
                if (!paged || event.detail === 0 || !window.getSelection()?.isCollapsed || (event.target as Element).closest('button, a, mark')) return
                const bounds = event.currentTarget.getBoundingClientRect()
                const position = (event.clientX - bounds.left) / bounds.width
                const edge = (settings.pageEdge ?? 20) / 100
                if (position > edge && position < 1 - edge) return
                event.stopPropagation()
                turnPage(position < 0.5 ? -1 : 1)
              }}>
            {chapter.paragraphs.length === 0 && <EmptyState icon="file" title="这一章还没有内容" />}
            {chapter.paragraphs.map((text, i) => (
              <Fragment key={`${chapter.id}:${i}`}>
              {artwork.get(`${i}:before`)}
              <Paragraph
                index={i}
                text={text}
                count={!quiet && settings.showParaCount ? stats[i]?.count ?? 0 : 0}
                active={activePara === i}
                notes={notesByParagraph.get(i) ?? emptyNotes}
                hit={hit?.index === i ? hit : undefined}
                spacing={settings.paraSpacing}
                indent={settings.firstLineIndent}
                speaking={tts.currentIndex === i}
                onSelect={quiet ? undefined : selectParagraph}
              />
              {artwork.get(`${i}:after`)}
              </Fragment>
            ))}
          </div>}

          {/* 章节导航 */}
          <nav aria-label={comic ? '漫画导航' : '章节导航'} className="chapter-nav breeze-m3">
            {comic && paged && (page > 0 || prev) ? <MaterialButton type="button" variant="tonal" size="medium" shape="square"
              aria-busy={waiting === -1} leadingIcon={waiting === -1 ? <LoaderCircle className="animate-spin" size={18} /> : <ChevronLeft size={18} />} onClick={() => turnPage(-1)}>
              {page > 0 ? '上一页' : '上一话'}
            </MaterialButton> : <Link aria-busy={!!prev && waiting === -1} onClick={prev ? event => chapterLink(event, -1) : undefined} rel={prev ? 'prev' : undefined} to={prev ? `/read/${book.id}/${prev.id}` : `/book/${book.id}`}>
              {waiting === -1 ? <LoaderCircle className="animate-spin" size={18} /> : <ChevronLeft size={18} />}{prev ? comic ? '上一话' : '上一章' : '作品页'}
            </Link>}
            <MaterialButton type="button" variant="tonal" size="medium" shape="square" aria-haspopup="dialog"
              leadingIcon={<List size={20} />} {...preloadOnIntent(loadToc)} onClick={() => openTool('toc')}>目录</MaterialButton>
            {comic && paged && page + 1 < pageCount ? <MaterialButton type="button" variant="filled" size="medium" shape="square"
              aria-busy={waiting === 1} trailingIcon={waiting === 1 ? <LoaderCircle className="animate-spin" size={18} /> : <ChevronRight size={18} />} onClick={() => turnPage(1)}>
              下一页
            </MaterialButton> : <Link aria-busy={!!next && waiting === 1} onClick={next ? event => chapterLink(event, 1) : undefined} rel={next ? 'next' : undefined} to={next ? `/read/${book.id}/${next.id}` : `/book/${book.id}`}>
              {next ? comic ? '下一话' : '下一章' : '返回书页'}{waiting === 1 ? <LoaderCircle className="animate-spin" size={18} /> : <ChevronRight size={18} />}
            </Link>}
            {comic && paged ? <span className="chapter-preview comic-position" aria-live="polite">第 {page + 1} 页 / 共 {pageCount} 页{waiting !== null && <span className="sr-only">，正在加载画页</span>}</span> : <>
            <span className="chapter-preview" title={prev?.title}>{prev && <>{prev.volume && prev.volume !== chapter.volume && `${prev.volume} · `}{prev.title}</>}</span>
            <span className="chapter-preview" title={next?.title}>{next ? <>{next.volume && next.volume !== chapter.volume && `${next.volume} · `}{next.title}</> : comic ? '已读至最新一话' : '已读至最新章节'}</span>
            </>}
          </nav>

          {!quiet && <div className="mt-6 flex flex-wrap justify-center gap-5 font-sans text-sm text-muted-foreground">
            <Link to={`/book/${book.id}#chapter-${chapter.id}`}>返回目录</Link>
            <Link to={`/support?category=chapter&from=/read/${book.id}/${chapter.id}`}>报告本章问题</Link>
            <Link to={`/support?from=/read/${book.id}/${chapter.id}`}>帮助与反馈</Link>
          </div>}
          </ReaderBuffer>
        </article>
      </div>

      </div>

      <SectionErrorBoundary key={chapter.id} label="段落讨论">
        {discussionMounted && <Suspense fallback={<span role="status" className="sr-only">正在加载评论…</span>}>
          <DiscussionDrawer book={book} chapter={chapter} index={activePara} stats={stats}
            onClose={() => setActivePara(null)}
            onSelect={index => comic ? seekPage(index, true) : setActivePara(index)}
            onShare={comic ? undefined : index => setShare({ paraIndex: index, text: chapter.paragraphs[index] ?? '' })} />
        </Suspense>}
      </SectionErrorBoundary>

      {quoteMounted && <Suspense fallback={null}><QuoteShareDialog quote={share} bookTitle={book.title} chapterTitle={chapter.title} author={book.author} onClose={() => setShare(null)} /></Suspense>}
      {!comic && paged && (isDesktop || activePara === null) && <nav aria-label="整屏翻页" className="reader-page-nav fixed inset-x-0 bottom-0 z-30 flex items-center justify-center gap-4 border-t bg-background/95 px-4 py-2 pb-[max(8px,env(safe-area-inset-bottom))] backdrop-blur-md">
        <Button variant="outline" size="sm" onClick={() => turnPage(-1)}><ChevronLeft className="size-4" />上一页</Button>
        <button className="text-xs tabular-nums text-muted-foreground" onClick={() => openTool('settings')}>整屏翻页 · <ReadingPercent progress={readingProgress} suffix="%" /></button>
        <Button variant="outline" size="sm" onClick={() => turnPage(1)}>下一页<ChevronRight className="size-4" /></Button>
      </nav>}

      {tocMounted && <Suspense fallback={null}><TocSheet
        comic={comic}
        key={findScope}
        paragraphs={book.format === 'comic' ? undefined : chapter.paragraphs}
        onHit={match => setHit(match && { ...match, scope: findScope + locationKey })}
        open={tool === 'toc'}
        onOpenChange={open => setTool(open ? 'toc' : null)}
        bookTitle={book.title}
        bookId={book.id}
        total={navigation?.total ?? 0}
        currentId={chapter.id}
        onChapter={goChapter}
      /></Suspense>}
      {settingsMounted && <Suspense fallback={null}><ReaderSettingsPanel comic={comic} open={tool === 'settings'} onOpenChange={open => setTool(open ? 'settings' : null)} tts={comic ? undefined : tts} /></Suspense>}
      <DanmakuLayer chapter={chapter} page={comic ? page : undefined} enabled={!quiet && motion === 'full' && settings.danmaku} opacity={settings.danmakuOpacity} />
      {!comic && <SelectionToolbar
        key={`${viewerId ?? ''}:${chapter.id}`}
        containerRef={contentRef}
        onLogin={me ? undefined : () => useUIStore.getState().setAuthOpen(true)}
        onHighlight={addNote}
        onShare={(paraIndex, text) => setShare({ paraIndex, text })}
      />}
    </div>
  )
}

interface ParagraphProps {
  hit?: ChapterHit
  index: number
  text: string
  count: number
  active: boolean
  notes: Note[]
  spacing: number
  indent: boolean
  speaking: boolean
  onSelect?: (index: number) => void
}

const emptyNotes: Note[] = []
const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' })

function paragraphTail(text: string) {
  const segments = graphemes.segment(text)
  let start = text.trimEnd().length
  while (start > 0) {
    const last = segments.containing(start - 1)
    if (!last) break
    start = last.index
    if (!/^[\p{P}\s]/u.test(last.segment) || text.length - start >= 6) break
  }
  return start
}

const Paragraph = memo(function Paragraph({ index, text, count, active, notes, hit, spacing, indent, speaking, onSelect }: ParagraphProps) {
  const start = text.startsWith('　　') && !text.startsWith('　　　') ? 2 : 0
  const tail = count > 0 ? Math.max(start, paragraphTail(text)) : text.length
  return (
    <div className="reader-paragraph" style={{ marginBottom: `var(--preview-gap, ${spacing}em)` }}>
      <p
        data-para={index}
        data-comments={count > 0 || undefined}
        data-active={active || undefined}
        data-speaking={speaking || undefined}
        onClick={onSelect && (() => { if (window.getSelection()?.isCollapsed) onSelect(index) })}
        className="reader-para"
        style={{ textIndent: indent ? '2em' : 0, textAlign: 'justify' }}
      >
        {start > 0 && <span hidden>{text.slice(0, start)}</span>}
        {tail > start && <span className="reader-para-text">{renderMarks(text, notes, hit, start, tail)}</span>}
        {count > 0 && onSelect && (
          <span className="whitespace-nowrap">
            <span className="reader-para-text">{renderMarks(text, notes, hit, tail)}</span>
            <button
              type="button"
              className="reader-para-count"
              {...preloadOnIntent(loadDiscussion)}
              aria-label={`第 ${index + 1} 段，${count} 条段评`}
              aria-expanded={active}
              onClick={event => { event.stopPropagation(); onSelect(index) }}
            >
              <MessageCircle className="size-[1em]" />
              {count}
            </button>
          </span>
        )}
      </p>
    </div>
  )
})

function ReadingPercent({ progress, suffix }: { progress: ReadingProgressSource; suffix?: string }) {
  const percent = useReadingPercent(progress)
  return <>{Math.round(percent)}{suffix}</>
}

const ReadingProgressBar = memo(function ReadingProgressBar({ progress, comic }: { progress: ReadingProgressSource; comic: boolean }) {
  const percent = useReadingPercent(progress)
  return (
    <div className="fixed inset-x-0 top-0 z-50 h-0.5" role="progressbar" aria-label={comic ? '本话阅读进度' : '本章阅读进度'} aria-valuenow={Math.round(percent)}>
      <div className="h-full origin-left bg-primary transition-transform duration-150" style={{ transform: `scaleX(${percent / 100})` }} />
    </div>
  )
})
