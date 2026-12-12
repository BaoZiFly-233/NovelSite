export interface ChapterContent {
  id: string
  bookId: string
  index: number
  title: string
  paragraphs: string[]
  wordCount: number
  publishedAt: string
  isDemo?: boolean
  hot?: Record<number, string[]>
  bookTitle?: string
  authorId?: string
}

export interface ChapterSummary {
  id: string
  index: number
  title: string
  wordCount: number
  publishedAt: string
  isDemo?: boolean
}

export interface ChapterResponse {
  chapter: ChapterContent
  book: { id: string; title: string; author: string; authorId: string; category: string; hue: number; coverUrl: string | null }
  navigation: { prev: ChapterSummary | null; next: ChapterSummary | null; total: number }
  rating: { good: number; normal: number; bad: number; mine: 'good' | 'normal' | 'bad' | null }
  stats: { paragraphComments: Array<{ index: number; count: number }>; chapterComments: number; danmaku: number }
  progress: { chapterIndex: number; percent: number } | null
  bookmarked: boolean
}
