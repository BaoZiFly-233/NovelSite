export type WorkFormat = 'novel' | 'illustrated' | 'comic'

export interface BookmarkPosition {
  kind: 'text' | 'comic' | 'start'
  /** Zero-based paragraph or comic page. Text offsets use UTF-16 like note selections. */
  index: number
  offset: number
  version: string
}

export interface Bookmark {
  id: string
  bookId: string
  bookTitle: string
  chapterId: string
  chapterIndex: number
  chapterTitle: string
  excerpt: string
  createdAt: string
  position: BookmarkPosition | null
  outdated: boolean
}

export interface Illustration {
  anchor: number
  position: 'before' | 'after'
  url: string
  width: number
  height: number
  caption: string
  sizePercent: number
  align: 'left' | 'center' | 'right'
}

export interface ChapterContent extends ChapterSummary {
  version?: string
  bookId: string
  paragraphs: string[]
  illustrations?: Illustration[]
  hot?: Record<number, string[]>
  bookTitle?: string
  authorId?: string
}

export interface ChapterSummary {
  id: string
  index: number
  title: string
  volume?: string
  pageCount?: number
  wordCount: number
  publishedAt: string
  isDemo?: boolean
}

export interface ChapterResponse {
  chapter: ChapterContent
  book: { id: string; title: string; author: string; authorId: string; category: string; hue: number; coverUrl: string | null; format: WorkFormat; pageCount: number }
  navigation: { prev: ChapterSummary | null; next: ChapterSummary | null; total: number }
  rating: { good: number; normal: number; bad: number; mine: 'good' | 'normal' | 'bad' | null }
  stats: { paragraphComments: Array<{ index: number; count: number }>; chapterComments: number; danmaku: number }
  progress: { chapterIndex: number; percent: number } | null
  bookmarked: boolean
}
