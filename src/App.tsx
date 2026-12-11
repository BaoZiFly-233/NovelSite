import { lazy } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'

import { AppShell } from '@/components/layout/AppShell'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import HomePage from '@/pages/HomePage'
import { resolveDark, useUIStore } from '@/services/ui.service'

// 首页直出，其余页面按需加载
const BrowsePage = lazy(() => import('@/pages/BrowsePage'))
const BookDetailPage = lazy(() => import('@/pages/BookDetailPage'))
const ReaderPage = lazy(() => import('@/pages/ReaderPage'))
const RankingPage = lazy(() => import('@/pages/RankingPage'))
const CommunityPage = lazy(() => import('@/pages/CommunityPage'))
const ShelfPage = lazy(() => import('@/pages/ShelfPage'))
const NotificationsPage = lazy(() => import('@/pages/NotificationsPage'))
const ProfilePage = lazy(() => import('@/pages/ProfilePage'))
const LevelPage = lazy(() => import('@/pages/LevelPage'))
const CreatorPage = lazy(() => import('@/pages/CreatorPage'))
const PromotePage = lazy(() => import('@/pages/PromotePage'))
const SearchPage = lazy(() => import('@/pages/SearchPage'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'))

export default function App() {
  const theme = useUIStore((s) => s.theme)

  return (
    <TooltipProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/browse" element={<BrowsePage />} />
            <Route path="/book/:id" element={<BookDetailPage />} />
            <Route path="/read/:bookId/:chapterId" element={<ReaderPage />} />
            <Route path="/ranking" element={<RankingPage />} />
            <Route path="/community" element={<CommunityPage />} />
            <Route path="/shelf" element={<ShelfPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/u/:id" element={<ProfilePage />} />
            <Route path="/level" element={<LevelPage />} />
            <Route path="/creator" element={<CreatorPage />} />
            <Route path="/promote" element={<PromotePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
        <Toaster position="top-center" theme={resolveDark(theme) ? 'dark' : 'light'} />
      </BrowserRouter>
    </TooltipProvider>
  )
}
