import { useEffect, useEffectEvent, useState } from 'react'
import { toast } from 'sonner'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { ApiError, apiRequest, getApiToken } from '@/lib/api'
import { notifyInboxChange, useNotificationService } from '@/services/notification.service'
import type { Notification } from '@/types'
import { noticeTypesFor, type NoticeBatch, type NoticeFilter, type NoticePage } from '../../../shared/contracts/notifications'

const pageSize = 20

export function useInbox() {
  const { ask, confirmation } = useConfirmation()
  const [filter, setFilter] = useState<NoticeFilter>('all')
  const [unread, setUnread] = useState(false)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<NoticePage<Notification>>()
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(new Set<string>())
  const [all, setAll] = useState(false)
  const [snapshot, setSnapshot] = useState<{ through: number; unreadVersion: number }>()
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState<{ key: string; error?: string }>()
  const [incoming, setIncoming] = useState(false)
  const version = useNotificationService(state => state.inboxVersion)
  const totalUnread = useNotificationService(state => state.unread)
  const count = all ? Math.max(0, (data?.total ?? 0) - selected.size) : selected.size
  const checked = (id: string) => all !== selected.has(id)
  const pageChecked = !!data?.items.length && data.items.every(item => checked(item.id))
  const key = [page, filter, unread, revision, version].join(':')
  const loading = loaded?.key !== key
  const error = loading ? undefined : loaded?.error
  const reload = () => setRevision(value => value + 1)

  function clear() {
    setSelected(new Set())
    setAll(false)
    setSelecting(false)
    setSnapshot(undefined)
  }
  function reset() {
    clear()
    setPage(1)
    setIncoming(false)
    reload()
  }
  const refresh = useEffectEvent(() => {
    if (!selecting && page === 1 && window.scrollY < 100 && !busy) reload()
    else setIncoming(true)
  })
  const receive = useEffectEvent((notice: Notification) => {
    const matches = filter === 'all' || noticeTypesFor(filter)?.includes(notice.type)
    if (matches && (!unread || !notice.read)) refresh()
    if (!notice.read) setData(previous => {
      if (!previous || previous.items.some(item => item.id === notice.id)) return previous
      const counts = { ...previous.counts }
      for (const type of ['all', notice.type, 'interaction', 'service']) {
        if (type === 'all' || noticeTypesFor(type)?.includes(notice.type)) counts[type] = (counts[type] ?? 0) + 1
      }
      return { ...previous, counts }
    })
  })
  useEffect(() => useNotificationService.subscribe((state, previous) => {
    if (state.arrival && state.arrival !== previous.arrival) receive(state.arrival)
  }), [])

  const scope = useEffectEvent(() => snapshot?.through ?? (incoming ? data?.through : undefined))
  const accept = useEffectEvent((result: NoticePage<Notification>) => {
    if (all && unread && snapshot && snapshot.unreadVersion !== result.unreadVersion) {
      reset()
      toast('未读范围已变化，请重新选择')
      return
    }
    if (page > 1 && !result.items.length) {
      setPage(Math.max(1, Math.ceil(result.total / pageSize)))
      return
    }
    setData(result)
    setLoaded({ key })
    useNotificationService.setState({ unread: result.counts.all ?? 0 })
  })
  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize), type: filter, unread: unread ? '1' : '0' })
    const through = scope()
    if (through !== undefined) query.set('through', String(through))
    void apiRequest<NoticePage<Notification>>('notifications/inbox?' + query, 'GET', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) accept(result)
    }).catch(reason => {
      if (!controller.signal.aborted) setLoaded({ key, error: reason.message || '通知加载失败' })
    })
    return () => controller.abort()
  }, [page, filter, unread, key])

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
    if (busy) return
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
  function batch(action: NoticeBatch['action'], every = false) {
    if (!data) return
    const result: NoticeBatch = every || all ? {
      action, selection: { type: filter, unread, through: snapshot?.through ?? data.through,
        unreadVersion: snapshot?.unreadVersion ?? data.unreadVersion, except: every ? [] : [...selected] },
    } : { action, ids: [...selected] }
    if (action === 'delete') ask({ title: '删除通知？', description: '将永久删除所选的 ' + count + ' 条通知。', action: '确认删除', destructive: true }, () => void change(result))
    else void change(result)
  }
  return {
    filter, unread, page, data, totalUnread, selecting, count, checked, pageChecked, all, toggle, confirmation, incoming,
    busy, loading, error, disabled: busy || loading || !!error, batch, reset, setPage,
    pages: Math.max(1, Math.ceil((data?.total ?? 0) / pageSize)),
    choose: (value: NoticeFilter) => { setFilter(value); reset() },
    showUnread: (value: boolean) => { setUnread(value); reset() },
    read: (id: string) => void change({ action: 'read', ids: [id] }),
    clearRead: () => ask({ title: '清除全部已读通知？', description: '所有分类的已读通知都将删除，未读通知会保留。', action: '清除已读', destructive: true }, () => void change('clear-read')),
    select: () => {
      if (selecting) clear()
      else if (data) {
        setSelecting(true)
        setSnapshot({ through: data.through, unreadVersion: data.unreadVersion })
      }
    },
    selectAll: () => { setSelected(new Set()); setAll(true) },
  }
}
