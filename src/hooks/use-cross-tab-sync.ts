import { useEffect } from 'react'
import { getApiToken } from '@/lib/api'
import { applyHistoryClear, loadLibrary, loadLibraryDetails, useBookService } from '@/services/book.service'
import { applyNotificationSync, onNotificationSync, useNotificationService } from '@/services/notification.service'
import { useReaderService } from '@/services/reader.service'
import { paperPreferences } from '@/lib/reader-paper'
import { useUIStore } from '@/services/ui.service'
import { isColorTheme } from '@/lib/color-themes'
import { useUserService } from '@/services/user.service'

export function useCrossTabSync() {
  useEffect(() => {
    if (!('BroadcastChannel' in window)) return
    const channel = new BroadcastChannel('novelsite:sync:v1')
    let applying = false
    let disposed = false
    let pendingRefresh: string | null = null
    let refreshTimer = 0
    const publish = (type: string, value?: unknown) => {
      if (!applying && !disposed) channel.postMessage({ type, value, userId: useUserService.getState().currentUserId })
    }
    const offTheme = useUIStore.subscribe((state, previous) => {
      if (state.theme !== previous.theme || state.colorTheme !== previous.colorTheme || state.motion !== previous.motion) {
        publish('theme', { theme: state.theme, colorTheme: state.colorTheme, motion: state.motion })
      }
    })
    const refreshLibrary = () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        const token = pendingRefresh
        if (disposed || !token || token !== getApiToken()) return
        const state = useBookService.getState()
        if (Object.values(state.busy).some(Boolean)) return
        pendingRefresh = null
        const request = state.detailsStatus === 'idle' ? loadLibrary() : loadLibraryDetails(true)
        void request.finally(() => {
          if (disposed || token !== getApiToken()) return
          const current = useBookService.getState()
          if (state.localRevision !== current.localRevision || state.busy !== current.busy) {
            pendingRefresh = token
            refreshLibrary()
          }
        })
      }, 150)
    }
    const offShelf = useBookService.subscribe((state, previous) => {
      if (state.historyRevision > previous.historyRevision) publish('history-cleared')
      else if (state.localRevision > previous.localRevision) publish('library')
      if (pendingRefresh && state.busy !== previous.busy && !Object.values(state.busy).some(Boolean)) refreshLibrary()
    })
    const offReader = useReaderService.subscribe((state, previous) => {
      if (state.bookmarkRevision > previous.bookmarkRevision) publish('bookmarks')
      if (state.progress !== previous.progress) publish('progress', state.progress)
      if (state.settings.dayPaper !== previous.settings.dayPaper || state.settings.nightPaper !== previous.settings.nightPaper) {
        publish('paper', paperPreferences(state.settings))
      }
    })
    const offNotifications = onNotificationSync(op => {
      if (!disposed) channel.postMessage({ type: 'notifications', value: op, userId: useUserService.getState().currentUserId })
    })
    channel.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object') return
      if (data.type !== 'theme' && data.userId !== useUserService.getState().currentUserId) return
      applying = true
      try {
        if (data.type === 'theme') {
          const value = data.value
          if (!value || !['light', 'dark', 'system'].includes(value.theme) || !['system', 'full', 'off'].includes(value.motion)) return
          useUIStore.setState({
            theme: value.theme,
            colorTheme: isColorTheme(value.colorTheme) ? value.colorTheme : useUIStore.getState().colorTheme,
            motion: value.motion === 'off' || value.motion === 'system' ? value.motion : 'full',
          })
        } else if (data.type === 'paper' && data.value && typeof data.value === 'object') {
          useReaderService.setState(state => ({ settings: { ...state.settings, ...paperPreferences(data.value) } }))
        } else if (data.type === 'progress' && data.value && typeof data.value === 'object') {
          const progress = { ...useReaderService.getState().progress }
          for (const [bookId, value] of Object.entries(data.value) as [string, (typeof progress)[string]][]) {
            if (value && typeof value.at === 'string' && (!progress[bookId] || value.at > progress[bookId].at)) progress[bookId] = value
          }
          useReaderService.setState({ progress })
        } else if (data.type === 'notifications' && data.value && typeof data.value === 'object') {
          if (data.value.type === 'refresh') void useNotificationService.getState().refresh()
          const patch = applyNotificationSync(useNotificationService.getState(), data.value)
          if (data.value.type === 'receive') {
            if (patch) useNotificationService.setState(patch)
          } else useNotificationService.setState(state => ({ ...patch, inboxVersion: state.inboxVersion + 1 }))
        } else if (data.type === 'history-cleared' && getApiToken()) {
          applyHistoryClear()
        } else if ((data.type === 'library' || data.type === 'bookmarks') && getApiToken()) {
          if (data.type === 'bookmarks') useReaderService.setState(state => ({ bookmarkRevision: state.bookmarkRevision + 1 }))
          pendingRefresh = getApiToken()
          refreshLibrary()
        }
      } finally { applying = false }
    }
    return () => { disposed = true; window.clearTimeout(refreshTimer); offTheme(); offShelf(); offReader(); offNotifications(); channel.close() }
  }, [])
}
