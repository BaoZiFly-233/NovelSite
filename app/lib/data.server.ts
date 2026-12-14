import type { Book, BookList, Comment, Promo, Review, User } from '@/types'
import type { ChapterMeta } from '@/services/book.service'
import type { ContentSnapshot } from '@/lib/content-context'
import type { ChapterResponse } from '../../shared/contracts/reader'
import { defaultDisplay, type SiteDisplay } from '../../shared/contracts/site'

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
    display?: SiteDisplay
    hero: Promo[]
    heroBooks?: ApiBook[]
    categories: ContentSnapshot['categories']
    promos: Promo[]
    featured: ApiBook[]
    fresh: ApiBook[]
    updated: ApiBook[]
    done: ApiBook[]
    rankings: Record<string, ApiBook[]>
    announcements: NonNullable<ContentSnapshot['announcements']>
  }>('/api/v1/home')
  const books = uniqueBooks([...home.featured, ...home.fresh, ...home.updated, ...home.done, ...Object.values(home.rankings).flat(), ...(home.heroBooks ?? [])])
  const display = home.display ?? defaultDisplay
  const intro: Promo = { id: 'library-intro', kind: 'notice', badge: '海风团 · 中文小说', title: display.title, subtitle: display.subtitle, cta: '按喜好找书', href: '/browse?filters=1', icon: 'BookOpen' }
  const customIntro = display.title !== defaultDisplay.title || display.subtitle !== defaultDisplay.subtitle || display.theme !== 'coast'
  const hero: Promo[] = home.hero.length ? (customIntro ? [intro, ...home.hero] : home.hero) : [
    intro,
    ...books.filter(book => book.chapters > 0).slice(0, 3).map((book): Promo => ({
      id: `library-${book.id}`, kind: 'book', bookId: book.id, href: `/book/${book.id}`, icon: 'BookOpen',
      title: book.title, badge: book.format === 'comic' ? '漫画推荐' : book.status === 'done' ? '完本佳作' : '人气连载',
      subtitle: (book.tagline || book.synopsis).slice(0, 90), cta: '查看作品',
    })),
  ]
  const heroIds = new Set(hero.map(slide => slide.bookId).filter(Boolean))
  return {
    books: books.filter(book => heroIds.has(book.id)),
    homeSections: {
      featured: home.featured.slice(0, 12), fresh: home.fresh.slice(0, 12), done: home.done.slice(0, 12),
      updated: home.updated.slice(0, 7), rankings: { hot: home.rankings.hot.slice(0, 7) },
    },
    categories: home.categories, hero, display, promos: home.promos, announcements: home.announcements,
  }
}

async function publicCategories() {
  const categories = await apiGet<NonNullable<ContentSnapshot['categories']>>('/api/v1/categories').catch(() => [])
  return categories.filter(item => item.count > 0)
}

export async function loadBrowse(request: Request): Promise<ContentSnapshot> {
  const source = new URL(request.url).searchParams
  const params = new URLSearchParams({ pageSize: '24', sort: source.get('sort') ?? 'relevance' })
  for (const key of ['category', 'format', 'status', 'words', 'page', 'q', 'route', 'trait', 'heroines', 'tagMode']) if (source.has(key)) params.set(key, source.get(key)!)
  for (const key of ['tag', 'excludeTag']) {
    const tags = [...new Set(source.getAll(key).map(value => value.trim()).filter(Boolean))]
    if (key === 'tag' && tags.length > 8) throw new Response('最多组合 8 个标签', { status: 400 })
    if (tags.length > 32) throw new Response('每组最多筛选 32 个标签', { status: 400 })
    for (const tag of tags) params.append(key, tag)
  }
  params.set('include', 'categories')
  const books = await apiGetPaged<ApiBook>(`/api/v1/books?${params}`)
  const { categories, ...browsePage } = books.meta
  return { books: books.data, browsePage, users: contentUsers(books.data), categories }
}

export async function loadSearch(request: Request): Promise<ContentSnapshot> {
  const query = new URL(request.url).searchParams.get('q')?.trim()
  if (!query) return {}
  const encoded = encodeURIComponent(query)
  const [results, booklists] = await Promise.all([
    apiGet<{ books: Book[]; users: User[] }>(`/api/v1/search?q=${encoded}&limit=24`),
    apiGet<BookList[]>(`/api/v1/booklists?q=${encoded}&pageSize=20`),
  ])
  return { books: results.books, users: Object.fromEntries(results.users.map(user => [user.id, user])), booklists }
}

export async function loadRanking(request: Request): Promise<ContentSnapshot> {
  const source = new URL(request.url).searchParams
  const params = new URLSearchParams({ type: source.get('type') ?? 'hot', limit: '20' })
  if (source.has('category')) params.set('category', source.get('category')!)
  const [books, categories] = await Promise.all([apiGet<ApiBook[]>(`/api/v1/rankings?${params}`), publicCategories()])
  return { books, categories, users: contentUsers(books) }
}

export async function loadCommunity(request: Request): Promise<ContentSnapshot> {
  const source = new URL(request.url).searchParams
  const id = source.get('list')
  if (id) {
    const list = await apiGet<ApiBookList>(`/api/v1/booklists/${encodeURIComponent(id)}`)
    const books = list.books ?? []
    return { booklists: [list], books, users: contentUsers(books, [], [], [list]) }
  }
  const params = new URLSearchParams({ pageSize: '20', sort: source.get('sort') ?? 'hot', page: source.get('page') ?? '1' })
  const lists = await apiGetPaged<ApiBookList>(`/api/v1/booklists?${params}`)
  const books = uniqueBooks(lists.data.flatMap((list) => list.books ?? []))
  return { booklists: lists.data, listPage: lists.meta, books, users: contentUsers(books, [], [], lists.data) }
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
  const [chapters, reviews, hotPara, lists] = await Promise.all([
    apiGetPaged<ChapterMeta>(`/api/v1/books/${encoded}/chapters?pageSize=100`),
    optional('reviews', apiGetPaged<ApiReview>(`/api/v1/books/${encoded}/reviews?pageSize=20&sort=hot`), null),
    optional('hotPara', apiGet<ApiComment[]>(`/api/v1/books/${encoded}/hot-comments?limit=10`), []),
    optional('booklists', apiGet<BookList[]>(`/api/v1/books/${encoded}/booklists?pageSize=3`), []),
  ])
  const books = [detail.book, ...detail.related]
  return {
    unavailableSections, books, bookById: { [id]: detail.book },
    collectedIn: lists.map(list => ({ id: list.id, title: list.title, saves: list.saves, note: list.recommendations?.[id] || list.description })),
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
    chapterCommentCount: payload.stats.chapterComments,
    paraStats: Object.fromEntries(payload.stats.paragraphComments.map(({ index, count }) => [index, { count, top: null }])),
  }
}

export async function loadProfile(id: string): Promise<ContentSnapshot & { user: User }> {
  const encoded = encodeURIComponent(id)
  const user = await apiGet<User>(`/api/v1/users/${encoded}`)
  const [reviews, booklists, works] = await Promise.all([
    apiGetPaged<ApiReview>(`/api/v1/users/${encoded}/reviews?pageSize=20&sort=new`),
    apiGetPaged<ApiBookList>(`/api/v1/users/${encoded}/booklists?pageSize=20&sort=new`),
    apiGetPaged<ApiBook>(`/api/v1/books?authorId=${encoded}&pageSize=24&sort=new`),
  ])
  const books = uniqueBooks([...works.data, ...reviews.data.flatMap((review) => review.book ? [review.book] : []), ...booklists.data.flatMap((list) => list.books ?? [])])
  return { user, users: { ...contentUsers(books, [], reviews.data, booklists.data), [id]: user }, reviews: reviews.data, booklists: booklists.data, books }
}
