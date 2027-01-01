export const readingStates = { planned: '准备阅读', reading: '正在阅读', finished: '已读完' }
export type ReadingState = keyof typeof readingStates
export const groupNameLimit = 24
export const noteThoughtLimit = 2000
export const noteSearchLimit = 100
export const historySearchLimit = 100
export const bookmarkSearchLimit = 100
export interface ShelfItem {
  bookId: string
  addedAt: string
  pinned?: boolean
  groupName?: string
  readingState?: ReadingState
  notify?: boolean
  unread?: number
  revised?: number
  revisedChapterId?: string | null
}
export type ShelfPreferences = Required<Pick<ShelfItem, 'groupName' | 'readingState' | 'notify'>>
export interface HistoryItem {
  bookId: string
  chapterId?: string | null
  chapterIndex: number
  chapterTitle: string
  at: string
}
export interface ReadingSuggestion {
  id: string
  title: string
  author: string
  coverUrl?: string | null
  coverThumbUrl?: string | null
  category: string
}
export interface PersonalDiscovery {
  resume: (ReadingSuggestion & { chapterId: string; chapterTitle: string; at: string }) | null
  picks: ReadingSuggestion[]
}
