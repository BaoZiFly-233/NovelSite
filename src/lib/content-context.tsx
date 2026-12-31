import { createContext, useContext, type ReactNode } from 'react'

import type { Book, BookList, Chapter, Comment, Post, Promo, Review, Topic, User } from '@/types'
import type { ChapterMeta } from '@/services/book.service'
import type { ParaStat } from '@/services/social.service'
import type { SiteDisplay } from '../../shared/contracts/site'

/**
 * 服务端 loader 注入的内容快照。
 */
export interface ContentSnapshot {
  selections?: import('../../shared/contracts/curation').ListPick[]
  categories?: import('../../shared/contracts/guide').CategoryCount[]
  listPage?: { page: number; totalPages: number; hasMore: boolean }
  collectedIn?: Array<{ id: string; title: string; saves: number; note: string }>
  browsePage?: { page: number; pageSize: number; total: number; totalPages: number; hasMore: boolean }
  searchHasMoreBooks?: boolean
  chapterPages?: Record<string, { page: number; pageSize: number; total: number; totalPages: number; hasMore: boolean }>
  recentChaptersByBook?: Record<string, ChapterMeta[]>
  homeSections?: { featured: Book[]; fresh: Book[]; updated: Book[]; done: Book[]; rankings: Record<string, Book[]> }
  homeLayout?: {
    featured: string[]
    fresh: string[]
    updated: string[]
    done: Array<{ id: string; rank: number }>
    rankings: Record<string, Array<{ id: string; rank: number }>>
  }
  unavailableSections?: string[]
  navigation?: { prev: ChapterMeta | null; next: ChapterMeta | null; total: number }
  rating?: import('@/services/reader.service').ChapterRating
  books?: Book[]
  bookById?: Record<string, Book>
  chaptersByBook?: Record<string, ChapterMeta[]>
  chapterById?: Record<string, Chapter>
  users?: Record<string, User>
  posts?: Post[]
  comments?: Comment[]
  reviews?: Review[]
  booklists?: BookList[]
  hotPara?: Comment[]
  paraStats?: Record<number, ParaStat>
  chapterCommentCount?: number
  promos?: Promo[]
  hero?: Promo[]
  display?: SiteDisplay
  topics?: Topic[]
  announcements?: Array<{ id: string; tag: string; text: string; href: string }>
  credits?: Array<{ name: string; role: string; note: string }>
  promoSlots?: Array<{ id: string; name: string; position: string; duration: string; quota: string }>
}

const ContentContext = createContext<ContentSnapshot | null>(null)

export function ContentProvider({ value, children }: { value: ContentSnapshot; children: ReactNode }) {
  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>
}

export function useContentSnapshot(): ContentSnapshot | null {
  return useContext(ContentContext)
}
