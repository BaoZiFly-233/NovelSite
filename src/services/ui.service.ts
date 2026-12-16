import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'
import { defaultColorTheme, isColorTheme, type ColorTheme } from '@/lib/color-themes'

export type ThemeMode = 'light' | 'dark' | 'system'
export type MotionPreference = 'system' | 'full' | 'off'
export type CommentTreeMode = 'keep' | 'compact' | 'indent'
export type SettingsTab = 'profile' | 'appearance' | 'reading' | 'notify' | 'display'

interface UIState {
  browseView: 'grid' | 'list'
  theme: ThemeMode
  colorTheme: ColorTheme
  setColorTheme: (colorTheme: ColorTheme) => void
  motion: MotionPreference
  setMotion: (motion: MotionPreference) => void
  commentTree: CommentTreeMode
  setCommentTree: (mode: CommentTreeMode) => void
  commentHeight: number
  setCommentHeight: (height: number) => void
  commandOpen: boolean
  authOpen: boolean
  settingsTab: SettingsTab | null
  backdrop: number
  searchHistory: string[]
  /** 持久化是否已经水合完成（SSR 首屏为 false） */
  hydrated: boolean
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  setCommandOpen: (open: boolean) => void
  setAuthOpen: (open: boolean) => void
  setSettingsTab: (tab: SettingsTab | null) => void
  setBackdrop: (strength: number) => void
  addSearch: (q: string) => void
  clearSearch: () => void
  setHydrated: (hydrated: boolean) => void
}

export function resolveDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(theme: ThemeMode, colorTheme: ColorTheme) {
  const root = document.documentElement
  root.classList.toggle('dark', resolveDark(theme))
  root.style.colorScheme = root.classList.contains('dark') ? 'dark' : 'light'
  root.dataset.theme = colorTheme
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      browseView: 'grid',
      theme: 'light',
      colorTheme: defaultColorTheme,
      setColorTheme: (colorTheme) => set({ colorTheme }),
      motion: 'system',
      setMotion: (motion) => set({ motion }),
      commentTree: 'keep',
      setCommentTree: (commentTree) => set({ commentTree }),
      commentHeight: 0,
      setCommentHeight: (commentHeight) => set({ commentHeight }),
      commandOpen: false,
      authOpen: false,
      settingsTab: null,
      backdrop: 85,
      searchHistory: [],
      hydrated: false,
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => {
        const next: ThemeMode = resolveDark(get().theme) ? 'light' : 'dark'
        set({ theme: next })
      },
      setCommandOpen: (commandOpen) => set({ commandOpen }),
      setAuthOpen: (authOpen) => set({ authOpen }),
      setSettingsTab: (settingsTab) => set({ settingsTab }),
      setBackdrop: (backdrop) => set({ backdrop }),
      addSearch: (q) => {
        const key = q.trim()
        if (!key) return
        set((s) => ({ searchHistory: [key, ...s.searchHistory.filter((x) => x !== key)].slice(0, 10) }))
      },
      clearSearch: () => set({ searchHistory: [] }),
      setHydrated: (hydrated) => set({ hydrated }),
    }),
    {
      name: 'zhiyuan-ui',
      merge: (saved, current) => {
        const state = { ...current, ...(saved as Partial<UIState>) }
        return {
          ...state,
          colorTheme: isColorTheme(state.colorTheme) ? state.colorTheme : defaultColorTheme,
          motion: state.motion === 'full' || state.motion === 'off' || state.motion === 'system' ? state.motion : 'system',
        }
      },
      storage: persistStorage,
      skipHydration: true,
      partialize: (s) => ({ theme: s.theme, colorTheme: s.colorTheme, motion: s.motion, commentTree: s.commentTree, commentHeight: s.commentHeight, searchHistory: s.searchHistory, backdrop: s.backdrop, browseView: s.browseView }),
    },
  ),
)
