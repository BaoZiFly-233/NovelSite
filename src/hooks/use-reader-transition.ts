import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject, type MouseEvent } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { ApiError, assetUrl } from '@/lib/api'
import type { ReaderBuffer } from '@/components/reader/ReaderBuffer'
import { fetchChapter, fetchDirectory } from '@/lib/chapter-cache'
import { observeRequest } from '@/lib/inflight'
import { resolveTurn, type ReadingLocation, type TurnIntent } from '@/lib/reader-turn'
import { useRouteNavigate } from '@/lib/route-motion'
import { motionTokens } from '@/motion/tokens'
import type { ComicTurn } from './use-comic-turn'

interface ReaderOptions {
  chapter: ReadingLocation['chapter'] | undefined
  navigation: ReadingLocation['navigation'] | undefined
  page: number
  comic: boolean
  paged: boolean
  animate: boolean
  smooth: boolean
  turnRef: RefObject<ComicTurn | null>
  buffer: RefObject<ReaderBuffer | null>
  seek: (page: number, discuss: boolean) => void
}

let warmed: { url: string; promise: Promise<void> } | undefined

export function prepareImage(url: string) {
  if (warmed?.url === url) return warmed.promise
  const image = new Image()
  image.decoding = 'async'
  image.src = assetUrl(url)
  const promise = image.decode().then(() => {
    if (!image.naturalWidth) throw new Error('画页不可用')
  }).finally(() => {
    if (warmed?.promise === promise) warmed = undefined
  })
  warmed = { url, promise }
  return promise
}

interface Task {
  intent: TurnIntent
  controller: AbortController
  start: ReadingLocation
  since: number
  timer: number
}

function cancel(task: Task | null) {
  if (!task) return
  task.controller.abort()
  window.clearTimeout(task.timer)
}

export function useReaderTransition({ chapter, navigation, page, comic, paged, animate, smooth, turnRef, buffer, seek }: ReaderOptions) {
  const navigate = useRouteNavigate()
  const { key } = useLocation()
  const task = useRef<Task | null>(null)
  const errorToast = useRef<string | number | undefined>(undefined)
  const clearError = useCallback(() => {
    if (errorToast.current !== undefined) toast.dismiss(errorToast.current)
    errorToast.current = undefined
  }, [])
  const playing = useRef<Promise<void> | null>(null)
  const visual = useRef(page)
  const screen = useRef<{ frame: number; target: number } | null>(null)
  const [waiting, setWaiting] = useState<number | null>(null)
  const single = comic && paged
  const stopScreen = useCallback(() => {
    if (screen.current) cancelAnimationFrame(screen.current.frame)
    screen.current = null
  }, [])
  useLayoutEffect(() => { if (!playing.current) visual.current = page }, [page, key, single])
  useLayoutEffect(() => {
    const reset = () => {
      cancel(task.current)
      task.current = null
      playing.current = null
      stopScreen()
      setWaiting(null)
      clearError()
    }
    window.addEventListener('popstate', reset)
    window.addEventListener('wheel', stopScreen, { passive: true })
    window.addEventListener('touchstart', stopScreen, { passive: true })
    return () => {
      reset()
      window.removeEventListener('popstate', reset)
      window.removeEventListener('wheel', stopScreen)
      window.removeEventListener('touchstart', stopScreen)
    }
  }, [key, single, stopScreen, clearError])
  useEffect(() => {
    if (!animate || !smooth) stopScreen()
    if (!animate) document.querySelectorAll('[data-reader-live] .comic-track').forEach(track => {
      track.getAnimations({ subtree: true }).filter(item => item.id.startsWith('reader-')).forEach(item => item.finish())
    })
  }, [animate, smooth, stopScreen])

  const request = useCallback(function submit(intent: TurnIntent) {
    if (!chapter || !navigation) return
    stopScreen()
    const previous = task.current
    cancel(previous)
    clearError()
    const rapid = !!previous || !!buffer.current?.pending()
    const controller = new AbortController()
    const { signal } = controller
    const start = previous?.start ?? { chapter, navigation, page }
    const since = previous?.since ?? performance.now()
    const current: Task = { intent, controller, start, since, timer: 0 }
    task.current = current
    buffer.current?.hold(signal)
    const direction = Math.sign(intent.offset || (intent.index ?? page) - page) || 1
    let navigating = false
    const run = async () => {
      const target = await resolveTurn(start, intent, fetchChapter, signal, fetchDirectory)
      signal.throwIfAborted()
      const crossing = target.chapter.id !== chapter.id
      const image = target.chapter.illustrations?.[target.page]
      if (crossing && comic && image) await observeRequest(prepareImage(image.url), signal)
      if (playing.current) await playing.current
      const handoff = crossing ? buffer.current?.moving() : buffer.current?.enter()
      if (handoff) await handoff
      signal.throwIfAborted()
      const comicView = turnRef.current
      if (!crossing && single && visual.current !== target.page) {
        if (!comicView) throw new Error('画页未就绪')
        await comicView.prepare(target.page, signal)
      }
      signal.throwIfAborted()
      window.clearTimeout(current.timer)
      setWaiting(null)
      if (crossing) {
        const landing = comic ? String(target.page) : intent.end ? 'end' : 'start'
        const search = landing === 'end' ? '?p=end' : ''
        await navigate(`/read/${chapter.bookId}/${target.chapter.id}${search}`, {
          viewTransition: false, preventScrollReset: true,
          state: { readerEntry: landing, readerRapid: rapid },
        })
        navigating = true
        return
      }
      if (single && comicView && visual.current !== target.page) {
        const duration = rapid ? motionTokens.reader.rapid : Math.abs(target.page - visual.current) > 1 ? motionTokens.reader.jump : motionTokens.reader.comic
        const from = visual.current
        const turn = comicView.show(from, target.page, animate && document.documentElement.dataset.motion === 'full' ? duration : 0)
        playing.current = turn
        try {
          await turn
          if (playing.current === turn) {
            visual.current = target.page
            seek(target.page, !signal.aborted && !!intent.discuss)
          }
        } finally {
          if (playing.current === turn) playing.current = null
        }
        return
      }
      signal.throwIfAborted()
      if (comic && (target.page !== visual.current || intent.discuss)) seek(target.page, !!intent.discuss)
    }
    const delay = motionTokens.loading.indicatorMs - (performance.now() - since)
    if (delay <= 0) setWaiting(direction)
    else current.timer = window.setTimeout(() => setWaiting(direction), delay)
    const frame = requestAnimationFrame(() => {
      void run().catch(error => {
        if (signal.aborted) return
        if (error instanceof ApiError && ['BOOK_NOT_FOUND', 'CHAPTER_NOT_FOUND', 'FORBIDDEN', 'UNAUTHORIZED'].includes(error.code)) {
          toast.error('章节已下架或不可访问')
          if (error.code !== 'CHAPTER_NOT_FOUND') navigate(`/book/${chapter.bookId}`, { replace: true })
          return
        }
        errorToast.current = toast.error('加载失败，已保留当前页', {
          action: { label: '重试', onClick: () => submit(intent) },
        })
      }).finally(() => {
        if (navigating || task.current !== current) return
        task.current = null
        cancel(current)
        setWaiting(null)
      })
    })
    signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true })
  }, [chapter, navigation, page, comic, single, navigate, turnRef, buffer, seek, animate, stopScreen, clearError])

  const advance = useCallback((direction: number, pages: boolean, end = false) => {
    const last = task.current?.intent
    const base = last?.pages === pages ? last : { offset: 0, pages }
    request({ ...base, offset: base.offset + direction, end, discuss: false })
  }, [request])
  const step = useCallback((direction: number) => {
    if (comic || !paged || task.current) { advance(direction, comic); return }
    const body = document.querySelector<HTMLElement>('[data-reader-live] [data-reading-body]')
    if (!body) return
    const bottom = Math.max(0, scrollY + body.getBoundingClientRect().bottom - innerHeight + 96)
    const from = screen.current?.target ?? scrollY
    if ((direction > 0 && from >= bottom - 4) || (direction < 0 && from <= 4)) {
      advance(direction, false, direction < 0)
      return
    }
    const target = Math.min(bottom, Math.max(0, from + direction * Math.max(120, innerHeight - 144)))
    const duration = screen.current ? motionTokens.reader.rapid : motionTokens.reader.screen
    stopScreen()
    if (!animate || !smooth) { window.scrollTo({ top: target, behavior: 'instant' }); return }
    const start = performance.now()
    const origin = scrollY
    const move = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / duration))
      window.scrollTo({ top: origin + (target - origin) * (1 - (1 - progress) ** 3), behavior: 'instant' })
      screen.current = progress < 1 ? { frame: requestAnimationFrame(move), target } : null
    }
    screen.current = { frame: requestAnimationFrame(move), target }
  }, [advance, animate, comic, paged, smooth, stopScreen])
  const seekPage = useCallback((index: number, discuss = false) => {
    if (index >= 0 && index < (chapter?.illustrations?.length ?? 0)) request({ index, pages: true, offset: 0, discuss })
  }, [chapter, request])
  const chapterLink = (event: MouseEvent<HTMLAnchorElement>, direction: number) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    advance(direction, single)
  }
  return { waiting, step, seekPage, chapterLink, goChapter: (target: string) => request({ target, offset: 0, pages: false }) }
}
