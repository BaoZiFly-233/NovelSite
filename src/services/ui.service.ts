import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

export type ThemeMode = 'light' | 'dark' | 'system'
export type MotionPreference = 'system' | 'full' | 'light' | 'off'

/**
 * 主题色系统
 * 每个主题只改变 --primary / --ring（见 src/index.css），表面与文字保持中性。
 */
export type ColorTheme = 'zinc' | 'sakura' | 'sky' | 'violet' | 'mint' | 'amber' | 'indigo' | 'crimson'

export const COLOR_THEMES: { id: ColorTheme; name: string; swatch: string }[] = [
  { id: 'zinc', name: '默认', swatch: '#18181b' },
  { id: 'sakura', name: '樱粉', swatch: '#db2777' },
  { id: 'sky', name: '天青', swatch: '#0369a1' },
  { id: 'violet', name: '堇紫', swatch: '#7c3aed' },
  { id: 'mint', name: '薄荷', swatch: '#047857' },
  { id: 'amber', name: '琥珀', swatch: '#b45309' },
  { id: 'indigo', name: '靛蓝', swatch: '#4f46e5' },
  { id: 'crimson', name: '绯红', swatch: '#dc2626' },
]

interface UIState {
  theme: ThemeMode
  motion: MotionPreference
  setMotion: (motion: MotionPreference) => void
  colorTheme: ColorTheme
  commandOpen: boolean
  authOpen: boolean
  mobileNavOpen: boolean
  searchHistory: string[]
  /** 持久化是否已经水合完成（SSR 首屏为 false） */
  hydrated: boolean
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  setColorTheme: (color: ColorTheme) => void
  setCommandOpen: (open: boolean) => void
  setAuthOpen: (open: boolean) => void
  setMobileNavOpen: (open: boolean) => void
  addSearch: (q: string) => void
  clearSearch: () => void
  setHydrated: (hydrated: boolean) => void
}

export function resolveDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(theme: ThemeMode, color: ColorTheme = 'zinc') {
  const root = document.documentElement
  root.classList.toggle('dark', resolveDark(theme))
  root.dataset.theme = color
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      motion: 'system',
      setMotion: (motion) => set({ motion }),
      colorTheme: 'sky',
      commandOpen: false,
      authOpen: false,
      mobileNavOpen: false,
      searchHistory: ['青崖白鹿', '深空回信', '段评'],
      hydrated: false,
      setTheme: (theme) => {
        set({ theme })
        applyTheme(theme, get().colorTheme)
      },
      toggleTheme: () => {
        const next: ThemeMode = resolveDark(get().theme) ? 'light' : 'dark'
        set({ theme: next })
        applyTheme(next, get().colorTheme)
      },
      setColorTheme: (colorTheme) => {
        set({ colorTheme })
        applyTheme(get().theme, colorTheme)
      },
      setCommandOpen: (commandOpen) => set({ commandOpen }),
      setAuthOpen: (authOpen) => set({ authOpen }),
      setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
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
      storage: persistStorage,
      skipHydration: true,
      partialize: (s) => ({ theme: s.theme, colorTheme: s.colorTheme, motion: s.motion, searchHistory: s.searchHistory }),
    },
  ),
)
