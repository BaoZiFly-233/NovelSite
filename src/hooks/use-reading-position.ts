import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { apiRequest, getApiToken, publicRequest } from '@/lib/api'
import { queueHistoryWrite, useBookService } from '@/services/book.service'
import { useReaderService } from '@/services/reader.service'
import { useUserService } from '@/services/user.service'
import type { BookmarkPosition, Chapter, ReadProgress } from '@/types'
import { bookmarkTop, textBookmark } from '@/lib/bookmark-position'

export interface ReadingProgressSource {
  get: () => number
  subscribe: (listener: () => void) => () => void
}

export function useReadingPercent(progress: ReadingProgressSource) {
  return useSyncExternalStore(progress.subscribe, progress.get, () => 0)
}

let writes = Promise.resolve()

function enqueue(token: string, action: () => Promise<unknown>, kind: 'progress' | 'visit' = 'progress') {
  const previous = writes
  const run = async () => {
    await previous
    if (token === getApiToken()) await action()
  }
  // 进入章节时立即排队，不能等上一条进度写完才申请与清空历史共用的锁。
  writes = (kind === 'visit' ? queueHistoryWrite(run) : run()).catch(() => {
    if (token === getApiToken()) toast.error('阅读进度未同步', { id: 'progress-sync' })
  })
}

interface ParagraphSlice {
  top: number
  bottom: number
  height: number
}

interface GeometryBlock {
  start: number
  end: number
  top: number
  bottom: number
  entries: ParagraphSlice[]
}

const GEOMETRY_BLOCK_SIZE = 40

function matchesChapter(progress: ReadProgress | undefined, chapter: Chapter) {
  return progress?.chapterId ? progress.chapterId === chapter.id : progress?.chapterIndex === chapter.index
}

function linkedIndex(target: string | null, count: number) {
  if (target === 'end') return count - 1
  const index = target && /^\d+$/.test(target) ? Number(target) : -1
  return index < count ? index : -1
}

function validIndex(index: number | null | undefined, count: number) {
  return index != null && Number.isInteger(index) && index >= 0 && index < count ? index : -1
}

export function useReadingPosition(chapter: Chapter | undefined, target: string | null, comicMode?: 'strip' | 'single', enabled = true,
  jump?: { key: string; position: BookmarkPosition | null }, buffer?: RefObject<{ enter: () => Promise<void>; settled: () => Promise<boolean> } | null>) {
  const userId = useUserService((state) => state.currentUserId)
  const status = useBookService((state) => state.status)
  const ready = status === 'ready'
  const percentRef = useRef(0)
  const listeners = useRef(new Set<() => void>())
  const progress = useMemo<ReadingProgressSource>(() => ({
    get: () => percentRef.current,
    subscribe: (listener) => {
      listeners.current.add(listener)
      return () => { listeners.current.delete(listener) }
    },
  }), [])
  const publishPercent = (value: number) => {
    const rounded = Math.round(value * 10) / 10
    if (rounded === percentRef.current) return
    percentRef.current = rounded
    for (const listener of listeners.current) listener()
  }
  const [barVisible, setBarVisible] = useState(true)
  const lastVisit = useRef('')
  const lastTarget = useRef('')
  const [comicPage, setComicPage] = useState<{ chapterId: string; index: number }>()
  const pageCount = chapter?.illustrations?.length ?? 0
  const requestedPage = linkedIndex(target, pageCount)
  const savedPage = useReaderService(state => {
    if (!comicMode || !chapter || target === 'start' || requestedPage >= 0) return -1
    const saved = state.progress[chapter.bookId]
    return matchesChapter(saved, chapter) ? validIndex(saved?.paraIndex, pageCount) : -1
  })
  const page = comicPage && comicPage.chapterId === chapter?.id
    ? Math.max(0, Math.min(comicPage.index, pageCount - 1))
    : Math.max(0, requestedPage, savedPage)
  const seek = useRef<(index: number) => void>(() => {})
  const seekText = useRef<(index: number, offset: number) => void>(() => {})
  const capture = useRef<(markedParagraphs?: ReadonlySet<number>) => BookmarkPosition | undefined>(() => undefined)

  // 已登录读者打开章节时即排队登记。恢复进度和定位书签不改变访问与清空的先后关系。
  useEffect(() => {
    if (!chapter) return
    const token = getApiToken()
    if (!!token !== !!userId || (!token && (!ready || !enabled))) return
    const { bookId, id } = chapter
    const visit = `${userId}:${id}`
    if (lastVisit.current === visit) return
    lastVisit.current = visit
    const path = `chapters/${encodeURIComponent(id)}/view`
    if (!token) {
      void publicRequest(path, 'POST').catch(() => {})
      return
    }
    enqueue(token, async () => {
      if (userId !== useUserService.getState().currentUserId) return
      const { historyRevision } = useBookService.getState()
      await apiRequest(path, 'POST')
      if (token !== getApiToken() || userId !== useUserService.getState().currentUserId ||
        historyRevision !== useBookService.getState().historyRevision) return
      const item = { bookId, chapterId: id, chapterIndex: chapter.index, chapterTitle: chapter.title, at: new Date().toISOString() }
      useBookService.setState(state => ({ history: [item, ...state.history.filter(entry => entry.bookId !== bookId)].slice(0, 60), detailsStatus: 'idle' }))
    }, 'visit')
  }, [chapter, userId, ready, enabled])

  useEffect(() => {
    publishPercent(0)
    if (!chapter || !enabled || status === 'loading') return
    if (status === 'error') {
      void buffer?.current?.enter()
      return
    }
    const token = getApiToken()
    if (!!token !== !!userId) {
      void buffer?.current?.enter()
      return
    }
    const { bookId, id } = chapter
    const paragraphs = Array.from(document.querySelectorAll<HTMLElement>('[data-reader-live] [data-reading-body] :is(.reader-paragraph, figure[data-para])'))
    const readingBody = paragraphs[0]?.closest<HTMLElement>('[data-reading-body]') ?? null
    // 按块缓存段落坐标：content-visibility:auto 或局部排版变化只重建受影响块，
    // 后续块仅平移 block.top/bottom，滚动时不再整章读取布局。
    let blocks: GeometryBlock[] | null = null
    const dirtyBlocks = new Set<number>()
    const paragraphBlocks = new Map<Element, number>()
    let range = 0
    let rangeDirty = true
    const measureBlock = (blockIndex: number): GeometryBlock => {
      const start = blockIndex * GEOMETRY_BLOCK_SIZE
      const end = Math.min(paragraphs.length, start + GEOMETRY_BLOCK_SIZE)
      const scrollY = window.scrollY
      const firstRect = paragraphs[start]!.getBoundingClientRect()
      const baseTop = firstRect.top + scrollY
      const entries: ParagraphSlice[] = []
      for (let index = start; index < end; index++) {
        const rect = index === start ? firstRect : paragraphs[index]!.getBoundingClientRect()
        const top = rect.top + scrollY - baseTop
        entries.push({ top, bottom: top + rect.height, height: rect.height })
      }
      const last = entries[entries.length - 1]!
      return { start, end, top: baseTop, bottom: baseTop + last.bottom, entries }
    }
    const buildBlocks = () => {
      const next: GeometryBlock[] = []
      for (let blockIndex = 0; blockIndex * GEOMETRY_BLOCK_SIZE < paragraphs.length; blockIndex++) next.push(measureBlock(blockIndex))
      blocks = next
      dirtyBlocks.clear()
      rangeDirty = true
    }
    const rebuildDirtyBlocks = () => {
      if (!blocks) { buildBlocks(); return }
      if (!dirtyBlocks.size) return
      const indexes = [...dirtyBlocks].sort((a, b) => a - b)
      dirtyBlocks.clear()
      for (const blockIndex of indexes) {
        const current = blocks[blockIndex]
        if (!current) continue
        const previousBottom = current.bottom
        const rebuilt = measureBlock(blockIndex)
        blocks[blockIndex] = rebuilt
        const delta = rebuilt.bottom - previousBottom
        if (delta !== 0) {
          for (let index = blockIndex + 1; index < blocks.length; index++) {
            blocks[index]!.top += delta
            blocks[index]!.bottom += delta
          }
        }
        rangeDirty = true
      }
    }
    const markAllDirty = () => {
      blocks = null
      dirtyBlocks.clear()
      rangeDirty = true
    }
    const ensureGeometry = () => {
      if (!blocks) buildBlocks()
      else if (dirtyBlocks.size) rebuildDirtyBlocks()
      if (rangeDirty) {
        const bodyBottom = readingBody ? readingBody.getBoundingClientRect().bottom + window.scrollY : 0
        range = readingBody ? Math.max(0, bodyBottom - window.innerHeight + 32) : 0
        rangeDirty = false
      }
      return { blocks: blocks!, range }
    }
    const locateParagraph = (threshold: number, includeEqual: boolean) => {
      const current = ensureGeometry().blocks
      if (!current.length) return null
      const below = (bottom: number) => includeEqual ? bottom < threshold : bottom <= threshold
      let low = 0
      let high = current.length - 1
      while (low < high) {
        const middle = Math.floor((low + high) / 2)
        if (below(current[middle]!.bottom)) low = middle + 1
        else high = middle
      }
      const block = current[low]!
      let left = 0
      let right = block.entries.length - 1
      while (left < right) {
        const middle = Math.floor((left + right) / 2)
        const bottom = block.top + block.entries[middle]!.bottom
        if (below(bottom)) left = middle + 1
        else right = middle
      }
      const entry = block.entries[left]!
      return { index: block.start + left, top: block.top + entry.top, bottom: block.top + entry.bottom, height: entry.height }
    }
    const readPosition = (): ReadProgress => {
      const scrollY = window.scrollY
      const cache = ensureGeometry()
      const result: ReadProgress = {
        chapterId: id,
        chapterIndex: chapter.index,
        percent: cache.range
          ? Math.min(100, Math.max(0, scrollY / cache.range * 100))
          : paragraphs.length ? 100 : 0,
        at: new Date().toISOString(),
      }
      if (!scrollY || !paragraphs.length) return result
      const threshold = scrollY + 64
      const found = locateParagraph(threshold, true)
      if (found && found.bottom >= threshold && found.height) {
        result.paraIndex = found.index
        result.paraOffset = Math.max(0, Math.min(1, (64 - (found.top - scrollY)) / found.height))
      }
      return result
    }
    const progress = useReaderService.getState().progress[bookId]
    const targetKey = `${userId}:${id}:${target}:${jump?.key ?? ''}`
    const openingBookmark = !!jump && lastTarget.current !== targetKey
    const resume = target !== 'start' || lastTarget.current === targetKey
    const saved = resume && matchesChapter(progress, chapter) ? progress : undefined
    const destination = (comicMode || jump) && lastTarget.current === targetKey ? -1 : linkedIndex(target, paragraphs.length)
    const linked = paragraphs[destination]
    const anchorIndexValid = validIndex(saved?.paraIndex, paragraphs.length)
    let currentPage = destination >= 0 ? destination : Math.max(0, anchorIndexValid)
    capture.current = markedParagraphs => {
      const version = chapter.version
      if (version === undefined) return
      if (comicMode) return { kind: 'comic', index: currentPage, offset: 0, version }
      if (window.scrollY < 4) return { kind: 'start', index: 0, offset: 0, version }
      const found = locateParagraph(window.scrollY + 64, false)
      if (found && (!markedParagraphs || markedParagraphs.has(found.index))) {
        return textBookmark(paragraphs[found.index]!, found.index, version)
      }
    }
    let aligned = false
    let cancelled = false
    let timer = 0
    let frameId = 0
    let pending: ReadProgress | undefined
    let previous = 0
    // 首次恢复阅读位置时浏览器可能延迟触发 scroll，先同步 previous，避免误判为向下滚动而藏起顶栏。
    let suppressBar = true
    let anchor = comicMode ? undefined : linked ?? paragraphs[anchorIndexValid]
    let matchOffset: number | undefined
    anchor?.setAttribute('data-read-anchor', '')
    const alignAnchor = () => {
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const delta = matchOffset !== undefined
        ? bookmarkTop(anchor, matchOffset) - window.innerHeight * 0.35
        : linked && openingBookmark && jump.position?.kind === 'text'
        ? bookmarkTop(linked, jump.position.offset) - 65
        : linked ? rect.top + (rect.height - window.innerHeight) / 2
        : rect.top + rect.height * (saved?.paraOffset ?? 0) - 64
      if (Math.abs(delta) > 0.5) window.scrollBy({ top: delta, behavior: 'instant' })
    }
    const releaseBar = () => { suppressBar = false }
    let barTimer = 0
    const beginAlignment = () => {
      suppressBar = true
      window.clearTimeout(barTimer)
      barTimer = window.setTimeout(releaseBar, 900)
      window.addEventListener('pointerdown', releaseBar, { passive: true, once: true })
      window.addEventListener('wheel', releaseBar, { passive: true, once: true })
      window.addEventListener('touchmove', releaseBar, { passive: true, once: true })
      window.addEventListener('keydown', releaseBar, { once: true })
    }
    beginAlignment()
    const flush = () => {
      window.clearTimeout(timer)
      const value = pending
      pending = undefined
      if (!value || token !== getApiToken() || userId !== useUserService.getState().currentUserId) return
      const progress = { ...useReaderService.getState().progress, [bookId]: value }
      useReaderService.setState({ progress })
      if (token) enqueue(token, () => apiRequest(`me/progress/${encodeURIComponent(bookId)}`, 'PUT', value))
      else {
        try { localStorage.setItem('zhiyuan-guest-progress', JSON.stringify(progress)) } catch { toast.error('无法保存本机阅读位置', { id: 'guest-progress' }) }
      }
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      for (const entry of entries) {
        const blockIndex = paragraphBlocks.get(entry.target)
        if (blockIndex === undefined) {
          markAllDirty()
          return
        }
        dirtyBlocks.add(blockIndex)
      }
      if (pending && suppressBar && anchor) {
        alignAnchor()
        scroll()
      }
    })
    if (observer) {
      for (let index = 0; index < paragraphs.length; index++) {
        const paragraph = paragraphs[index]!
        paragraphBlocks.set(paragraph, Math.floor(index / GEOMETRY_BLOCK_SIZE))
        observer.observe(paragraph)
      }
    }
    let snappedAt = -1
    const measure = () => {
      if (!aligned) return
      const current = window.scrollY
      if (suppressBar) {
        previous = current
        setBarVisible(true)
      } else if (current < 64 || current < previous - 12) {
        setBarVisible(true)
        if (Math.abs(current - previous) > 12) previous = current
      } else if (current > previous + 12 && current > 140) {
        setBarVisible(false)
        previous = current
      } else if (Math.abs(current - previous) > 12) {
        previous = current
      }
      if (comicMode) {
        if (comicMode === 'strip') {
          const center = current + window.innerHeight * 0.4
          const found = locateParagraph(center, false)
          if (current !== snappedAt) {
            snappedAt = -1
            currentPage = current < 4 ? 0 : found?.index ?? 0
          }
        }
        const index = currentPage
        setComicPage(previousPage => previousPage?.chapterId === id && previousPage.index === index
          ? previousPage : { chapterId: id, index })
        pending = { chapterId: id, chapterIndex: chapter.index, paraIndex: currentPage, paraOffset: 0,
          percent: (currentPage + 1) * 100 / (paragraphs.length || 1), at: new Date().toISOString() }
      } else pending = readPosition()
      publishPercent(pending.percent)
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 650)
    }
    const scroll = () => {
      if (frameId) return
      frameId = window.requestAnimationFrame(() => {
        frameId = 0
        measure()
      })
    }
    function seekPage(index: number, initial = false) {
      const item = paragraphs[index]
      if (!item) return
      currentPage = index
      if (comicMode === 'single') {
        if (window.scrollY) window.scrollTo({ top: 0, behavior: 'instant' })
        item.querySelector('.comic-image')?.scrollTo({ left: 0, top: 0, behavior: 'instant' })
      } else {
        const top = initial && index === 0 && !linked ? 0 : window.scrollY + item.getBoundingClientRect().top - 70
        window.scrollTo({ top, behavior: 'instant' })
      }
      snappedAt = window.scrollY
      markAllDirty()
      if (!initial && comicMode === 'single') measure()
      else scroll()
    }
    seek.current = seekPage
    seekText.current = (index, offset) => {
      if (comicMode || !paragraphs[index]) return
      anchor?.removeAttribute('data-read-anchor')
      anchor = paragraphs[index]
      anchor.setAttribute('data-read-anchor', '')
      matchOffset = offset
      beginAlignment()
      alignAnchor()
      scroll()
    }
    const frame = window.requestAnimationFrame(() => {
      lastTarget.current = targetKey
      if (comicMode) seekPage(currentPage, true)
      else if (anchor) alignAnchor()
      else window.scrollTo({ top: (saved?.percent ?? 0) / 100 * ensureGeometry().range, behavior: 'instant' })
      const commit = () => {
        if (cancelled) return
        aligned = true
        if (anchor && suppressBar) alignAnchor()
        previous = window.scrollY
        setBarVisible(true)
        measure()
        window.addEventListener('scroll', scroll, { passive: true })
      }
      if (buffer?.current) void buffer.current.settled().then(active => { if (active) commit() })
      else commit()
    })
    const hide = () => { if (document.hidden) flush() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', flush)
    return () => {
      cancelled = true
      anchor?.removeAttribute('data-read-anchor')
      seek.current = () => {}
      seekText.current = () => {}
      capture.current = () => undefined
      observer?.disconnect()
      window.clearTimeout(barTimer)
      window.removeEventListener('pointerdown', releaseBar)
      window.removeEventListener('wheel', releaseBar)
      window.removeEventListener('touchmove', releaseBar)
      window.removeEventListener('keydown', releaseBar)
      window.cancelAnimationFrame(frame)
      window.cancelAnimationFrame(frameId)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [chapter, target, status, userId, comicMode, enabled, jump, buffer])
  return { progress, barVisible, page, seek, seekText, capture, positionReady: ready && enabled }
}
