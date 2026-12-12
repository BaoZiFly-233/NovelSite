import type { Book, BookList, Comment, Promo, Review, User } from '@/types'
import type { ChapterMeta } from '@/services/book.service'
import type { ContentSnapshot } from '@/lib/content-context'
import type { ChapterResponse } from '../../shared/contracts/reader'

import { apiGet, apiGetPaged } from './api.server'

interface ApiBook extends Book {
  authorInfo?: User
}
interface ApiComment extends Comment {
  author?: User
  replies?: ApiComment[]
}
interface ApiReview extends Review {
  book?: Book
  author?: User
}
interface ApiBookList extends BookList {
  books?: Book[]
  creator?: User
}

function uniqueBooks(books: Book[]): Book[] {
  return [...new Map(books.map((book) => [book.id, book])).values()]
}

function contentUsers(books: ApiBook[], comments: ApiComment[] = [], reviews: ApiReview[] = [], lists: ApiBookList[] = []): Record<string, User> {
  const users = [...books.map((book) => book.authorInfo), ...comments.map((comment) => comment.author), ...reviews.map((review) => review.author), ...lists.map((list) => list.creator)]
  return Object.fromEntries(users.filter((user): user is User => !!user).map((user) => [user.id, user]))
}

export async function loadHome(): Promise<ContentSnapshot> {
  const home = await apiGet<{
    hero: Promo[]
    promos: Promo[]
    featured: ApiBook[]
    fresh: ApiBook[]
    updated: ApiBook[]
    done: ApiBook[]
    rankings: Record<string, ApiBook[]>
    announcements: NonNullable<ContentSnapshot['announcements']>
    hotComments: Array<ApiComment & { author: User }>
  }>('/api/v1/home')
  const books = uniqueBooks([...home.featured, ...home.fresh, ...home.updated, ...home.done, ...Object.values(home.rankings).flat()])
  const comments = home.hotComments.map((comment) => ({ ...comment, targetType: 'paragraph' as const, targetId: `${comment.chapterId}:${comment.paraIndex}`, authorId: comment.author.id }))
  return { books, comments, users: contentUsers(books, home.hotComments), homeSections: { featured: home.featured, fresh: home.fresh, updated: home.updated, done: home.done, rankings: home.rankings }, hero: home.hero, promos: home.promos, announcements: home.announcements }
}

export async function loadBrowse(request: Request): Promise<ContentSnapshot> {
  const source = new URL(request.url).searchParams
  const params = new URLSearchParams({ pageSize: '24', sort: source.get('sort') ?? 'hot' })
  for (const key of ['category', 'status', 'words', 'page', 'q']) if (source.has(key)) params.set(key, source.get(key)!)
  for (const tag of source.getAll('tag')) params.append('tag', tag)
  const books = await apiGetPaged<ApiBook>(`/api/v1/books?${params}`)
  return { books: books.data, browsePage: books.meta, users: contentUsers(books.data) }
}

export async function loadRanking(request: Request): Promise<ContentSnapshot> {
  const source = new URL(request.url).searchParams
  const params = new URLSearchParams({ type: source.get('type') ?? 'hot', limit: '20' })
  if (source.has('category')) params.set('category', source.get('category')!)
  const books = await apiGet<ApiBook[]>(`/api/v1/rankings?${params}`)
  return { books, users: contentUsers(books) }
}

export async function loadCommunity(): Promise<ContentSnapshot> {
  const lists = await apiGetPaged<ApiBookList>('/api/v1/booklists?pageSize=20&sort=hot')
  const books = uniqueBooks(lists.data.flatMap((list) => list.books ?? []))
  return { booklists: lists.data, books, users: contentUsers(books, [], [], lists.data) }
}

export async function loadBook(id: string): Promise<ContentSnapshot & { book: Book }> {
  const encoded = encodeURIComponent(id)
  const detail = await apiGet<{ book: ApiBook; related: ApiBook[]; recentChapters: ChapterMeta[] }>(`/api/v1/books/${encoded}`)
  const unavailableSections: string[] = []
  const optional = async <T>(section: string, request: Promise<T>, fallback: T): Promise<T> => {
    try { return await request } catch (error) {
      if (!(error instanceof Response)) throw error
      unavailableSections.push(section)
      return fallback
    }
  }
  const [chapters, reviews, hotPara] = await Promise.all([
    apiGetPaged<ChapterMeta>(`/api/v1/books/${encoded}/chapters?pageSize=100`),
    optional('reviews', apiGetPaged<ApiReview>(`/api/v1/books/${encoded}/reviews?pageSize=20&sort=hot`), null),
    optional('hotPara', apiGet<ApiComment[]>(`/api/v1/books/${encoded}/hot-comments?limit=10`), []),
  ])
  const books = [detail.book, ...detail.related]
  return {
    unavailableSections, books, bookById: { [id]: detail.book },
    chaptersByBook: { [id]: chapters.data }, recentChaptersByBook: { [id]: [...detail.recentChapters].reverse() },
    chapterPages: { [id]: chapters.meta },
    users: contentUsers(books, hotPara, reviews?.data), reviews: reviews?.data ?? [], hotPara, book: detail.book,
  }
}

export async function loadRead(bookId: string, chapterId: string): Promise<ContentSnapshot> {
  const payload = await apiGet<ChapterResponse>(`/api/v1/chapters/${encodeURIComponent(chapterId)}?track=false`)
  if (payload.book.id !== bookId || payload.chapter.bookId !== bookId) {
    throw new Response('章节不属于该作品。', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  }
  const { chapter, book, navigation, rating } = payload
  return {
    bookById: { [book.id]: { ...book, chapters: navigation.total } as Book }, chapterById: { [chapter.id]: chapter }, navigation, rating,
    paraStats: Object.fromEntries(payload.stats.paragraphComments.map(({ index, count }) => [index, { count, top: null }])),
  }
}

export async function loadProfile(id: string): Promise<ContentSnapshot & { user: User }> {
  const encoded = encodeURIComponent(id)
  const user = await apiGet<User>(`/api/v1/users/${encoded}`)
  const [reviews, booklists, comments, works] = await Promise.all([
    apiGetPaged<ApiReview>(`/api/v1/users/${encoded}/reviews?pageSize=20&sort=new`),
    apiGetPaged<ApiBookList>(`/api/v1/users/${encoded}/booklists?pageSize=20&sort=new`),
    apiGetPaged<ApiComment>(`/api/v1/users/${encoded}/comments?pageSize=20`),
    apiGetPaged<ApiBook>(`/api/v1/books?authorId=${encoded}&pageSize=24&sort=new`),
  ])
  const flattened = comments.data.flatMap((comment) => [comment, ...(comment.replies ?? [])])
  const books = uniqueBooks([...works.data, ...reviews.data.flatMap((review) => review.book ? [review.book] : []), ...booklists.data.flatMap((list) => list.books ?? [])])
  return { user, users: { ...contentUsers(books, flattened, reviews.data, booklists.data), [id]: user }, reviews: reviews.data, booklists: booklists.data, comments: flattened, books }
}
