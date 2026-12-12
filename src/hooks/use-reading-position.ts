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

function percentScrolled() {
  const max = document.documentElement.scrollHeight - window.innerHeight
  return max > 0 ? Math.min(100, Math.max(0, window.scrollY / max * 100)) : 0
}

function position(chapter: Chapter, paragraphs: HTMLElement[]): ReadProgress {
  const result: ReadProgress = {
    chapterId: chapter.id, chapterIndex: chapter.index, percent: percentScrolled(), at: new Date().toISOString(),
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

export function useReadingPosition(chapter: Chapter | undefined, target: string | null) {
  const userId = useUserService((state) => state.currentUserId)
  const ready = useBookService((state) => state.status === 'ready')
  const [percent, setPercent] = useState(0)
  const [barVisible, setBarVisible] = useState(true)
  const lastVisit = useRef('')

  useEffect(() => {
    if (!chapter || !ready) return
    const token = getApiToken()
    if (!!token !== !!userId) return
    const { bookId, id } = chapter
    const paragraphs = Array.from(document.querySelectorAll<HTMLElement>('article [data-para]'))
    const progress = useReaderService.getState().progress[bookId]
    const saved = progress?.chapterId === id || (!progress?.chapterId && progress?.chapterIndex === chapter.index) ? progress : undefined
    const linked = target === null ? undefined : paragraphs[Number(target)]
    const anchor = saved?.paraIndex == null ? undefined : paragraphs[saved.paraIndex]
    const visit = `${userId}:${id}`
    if (lastVisit.current !== visit) {
      lastVisit.current = visit
      const path = `chapters/${encodeURIComponent(id)}/view`
      if (token) {
        enqueue(token, async () => {
          await apiRequest(path, 'POST')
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
    const scroll = () => {
      const current = window.scrollY
      if (current > previous + 12 && current > 140) setBarVisible(false)
      else if (current < previous - 12) setBarVisible(true)
      previous = current
      pending = position(chapter, paragraphs)
      setPercent(pending.percent)
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 650)
    }
    const frame = window.requestAnimationFrame(() => {
      if (linked) linked.scrollIntoView({ block: 'center', behavior: 'instant' })
      else {
        const rect = anchor?.getBoundingClientRect()
        const top = rect ? window.scrollY + rect.top + (saved?.paraOffset ?? 0) * rect.height - 64
          : (saved?.percent ?? 0) / 100 * (document.documentElement.scrollHeight - window.innerHeight)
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
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [chapter, target, ready, userId])
  return { percent, barVisible }
}
