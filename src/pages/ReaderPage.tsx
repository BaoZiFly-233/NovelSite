import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Headphones,
  List,
  MessageCircle,
  MessageSquareText,
  Moon,
  Settings,
  Square,
  Sun,
} from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useParams, useSearchParams } from 'react-router-dom'
import { useMotionMode, useRouteNavigate } from '@/lib/route-motion'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/EmptyState'
import { ParaCommentPanel } from '@/components/reader/ParaCommentPanel'
import { ChapterComments } from '@/components/reader/ChapterComments'
import { DanmakuLayer } from '@/components/reader/DanmakuLayer'
import { ReaderSettingsPanel } from '@/components/reader/ReaderSettingsPanel'
import { SelectionToolbar } from '@/components/reader/SelectionToolbar'
import { TocSheet } from '@/components/reader/TocSheet'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTts } from '@/hooks/use-tts'
import { findFont, loadReaderFont } from '@/lib/fonts'
import { cn } from '@/lib/utils'
import { useBook, useChapter } from '@/services/book.service'
import { useContentSnapshot } from '@/lib/content-context'
import { useReadingPosition } from '@/hooks/use-reading-position'
import { useReaderService } from '@/services/reader.service'
import { type ParaStat, useParaStats } from '@/services/social.service'
import { useCurrentUser, useUser } from '@/services/user.service'
import type { Note } from '@/types'
import { fetchChapter } from '@/lib/chapter-cache'

/** 把划线笔记渲染成 <mark> */
function renderMarks(text: string, notes: Note[]) {
  if (!notes.length) return text
  let parts: React.ReactNode[] = [text]
  notes.forEach((n) => {
    const next: React.ReactNode[] = []
    for (const p of parts) {
      if (typeof p !== 'string') {
        next.push(p)
        continue
      }
      const idx = p.indexOf(n.text)
      if (idx === -1) {
        next.push(p)
        continue
      }
      next.push(p.slice(0, idx), <mark key={n.id} className="reader-mark">{n.text}</mark>, p.slice(idx + n.text.length))
    }
    parts = next
  })
  return parts
}

export default function ReaderPage() {
  const { bookId, chapterId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useRouteNavigate()
  const motion = useMotionMode()
  const book = useBook(bookId)
  const navigation = useContentSnapshot()?.navigation
  const chapter = useChapter(bookId, chapterId)
  const me = useCurrentUser()
  const isDesktop = useMediaQuery('(min-width: 1024px)')

  const settings = useReaderService((s) => s.settings)
  const setSetting = useReaderService((s) => s.setSetting)
  const customFonts = useReaderService((s) => s.customFonts)
  const notes = useReaderService((s) => s.notes)
  const bookmarks = useReaderService((s) => s.bookmarks)
  const stats = useParaStats(chapter?.id ?? '')

  const [activePara, setActivePara] = useState<number | null>(null)
  const [tocOpen, setTocOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const target = searchParams.get('p')
  const { percent, barVisible } = useReadingPosition(chapter, target)
  const [share, setShare] = useState<{ paraIndex: number; text: string } | null>(null)
  const [dmText, setDmText] = useState('')
  const contentRef = useRef<HTMLElement>(null)
  const prev = navigation?.prev
  const next = navigation?.next
  const nextId = next?.id
  const prefetch = useRef<() => void>(() => {})
  useEffect(() => {
    if (!nextId) return
    let requested = false
    const load = () => {
      if (requested || document.hidden || !navigator.onLine) return
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      if (connection?.saveData) return
      requested = true
      void fetchChapter(nextId).catch(() => { requested = false })
    }
    prefetch.current = load
    const timer = window.setTimeout(load, 15_000)
    return () => { window.clearTimeout(timer); prefetch.current = () => {} }
  }, [nextId])
  useEffect(() => { if (percent >= 70) prefetch.current() }, [percent])
  const font = findFont(settings.fontId, customFonts)
  useEffect(() => {
    void loadReaderFont(settings.fontId).catch(() => toast.error('字体加载失败，将使用系统字体'))
  }, [settings.fontId])
  const tts = useTts(chapter?.paragraphs ?? [], settings.ttsRate)
  const isDark = settings.theme === 'night' || settings.theme === 'ink'
  const bookmarked = !!book && !!chapter && bookmarks.some((b) => b.bookId === book.id && b.chapterId === chapter.id)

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
  const selectParagraph = useCallback((index: number) => setActivePara((current) => current === index ? null : index), [])

  const goChapter = (id: string) => navigate(`/read/${bookId}/${id}`)

  useEffect(() => {
    setActivePara(target !== null && chapter?.paragraphs[Number(target)] ? Number(target) : null)
  }, [chapter, target])


  // 阅读时长统计
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') useReaderService.getState().logReading(1)
    }, 60_000)
    return () => window.clearInterval(t)
  }, [])

  const toggleBookmark = () => {
    if (!book || !chapter) return
    void useReaderService.getState().toggleBookmark({
      bookId: book.id,
      chapterId: chapter.id,
      chapterIndex: chapter.index,
      chapterTitle: chapter.title,
      excerpt: chapter.paragraphs[0]?.slice(0, 60) ?? '',
    })
  }

  const toggleNight = () => setSetting('theme', isDark ? 'white' : 'night')

  // 快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'arrowleft' && prev) goChapter(prev.id)
      else if (k === 'arrowright' && next) goChapter(next.id)
      else if (k === 't') setTocOpen((v) => !v)
      else if (k === 's') setSettingsOpen((v) => !v)
      else if (k === 'n') toggleNight()
      else if (k === 'b') toggleBookmark()
      else if (k === 'escape') setActivePara(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prev?.id, next?.id, book?.id, chapter?.id, isDark])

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

  const sendDanmaku = async () => {
    const text = dmText.trim()
    if (!text) return
    if (!me) {
      toast.error('请先登录')
      return
    }
    if (!await useReaderService.getState().addDanmaku(chapter.id, activePara ?? 0, text)) return
    setDmText('')
    if (!settings.danmaku) setSetting('danmaku', true)
    toast.success('弹幕已发送')
  }

  const addNote = async (paraIndex: number, text: string, thought: string) => {
    const saved = await useReaderService.getState().addNote({
      bookId: book.id,
      chapterId: chapter.id,
      chapterIndex: chapter.index,
      chapterTitle: chapter.title,
      paraIndex,
      text,
      thought,
    })
    if (saved) toast.success(`已${thought ? '保存笔记' : '划线'}`)
    return saved
  }

  return (
    <div className="reader-root relative min-h-svh" data-theme={settings.theme}>
      {/* 阅读进度 */}
      <div className="fixed inset-x-0 top-0 z-50 h-0.5">
        <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${percent}%` }} />
      </div>

      {/* 顶栏 */}
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-40 flex h-12 items-center gap-0.5 border-b border-border bg-background/88 px-1.5 backdrop-blur-md transition-transform duration-300 sm:px-4',
          barVisible ? 'translate-y-0' : '-translate-y-full',
        )}
      >
        <Button variant="ghost" size="icon" asChild aria-label="返回书页">
          <Link to={`/book/${book.id}`}>
            <ChevronLeft className="size-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-sm font-medium">{book.title}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {chapter.title} · {Math.round(percent)}%
          </p>
        </div>

        <Button variant="ghost" size="icon" onClick={() => setTocOpen(true)} aria-label="目录 (T)">
          <List className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleBookmark}
          className={cn(bookmarked && 'text-primary')}
          aria-label="书签 (B)"
        >
          <Bookmark className={cn('size-4', bookmarked && 'fill-primary')} />
        </Button>

        {/* 朗读 */}
        <Button
          variant="ghost"
          size="icon"
          className={cn('hidden sm:inline-flex', tts.speaking && 'text-primary')}
          onClick={() => (tts.speaking ? tts.stop() : tts.speakFrom(activePara ?? 0))}
          disabled={!tts.supported}
          aria-label="朗读本章"
        >
          {tts.speaking ? <Square className="size-4" /> : <Headphones className="size-4" />}
        </Button>

        {/* 弹幕 */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn('hidden sm:inline-flex', settings.danmaku && 'text-primary')}
              aria-label="弹幕"
            >
              <MessageSquareText className="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">本章弹幕</span>
              <Switch checked={settings.danmaku} onCheckedChange={(v) => setSetting('danmaku', v)} />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              弹幕会从{activePara !== null ? `第 ${activePara + 1} 段` : '本章开头'}上方飘过。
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
        </Popover>

        <Button variant="ghost" size="icon" onClick={toggleNight} aria-label="夜间模式 (N)">
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setSettingsOpen(true)} aria-label="阅读设置 (S)">
          <Settings className="size-4" />
        </Button>
      </header>

      {/* 朗读中提示条 */}
      {tts.speaking && (
        <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-popover px-4 py-2 text-xs text-popover-foreground shadow-lg">
          <Headphones className="size-3.5 animate-pulse text-primary" />
          <span>正在朗读 · 从第 {tts.startIndex + 1} 段开始</span>
          <Button variant="ghost" size="xs" onClick={tts.stop}>
            停止
          </Button>
        </div>
      )}

      {/* 正文 */}
      <div
        className={cn(
          'mx-auto flex justify-center px-4 pt-20 pb-28 transition-[padding] duration-300 sm:px-8',
          activePara !== null && 'lg:pr-[404px]',
        )}
      >
        <article
          ref={contentRef}
          style={{
            maxWidth: settings.pageWidth,
            fontFamily: font.family,
            fontSize: settings.fontSize,
            lineHeight: settings.lineHeight,
          }}
          className="min-w-0 flex-1"
        >
          <header className="mb-10 text-center">
            <h1 className="text-2xl font-bold sm:text-3xl">{chapter.title}</h1>
            <p className="mt-2 text-xs text-muted-foreground">
              {book.title} · {book.author} · {chapter.wordCount} 字
            </p>
            {chapter.isDemo && (
              <p className="mt-2 inline-block rounded-full border border-dashed border-border px-2.5 py-0.5 text-[11px] text-muted-foreground">
                演示章节 · 由生成器自动拼出
              </p>
            )}
          </header>

          <div>
            {chapter.paragraphs.length === 0 && <EmptyState icon="file" title="这一章还没有内容" />}
            {chapter.paragraphs.map((text, i) => (
              <Paragraph
                key={i}
                index={i}
                text={text}
                stat={stats[i]}
                active={activePara === i}
                showCount={settings.showParaCount}
                showHot={settings.showInlineHot}
                notes={notesByParagraph.get(i) ?? emptyNotes}
                spacing={settings.paraSpacing}
                onSelect={selectParagraph}
              />
            ))}
          </div>

          {/* 章节导航 */}
          <nav className="mt-12 grid grid-cols-3 gap-3">
            <Button variant="outline" disabled={!prev} onClick={() => prev && goChapter(prev.id)}>
              <ChevronLeft className="size-4" />
              上一章
            </Button>
            <Button variant="outline" onClick={() => setTocOpen(true)}>
              <List className="size-4" />
              目录
            </Button>
            <Button disabled={!next} onClick={() => next && goChapter(next.id)}>
              下一章
              <ChevronRight className="size-4" />
            </Button>
          </nav>
          {!next && <p className="mt-3 text-center text-xs text-muted-foreground">已是最新章节 · 追更请收藏本书</p>}

          <ChapterComments book={book} chapter={chapter} />
        </article>
      </div>

      {/* 段评面板：桌面端侧栏 */}
      <aside
        className={cn(
          'fixed right-0 bottom-0 z-30 hidden w-[380px] border-l border-border transition-[top,transform] duration-300 lg:block',
          barVisible ? 'top-12' : 'top-0',
          activePara !== null ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        {activePara !== null && (
          <ParaCommentPanel
            book={book}
            chapter={chapter}
            paraIndex={activePara}
            stats={stats}
            onClose={() => setActivePara(null)}
            onSelect={setActivePara}
            onShare={(i) => setShare({ paraIndex: i, text: chapter.paragraphs[i] ?? '' })}
          />
        )}
      </aside>

      {/* 段评面板：移动端底部抽屉 */}
      <Drawer
        open={activePara !== null && !isDesktop}
        onOpenChange={(o) => {
          if (!o) setActivePara(null)
        }}
        direction="bottom"
      >
        <DrawerContent className="h-[74vh]">
          <DrawerTitle className="sr-only">段评</DrawerTitle>
          <DrawerDescription className="sr-only">查看和参与当前段落的讨论</DrawerDescription>
          {activePara !== null && (
            <ParaCommentPanel
              book={book}
              chapter={chapter}
              paraIndex={activePara}
              stats={stats}
              onClose={() => setActivePara(null)}
              onSelect={setActivePara}
              onShare={(i) => setShare({ paraIndex: i, text: chapter.paragraphs[i] ?? '' })}
            />
          )}
        </DrawerContent>
      </Drawer>

      <Dialog open={!!share} onOpenChange={(o) => !o && setShare(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>分享至贴吧</DialogTitle>
            <DialogDescription>《{book.title}》 · {chapter.title}</DialogDescription>
          </DialogHeader>
          {share && (
            <>
              <blockquote className="max-h-[40svh] overflow-y-auto border-l-2 pl-3 text-sm leading-relaxed">{share.text}</blockquote>
              <Button onClick={async () => {
                const link = new URL(window.location.pathname, window.location.origin)
                link.searchParams.set('p', String(share.paraIndex))
                try {
                  await navigator.clipboard.writeText(share.text + '\n《' + book.title + '》 · ' + chapter.title + '\n' + link.href)
                  toast.success('已复制原文和段落链接')
                  setShare(null)
                } catch {
                  toast.error('无法访问剪贴板，请手动复制')
                }
              }}>复制原文和链接</Button>
            </>
          )}
        </DialogContent>
      </Dialog>

      <TocSheet
        key={`${book.id}:${chapter.id}`}
        open={tocOpen}
        onOpenChange={setTocOpen}
        bookTitle={book.title}
        bookId={book.id}
        total={navigation?.total ?? 0}
        currentIndex={chapter.index}
        currentId={chapter.id}
        onSelect={goChapter}
      />
      <ReaderSettingsPanel open={settingsOpen} onOpenChange={setSettingsOpen} tts={tts} />
      <DanmakuLayer chapter={chapter} enabled={motion === 'full' && settings.danmaku} opacity={settings.danmakuOpacity} />
      <SelectionToolbar
        containerRef={contentRef}
        onHighlight={addNote}
        onShare={(paraIndex, text) => setShare({ paraIndex, text })}
      />
    </div>
  )
}

interface ParagraphProps {
  index: number
  text: string
  stat?: ParaStat
  active: boolean
  showCount: boolean
  showHot: boolean
  notes: Note[]
  spacing: number
  onSelect: (index: number) => void
}

const emptyNotes: Note[] = []

const Paragraph = memo(function Paragraph({ index, text, stat, active, showCount, showHot, notes, spacing, onSelect }: ParagraphProps) {
  const count = stat?.count ?? 0
  const has = count > 0

  return (
    <div className="reader-paragraph group/para relative" style={{ marginBottom: `${spacing}em` }}>
      <p
        data-para={index}
        data-comments={has || undefined}
        data-active={active || undefined}
        onClick={() => onSelect(index)}
        className="reader-para"
        style={{ textIndent: '2em', textAlign: 'justify' }}
      >
        <span className="reader-para-text">{renderMarks(text, notes)}</span>
        {showCount && has && (
          <span className="ml-1 inline-flex items-center gap-0.5 align-middle text-[0.7em] text-muted-foreground indent-0 xl:hidden">
            <MessageCircle className="size-3" />
            {count}
          </span>
        )}
      </p>

      {showCount && (
        <button
          onClick={() => onSelect(index)}
          className={cn(
            'absolute -right-14 top-1 hidden w-12 items-center gap-1 text-[11px] tabular-nums xl:inline-flex',
            has ? 'opacity-100' : 'opacity-0 transition-opacity group-hover/para:opacity-100',
          )}
          style={{ color: active ? 'var(--primary)' : 'var(--reader-muted)' }}
          aria-label={`第 ${index + 1} 段，${count} 条段评`}
        >
          <MessageCircle className="size-3" />
          {has ? count : '+'}
        </button>
      )}

      {showHot && !active && stat?.top && count >= 2 && (
        <HotComment comment={stat.top} count={count} onClick={() => onSelect(index)} />
      )}
    </div>
  )
})

function HotComment({ comment, count, onClick }: { comment: { authorId: string; content: string }; count: number; onClick: () => void }) {
  const user = useUser(comment.authorId)
  return (
    <button
      onClick={onClick}
      className="mt-2 flex w-full items-center gap-2 rounded-md bg-muted/60 px-2.5 py-1.5 text-left transition-colors hover:bg-muted"
      style={{ fontSize: '0.82em' }}
    >
      <UserAvatar user={user} size="xs" className="size-5" />
      <span className="shrink-0 font-medium text-foreground">{user?.name ?? '书友'}</span>
      <span className="line-clamp-1 flex-1 text-muted-foreground">{comment.content}</span>
      <span className="shrink-0 text-muted-foreground">{count} 条</span>
    </button>
  )
}
