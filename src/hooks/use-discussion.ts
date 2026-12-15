import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { publicRequest } from '@/lib/api'
import { mergeById } from '@/lib/utils'
import { loadInteractions, useSocialService } from '@/services/social.service'
import type { Comment } from '@/types'
import type { DiscussionItem, DiscussionPage } from '../../shared/contracts/comment'

export type DiscussionComment = DiscussionItem<Comment>
export type DiscussionResult = DiscussionPage<Comment>

export function loadDiscussion(target: Pick<Comment, 'targetType' | 'targetId'>, page: number, pageSize: number, signal: AbortSignal, options: Record<string, string>) {
  const query = new URLSearchParams({ targetType: target.targetType, targetId: target.targetId, page: String(page), pageSize: String(pageSize), ...options })
  return publicRequest<DiscussionResult>(`comments/discussion?${query}`, 'GET', signal)
}

interface Options {
  target: Pick<Comment, 'targetId' | 'targetType' | 'chapterId' | 'paraIndex'>
  initialCount: number
  sort: 'new' | 'hot'
  linked: string | null
  container: RefObject<HTMLDivElement | null>
  onTotal?: (count: number) => void
}

export function useDiscussion({ target, initialCount, sort, linked, container, onTotal }: Options) {
  const { targetId, targetType, chapterId, paraIndex } = target
  const [nearby, setNearby] = useState(targetType !== 'chapter')
  const [sent, setSent] = useState<string | null>(null)
  const [data, setData] = useState<DiscussionResult>()
  const [resultState, setResultState] = useState<{ query: string; failed: boolean }>()
  const [retry, setRetry] = useState(0)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const requested = useRef(0)
  const focus = sent ?? linked
  const [refreshFocus, setRefreshFocus] = useState<string>()
  const enabled = nearby || !!focus || (typeof window !== 'undefined' && !window.IntersectionObserver)
  const query = JSON.stringify([targetId, targetType, sort, page, linked, initialCount, retry, revision])
  const loading = enabled && resultState?.query !== query
  const error = !loading && !!resultState?.failed

  useEffect(() => {
    const element = container.current
    if (!element || enabled) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNearby(true)
    }, { rootMargin: '500px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [enabled, container])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const sequence = ++requested.current
    const locate = refreshFocus ?? linked
    loadDiscussion({ targetId, targetType }, page, initialCount, controller.signal, { sort, ...(locate && page === 1 ? { focus: locate } : {}) })
      .then(result => {
        if (controller.signal.aborted || sequence !== requested.current) return
        setData(previous => {
          const items = page > 1 && previous ? previous.items : result.path.slice(0, 1)
          const previews = page > 1 && previous ? previous.previews : result.path.slice(1)
          return { ...result, items: mergeById(items, result.items), previews: mergeById(previews, result.previews), path: page > 1 && previous ? previous.path : result.path }
        })
        setResultState({ query, failed: false })
      }).catch(() => { if (!controller.signal.aborted && sequence === requested.current) setResultState({ query, failed: true }) })
    return () => controller.abort()
  }, [enabled, targetId, targetType, sort, page, linked, initialCount, query, refreshFocus])

  useEffect(() => {
    if (!data) return
    const ids = new Set<string>()
    for (const source of [data.items, data.previews, data.path]) for (const item of source) ids.add(item.id)
    if (ids.size) void loadInteractions({ commentIds: [...ids] })
  }, [data])

  const total = data?.total
  useEffect(() => {
    if (total === undefined) return
    onTotal?.(total)
    if (!chapterId || paraIndex == null) return
    useSocialService.setState(state => {
      const stats = state.paragraphStats[chapterId]
      if (stats?.[paraIndex]?.count === total) return state
      return { paragraphStats: { ...state.paragraphStats, [chapterId]: { ...stats, [paraIndex]: { ...(stats?.[paraIndex] ?? { top: null }), count: total } } } }
    })
  }, [total, chapterId, paraIndex, onTotal])

  function published(comment: Comment) {
    setSent(comment.id)
    if (!data || loading || error) return refresh(comment.id)
    if (data.items.some(row => row.id === comment.id) || data.previews.some(row => row.id === comment.id)) {
      const replace = (row: DiscussionComment) => row.id === comment.id ? { ...row, ...comment, media: comment.media } : row
      setData(current => current && ({ ...current, items: current.items.map(replace), previews: current.previews.map(replace), path: current.path.map(replace) }))
      useSocialService.setState(state => ({ comments: state.comments.map(item => item.id === comment.id ? comment : item) }))
      return
    }
    const item = { ...comment, replyCount: 0 }
    const bump = (row: DiscussionComment) => row.id === comment.replyToId ? { ...row, replyCount: row.replyCount + 1 } : row
    setData({ ...data, total: data.total + 1,
      items: comment.replyToId ? data.items.map(bump) : mergeById([item], data.items),
      previews: comment.replyToId ? mergeById(data.previews.map(bump), [item]) : data.previews,
    })
  }

  function refresh(id?: string) {
    setSent(id ?? null)
    setRefreshFocus(id)
    requested.current++
    setPage(1)
    setRevision(value => value + 1)
  }

  const replies = useMemo(() => {
    const grouped = new Map<string, DiscussionComment[]>()
    for (const item of data?.previews ?? []) {
      if (!item.replyToId) continue
      const children = grouped.get(item.replyToId) ?? []
      children.push(item)
      grouped.set(item.replyToId, children)
    }
    for (const children of grouped.values()) {
      children.sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id.localeCompare(second.id))
    }
    return grouped
  }, [data?.previews])

  const append = useCallback((parent: string, result: DiscussionResult) => {
    const update = (item: DiscussionComment) => item.id === parent ? { ...item, replyCount: result.total } : item
    setData(previous => previous && ({ ...previous, items: previous.items.map(update),
      previews: mergeById(mergeById(previous.previews.map(update), result.items), result.previews) }))
  }, [])

  return { data, enabled, loading, error, focus, published, revision, refresh, replies, append,
    more: () => error ? setRetry(value => value + 1) : setPage(value => value + 1) }
}
