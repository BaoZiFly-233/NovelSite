import { createContext, useContext, type ReactNode } from 'react'

import type { Book, BookList, Chapter, Comment, Post, Promo, Review, Topic, User } from '@/types'
import type { ChapterMeta } from '@/services/book.service'
import type { ParaStat } from '@/services/social.service'

/**
 * 服务端 loader 注入的内容快照。
 * 页面 hooks 优先读这里，读不到再回退 localStorage / 演示数据。
 */
export interface ContentSnapshot {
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
  promos?: Promo[]
  hero?: Promo[]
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
