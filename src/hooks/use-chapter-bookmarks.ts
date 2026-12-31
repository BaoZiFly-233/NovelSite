import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { toast } from 'sonner'
import { apiPage, getApiToken } from '@/lib/api'
import { bookmarkTop } from '@/lib/bookmark-position'
import { useReaderService } from '@/services/reader.service'
import { useUIStore } from '@/services/ui.service'
import type { Bookmark, BookmarkPosition, Chapter } from '@/types'

interface Jump {
  key: string
  id: string
  position: BookmarkPosition | null
}

function validPosition(mark: Bookmark, chapter: Chapter, comic: boolean) {
  const pos = mark.position
  if (!pos || mark.outdated || pos.version !== chapter.version) return null
  if (comic) return pos.kind === 'comic' && chapter.illustrations?.[pos.index] ? pos : null
  if (pos.kind === 'start') return pos
  const paragraph = chapter.paragraphs[pos.index]
  return pos.kind === 'text' && paragraph !== undefined && pos.offset < Math.max(1, paragraph.length) ? pos : null
}

export function useChapterBookmarks(chapter: Chapter | undefined, viewer: string | undefined, comic: boolean) {
  const location = useLocation()
  const navigation = useNavigationType()
  const id = navigation === 'PUSH' && viewer && location.state?.bookmarkOwner === viewer ? location.state.bookmarkId : undefined
  const key = JSON.stringify([viewer, chapter?.id, chapter?.version])
  const jumpKey = id ? JSON.stringify([key, location.key, id]) : ''
  const revision = useReaderService(state => state.bookmarkRevision)
  const [result, setResult] = useState<{ key: string; revision: number; items?: Bookmark[] }>()
  const [resolved, setResolved] = useState<Jump>()
  const [retry, setRetry] = useState(0)
  const jump = resolved?.key === jumpKey ? resolved : undefined
  const pending = !!jumpKey && !jump && !(result?.key === key && result.revision === revision && !result.items)
  const resolveJump = useEffectEvent((items: Bookmark[]) => {
    if (!jumpKey || jump || !chapter) return
    const mark = items.find(item => item.id === id)
    const position = mark ? validPosition(mark, chapter, comic) : null
    if (!position) toast.info(!mark ? '书签暂不可用，已回到章首' : mark.position ? '章节已更新，已回到章首' : '旧书签未记录位置，已回到章首',
      { id: 'bookmark-location', position: 'bottom-center' })
    setResolved({ key: jumpKey, id, position })
  })

  useEffect(() => {
    if (!viewer || !chapter) return
    const token = getApiToken()
    const controller = new AbortController()
    const { signal } = controller
    const params = new URLSearchParams({ bookId: chapter.bookId, chapterId: chapter.id, pageSize: '100' })
    async function load() {
      const items: Bookmark[] = []
      for (let page = 1; ; page++) {
        params.set('page', String(page))
        const response = await apiPage<Bookmark>(`me/bookmarks?${params}`, 'GET', undefined, signal)
        if (signal.aborted || token !== getApiToken()) return
        if (response.meta.page !== page || (response.meta.hasMore && !response.data.length)) throw new Error('书签分页异常')
        items.push(...response.data)
        if (!response.meta.hasMore) break
      }
      setResult({ key, revision, items })
      resolveJump(items)
    }
    void load().catch(() => {
      if (signal.aborted || token !== getApiToken()) return
      setResult({ key, revision })
      toast.error('本章书签加载失败', { id: 'chapter-bookmarks', position: 'bottom-center', action: { label: '重试', onClick: () => setRetry(n => n + 1) } })
    })
    return () => { controller.abort(); toast.dismiss('chapter-bookmarks') }
  }, [chapter, viewer, key, revision, retry, jumpKey])

  const ready = result?.key === key && result.revision === revision
  return { pending, jump, items: ready ? result.items : undefined }
}

export function useBookmarkToggle(chapter: Chapter | undefined, viewer: string | undefined, items: Bookmark[] | undefined,
  capture: RefObject<(markedParagraphs?: ReadonlySet<number>) => BookmarkPosition | undefined>, page: number, preferred?: string) {
  const [active, setActive] = useState<string>()
  const busy = useRef(false)
  const markedParagraphs = useMemo(() => new Set(items?.flatMap(item =>
    item.position?.kind === 'text' && !item.outdated ? [item.position.index] : [])), [items])
  const match = useCallback((pos: BookmarkPosition) => {
    const candidates = items?.filter(({ position: p, outdated }) =>
      !outdated && p?.version === pos.version && p.kind === pos.kind && p.index === pos.index)
    const exact = candidates?.find(item => item.position?.offset === pos.offset)
    if (!candidates?.length || pos.kind !== 'text' || (exact && (!preferred || exact.id === preferred))) return exact
    // Reflow may move the saved character into the middle of the new first line.
    const element = document.querySelector<HTMLElement>(`[data-reading-body] .reader-para[data-para="${pos.index}"]`)
    if (!element) return
    const top = bookmarkTop(element, pos.offset)
    const onLine = (item: Bookmark) => Math.abs(bookmarkTop(element, item.position!.offset) - top) < 1
    const selected = candidates.find(item => item.id === preferred)
    if (selected && onLine(selected)) return selected
    if (exact) return exact
    let next: Bookmark | undefined
    for (const item of candidates) {
      if (item.position!.offset > pos.offset && (!next || item.position!.offset < next.position!.offset)) next = item
    }
    return next && onLine(next) ? next : undefined
  }, [items, preferred])

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const pos = items?.length ? capture.current(markedParagraphs) : undefined
      setActive(pos ? match(pos)?.id : undefined)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [items, page, capture, match, chapter, markedParagraphs])

  const toggle = useCallback(async () => {
    if (!viewer) return useUIStore.getState().setAuthOpen(true)
    if (!chapter || busy.current) return
    const pos = capture.current()
    if (!items || !pos) return toast.info('书签位置尚未就绪，请稍后重试', { id: 'bookmark-action', position: 'bottom-center' })
    const existing = match(pos)
    busy.current = true
    try {
      const service = useReaderService.getState()
      if (existing) await service.removeBookmark(existing.id)
      else await service.addBookmark(chapter.bookId, chapter.id, pos)
    } finally { busy.current = false }
  }, [viewer, chapter, items, capture, match])
  return { bookmarked: !!active && !!items?.some(item => item.id === active), toggle }
}
