import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { ApiError, apiRequest, getApiToken } from '@/lib/api'
import { notifyInboxChange, useNotificationService } from '@/services/notification.service'
import type { Notification } from '@/types'
import { noticeTypesFor, type NoticeBatch, type NoticeFilter, type NoticePage, type NoticeSearchTargets } from '../../../shared/contracts/notifications'

const pageSize = 20

// SQLite 的 lower() 只折叠 ASCII 字母，实时提醒与服务端检索保持一致。
function lower(text: string) {
  return text.replace(/[A-Z]/g, letter => letter.toLowerCase())
}

export function useInbox() {
  const { ask, confirmation } = useConfirmation()
  const [filter, setFilter] = useState<NoticeFilter>('all')
  const [unread, setUnread] = useState(false)
  const [input, setInput] = useState('')
  const [composing, setComposing] = useState(false)
  const [debouncing, setDebouncing] = useState(false)
  const q = input.trim()
  const searching = !!q || composing
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<NoticePage<Notification>>()
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(new Set<string>())
  const [all, setAll] = useState(false)
  const [snapshot, setSnapshot] = useState<{ through: number; unreadVersion: number; total: number }>()
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState<{ key: string; error?: string }>()
  const [incoming, setIncoming] = useState(false)
  const version = useNotificationService(state => state.inboxVersion)
  const totalUnread = useNotificationService(state => state.unread)
  const count = all ? Math.max(0, (snapshot?.total ?? 0) - selected.size) : selected.size
  const checked = (id: string) => all !== selected.has(id)
  const pageChecked = !!data?.items.length && data.items.every(item => checked(item.id))
  const key = [page, filter, unread, revision, version].join(':')
  const loading = composing || debouncing || loaded?.key !== key
  const error = loading ? undefined : loaded?.error
  const disabled = busy || loading || !!error
  const reload = () => setRevision(value => value + 1)
  const confirmationVersion = useRef(0)
  useLayoutEffect(() => () => { confirmationVersion.current++ }, [key, selected, all, snapshot])

  function clear() {
    setSelected(new Set())
    setAll(false)
    setSelecting(false)
    setSnapshot(undefined)
  }
  function reset() {
    clear()
    setData(undefined)
    setPage(1)
    setIncoming(false)
    reload()
  }
  function search(value: string, inComposition = composing) {
    if (busy) return
    setInput(value)
    if (q === value.trim() && composing === inComposition) return
    setComposing(inComposition)
    setDebouncing(!!value.trim())
    reset()
  }
  useEffect(() => {
    if (composing || !debouncing) return
    const timer = window.setTimeout(() => setDebouncing(false), 250)
    return () => window.clearTimeout(timer)
  }, [q, composing, debouncing])

  const refresh = useEffectEvent(() => {
    if (!selecting && page === 1 && (!data || window.scrollY < 100) && !busy) reload()
    else setIncoming(true)
  })
  const unconfirmed = useRef(0)
  const receive = useEffectEvent((notice: Notification, counted: boolean) => {
    const matches = filter === 'all' || noticeTypesFor(filter)?.includes(notice.type)
    if (!composing && !debouncing && matches && (!unread || !notice.read)
      && (!q || lower(notice.title).includes(lower(q)) || lower(notice.content).includes(lower(q)))) refresh()
    if (!notice.read && !counted && !data?.items.some(item => item.id === notice.id)) setCounts(previous => {
      const next = { ...previous }
      for (const type of ['all', notice.type, 'interaction', 'service']) {
        if (type === 'all' || noticeTypesFor(type)?.includes(notice.type)) next[type] = (next[type] ?? 0) + 1
      }
      return next
    })
  })
  const scope = useEffectEvent(() => snapshot?.through ?? (incoming ? data?.through : undefined))
  const isCurrent = useEffectEvent((requestKey: string) => requestKey === key && !composing && !debouncing)
  const accept = useEffectEvent((result?: NoticePage<Notification>) => {
    if (!result) {
      setLoaded({ key, error: '通知加载失败' })
      return
    }
    // 即使上限不变，被排除的通知也可能在另一标签页被删除或移出未读范围。
    if (snapshot && (snapshot.through !== result.through || snapshot.total !== result.total
      || (unread && snapshot.unreadVersion !== result.unreadVersion))) {
      clear()
      toast(unread ? '未读范围已变化，请重新选择' : '通知范围已变化，请重新选择')
    }
    if (page > 1 && !result.items.length) {
      setPage(Math.max(1, Math.ceil(result.total / pageSize)))
      return
    }
    setData(result)
    setLoaded({ key })
    return result.counts
  })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const token = getApiToken()
    const current = () => !signal.aborted && token === getApiToken() && isCurrent(key)
    let pending = true
    let crossed = false
    let timer = 0
    const unsubscribe = useNotificationService.subscribe((state, previous) => {
      const notice = state.arrival
      if (!notice || notice === previous.arrival) return
      const delayed = !notice.read && !!q && unconfirmed.current > 0
      if (delayed) unconfirmed.current--
      const counted = delayed && !pending && current()
      if (counted) {
        // 服务已为这条 SSE 加一。核对前保留检索返回的计数，避免重复跳动。
        useNotificationService.setState({ unread: previous.unread })
      }
      receive(notice, counted)
      if (notice.read) return
      if (pending) crossed = true
      else if (timer || counted) scheduleCounts()
    })
    function applyCounts(counts?: Record<string, number>) {
      pending = false
      if (!current()) return
      if (crossed) return scheduleCounts()
      const known = useNotificationService.getState().unread
      if (!counts) return // 补查失败不影响列表，下次列表请求会重新校准。
      // 检索结果的全量未读数可能领先于 SSE。只为尚未收到的增量安排核对。
      const next = counts.all ?? 0
      unconfirmed.current = q ? Math.min(next, unconfirmed.current + Math.max(0, next - known)) : 0
      setCounts(counts)
      useNotificationService.setState({ unread: next })
    }
    function scheduleCounts() {
      // 连续到达时等消息暂停再查；请求期间有新消息也只合并为一次后续补查。
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        if (!current()) return
        timer = 0
        pending = true
        crossed = false
        const fresh = await apiRequest<{ byType: Record<string, number> }>('notifications/counts', 'GET', undefined, signal).catch(() => undefined)
        applyCounts(fresh?.byType)
      }, 300)
    }
    async function load() {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize), type: filter, unread: unread ? '1' : '0' })
      const through = scope()
      if (through !== undefined) query.set('through', String(through))
      const path = q ? 'notifications/inbox/search?' : 'notifications/inbox?'
      const result = await apiRequest<NoticePage<Notification>>(path + query, q ? 'POST' : 'GET', q ? { q } : undefined, signal).catch(() => undefined)
      if (!current()) return
      const counts = accept(result)
      if (counts) applyCounts(counts)
    }
    if (!composing && !debouncing) void load()
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [page, filter, unread, q, composing, debouncing, key])

  function toggle(ids: string[], select: boolean) {
    const next = new Set(selected)
    for (const id of ids) {
      if (all !== select) next.add(id)
      else next.delete(id)
    }
    if (next.size > 1000) return toast.error('手动选择最多 1000 条，请使用跨页全选')
    setSelected(next)
  }
  async function change(batch: NoticeBatch | 'clear-read') {
    if (disabled || (batch === 'clear-read' && searching)) return
    const token = getApiToken()
    setBusy(true)
    try {
      if (batch === 'clear-read') await apiRequest('notifications/read', 'DELETE')
      else await apiRequest('notifications/batch', 'POST', batch)
      if (token !== getApiToken()) return
      clear()
      setIncoming(false)
      reload()
      notifyInboxChange()
      void useNotificationService.getState().refresh()
    } catch (failure) {
      if (token !== getApiToken()) return
      if (failure instanceof ApiError && failure.code === 'NOTICE_SELECTION_CHANGED') reset()
      toast.error(failure instanceof Error ? failure.message : '操作未确认，请刷新核对')
    } finally { setBusy(false) }
  }
  function confirmChange(details: Parameters<typeof ask>[0], result: NoticeBatch | 'clear-read') {
    const token = getApiToken()
    const before = confirmationVersion.current
    ask(details, () => {
      if (token !== getApiToken()) return
      if (before !== confirmationVersion.current) return toast('通知范围已变化，请重新选择')
      void change(result)
    })
  }
  function inScope(action: NoticeBatch['action'], targets: NoticeSearchTargets): NoticeBatch {
    return q ? { action, search: { q, ...targets } } : { action, ...targets }
  }
  function batch(action: NoticeBatch['action'], every = false) {
    if (disabled || !data?.total || (every ? selecting : !count)) return
    const result = inScope(action, every || all ? {
      selection: { type: filter, unread, through: snapshot?.through ?? data.through,
        unreadVersion: snapshot?.unreadVersion ?? data.unreadVersion, except: every ? [] : [...selected] },
    } : { ids: [...selected] })
    if (action === 'delete') confirmChange({ title: '删除通知？', description: '将永久删除' + (q ? '搜索结果中' : '') + '所选的 ' + count + ' 条通知。', action: '确认删除', destructive: true }, result)
    else void change(result)
  }
  return {
    input, search, searching, composing, filter, unread, page, data, counts, totalUnread, selecting, count, checked, pageChecked, all, toggle, confirmation, incoming,
    busy, loading, error, disabled, batch, reset, retry: reload, setPage,
    pages: Math.max(1, Math.ceil((data?.total ?? 0) / pageSize)),
    choose: (value: NoticeFilter) => { setFilter(value); reset() },
    showUnread: (value: boolean) => { setUnread(value); reset() },
    read: (id: string) => void change(inScope('read', { ids: [id] })),
    clearRead: () => {
      if (!disabled && !searching && !selecting) confirmChange({ title: '清除全部已读通知？', description: '所有分类的已读通知都将删除，未读通知会保留。', action: '清除已读', destructive: true }, 'clear-read')
    },
    select: () => {
      if (selecting) clear()
      else if (data) {
        setSelecting(true)
        setSnapshot({ through: data.through, unreadVersion: data.unreadVersion, total: data.total })
      }
    },
    selectAll: () => { setSelected(new Set()); setAll(true) },
  }
}
