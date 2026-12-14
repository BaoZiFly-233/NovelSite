import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { apiRequest, getApiToken, publicRequest } from '@/lib/api'
import { useBookService } from '@/services/book.service'
import { useReaderService } from '@/services/reader.service'
import { useUserService } from '@/services/user.service'
import type { Chapter, ReadProgress } from '@/types'

let writes = Promise.resolve()

function enqueue(token: string, action: () => Promise<unknown>) {
  writes = writes.then(async () => {
    if (token === getApiToken()) await action()
  }).catch(() => {
    if (token === getApiToken()) toast.error('阅读进度未同步', { id: 'progress-sync' })
  })
}

function readingRange(paragraphs: HTMLElement[]) {
  const body = paragraphs[0]?.closest<HTMLElement>('[data-reading-body]')
  return body ? Math.max(0, window.scrollY + body.getBoundingClientRect().bottom - window.innerHeight + 32) : 0
}

function position(chapter: Chapter, paragraphs: HTMLElement[]): ReadProgress {
  const range = readingRange(paragraphs)
  const result: ReadProgress = {
    chapterId: chapter.id, chapterIndex: chapter.index,
    percent: range ? Math.min(100, Math.max(0, window.scrollY / range * 100)) : paragraphs.length ? 100 : 0,
    at: new Date().toISOString(),
  }
  if (!window.scrollY || !paragraphs.length) return result
  let low = 0
  let high = paragraphs.length - 1
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (paragraphs[middle]!.getBoundingClientRect().bottom < 64) low = middle + 1
    else high = middle
  }
  const rect = paragraphs[low]!.getBoundingClientRect()
  if (rect.bottom >= 64 && rect.height) {
    result.paraIndex = low
    result.paraOffset = Math.max(0, Math.min(1, (64 - rect.top) / rect.height))
  }
  return result
}

export function useReadingPosition(chapter: Chapter | undefined, target: string | null, comicMode?: 'strip' | 'single') {
  const userId = useUserService((state) => state.currentUserId)
  const ready = useBookService((state) => state.status === 'ready')
  const [percent, setPercent] = useState(0)
  const [barVisible, setBarVisible] = useState(true)
  const lastVisit = useRef('')
  const lastTarget = useRef('')
  const [comicPage, setComicPage] = useState<{ chapterId: string; index: number }>()
  const lastPage = Math.max(0, (chapter?.illustrations?.length ?? 0) - 1)
  const page = comicPage && comicPage.chapterId === chapter?.id
    ? Math.min(comicPage.index, lastPage)
    : target === 'end' ? lastPage : 0
  const seek = useRef<(index: number) => void>(() => {})

  useEffect(() => {
    if (!chapter || !ready) return
    const token = getApiToken()
    if (!!token !== !!userId) return
    const { bookId, id } = chapter
    const paragraphs = Array.from(document.querySelectorAll<HTMLElement>('article [data-para]'))
    const progress = useReaderService.getState().progress[bookId]
    const targetKey = `${userId}:${id}:${target}`
    const resume = target !== 'start' || lastTarget.current === targetKey
    const saved = resume && (progress?.chapterId === id || (!progress?.chapterId && progress?.chapterIndex === chapter.index)) ? progress : undefined
    const linked = comicMode && lastTarget.current === targetKey ? undefined : target === 'end' ? paragraphs.at(-1) : target !== null && /^\d+$/.test(target) ? paragraphs[Number(target)] : undefined
    const anchor = saved?.paraIndex == null ? undefined : paragraphs[saved.paraIndex]
    let currentPage = Math.max(0, paragraphs.indexOf(linked ?? anchor ?? paragraphs[0]!))
    const visit = `${userId}:${id}`
    if (lastVisit.current !== visit) {
      lastVisit.current = visit
      const path = `chapters/${encodeURIComponent(id)}/view`
      if (token) {
        enqueue(token, async () => {
          await apiRequest(path, 'POST')
          if (token !== getApiToken() || userId !== useUserService.getState().currentUserId) return
          const item = { bookId, chapterId: id, chapterIndex: chapter.index, chapterTitle: chapter.title, at: new Date().toISOString() }
          useBookService.setState((state) => ({ history: [item, ...state.history.filter((entry) => entry.bookId !== bookId)].slice(0, 60) }))
        })
      } else void publicRequest(path, 'POST').catch(() => {})
    }
    let timer = 0
    let pending: ReadProgress | undefined
    let previous = 0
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
    let snappedAt = -1
    const scroll = () => {
      const current = window.scrollY
      if (current < 64 || current < previous - 12) setBarVisible(true)
      else if (current > previous + 12 && current > 140) setBarVisible(false)
      if (Math.abs(current - previous) > 12) previous = current
      if (comicMode) {
        if (comicMode === 'strip') {
          const center = window.innerHeight * 0.4
          let low = 0
          let high = paragraphs.length - 1
          while (low < high) {
            const middle = Math.floor((low + high) / 2)
            if (paragraphs[middle]!.getBoundingClientRect().bottom <= center) low = middle + 1
            else high = middle
          }
          if (current !== snappedAt) {
            snappedAt = -1
            currentPage = current < 4 ? 0 : low
          }
        }
        const index = currentPage
        setComicPage(previousPage => previousPage?.chapterId === id && previousPage.index === index
          ? previousPage : { chapterId: id, index })
        pending = { chapterId: id, chapterIndex: chapter.index, paraIndex: currentPage, paraOffset: 0,
          percent: (currentPage + 1) * 100 / paragraphs.length, at: new Date().toISOString() }
      } else pending = position(chapter, paragraphs)
      setPercent(pending.percent)
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 650)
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
      scroll()
    }
    seek.current = seekPage
    const frame = window.requestAnimationFrame(() => {
      lastTarget.current = targetKey
      if (comicMode) seekPage(currentPage, true)
      else if (linked) linked.scrollIntoView({ block: 'center', behavior: 'instant' })
      else {
        const rect = anchor?.getBoundingClientRect()
        const top = rect ? window.scrollY + rect.top + (saved?.paraOffset ?? 0) * rect.height - 64
          : (saved?.percent ?? 0) / 100 * readingRange(paragraphs)
        window.scrollTo({ top, behavior: 'instant' })
      }
      previous = window.scrollY
      setBarVisible(true)
      scroll()
      window.addEventListener('scroll', scroll, { passive: true })
    })
    const hide = () => { if (document.hidden) flush() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', flush)
    return () => {
      seek.current = () => {}
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [chapter, target, ready, userId, comicMode])
  return { percent, barVisible, page, seek }
}
