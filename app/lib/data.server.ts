import type { Book, BookList, Chapter, Comment, Post, Promo, Review, Topic, User } from '@/types'
import type { ChapterMeta } from '@/services/book.service'
import { paraStats } from '@/services/social.service'

import { apiGet, apiGetPaged } from './api.server'
import type { ContentSnapshot } from '@/lib/content-context'

interface ApiBook extends Book {
  authorInfo?: unknown
}
interface ApiComment extends Comment {
  replies?: Comment[]
}
interface ApiPost extends Post {
  author?: unknown
}
interface ApiReview extends Review {
  book?: unknown
  author?: unknown
}
interface ApiBookList extends BookList {
  books?: unknown
  creator?: unknown
}

function userMap(users: User[]): Record<string, User> {
  return Object.fromEntries(users.map((u) => [u.id, u]))
}

function flattenComments(items: ApiComment[]): Comment[] {
  const out: Comment[] = []
  for (const c of items) {
    const { replies, ...rest } = c
    out.push(rest)
    for (const reply of replies ?? []) {
      out.push(reply)
    }
  }
  return out
}

async function allBooks(): Promise<Book[]> {
  const first = await apiGetPaged<ApiBook>('/api/v1/books?pageSize=100&sort=hot')
  if (!first) return []
  const books = [...first.data]
  for (let page = 2; page <= first.meta.totalPages; page++) {
    const next = await apiGetPaged<ApiBook>(`/api/v1/books?pageSize=100&sort=hot&page=${page}`)
    if (next) books.push(...next.data)
  }
  return books as Book[]
}

async function allChapters(bookId: string): Promise<ChapterMeta[]> {
  const chapters: ChapterMeta[] = []
  for (let page = 1; page <= 30; page++) {
    const result = await apiGetPaged<ChapterMeta>(
      `/api/v1/books/${encodeURIComponent(bookId)}/chapters?pageSize=100&page=${page}`,
    )
    if (!result) break
    chapters.push(...result.data)
    if (!result.meta.hasMore) break
  }
  return chapters
}

async function allUsers(): Promise<User[]> {
  const result = await apiGetPaged<User>('/api/v1/users?pageSize=100&sort=exp')
  return (result?.data ?? []) as User[]
}

function commentSnapshot(comments: Comment[]) {
  const para = comments.filter((c) => c.targetType === 'paragraph' && c.chapterId)
  const byChapter = new Map<string, Comment[]>()
  for (const c of para) {
    const arr = byChapter.get(c.chapterId!) ?? []
    arr.push(c)
    byChapter.set(c.chapterId!, arr)
  }
  return { para, byChapter }
}

export async function loadHome(): Promise<ContentSnapshot> {
  const [books, posts, users, home, topics] = await Promise.all([
    allBooks(),
    apiGetPaged<ApiPost>('/api/v1/posts?pageSize=20&sort=new'),
    allUsers(),
    apiGet<{
      hero: Promo[]
      promos: Promo[]
      announcements: Array<{ id: string; tag: string; text: string; href: string }>
      hotComments: Array<{
        id: string
        content: string
        likes: number
        createdAt: string
        bookId: string
        chapterId: string
        paraIndex: number
        author: { id: string; name: string; hue: number }
      }>
    }>('/api/v1/home'),
    apiGet<Topic[]>('/api/v1/topics'),
  ])
  const comments: Comment[] = (home?.hotComments ?? []).map((c) => ({
    id: c.id,
    targetType: 'paragraph',
    targetId: `${c.chapterId}:${c.paraIndex}`,
    authorId: c.author.id,
    content: c.content,
    createdAt: c.createdAt,
    likes: c.likes,
    bookId: c.bookId,
    chapterId: c.chapterId,
    paraIndex: c.paraIndex,
  }))
  return {
    books,
    posts: (posts?.data ?? []) as Post[],
    comments,
    users: userMap(users),
    hero: home?.hero ?? [],
    promos: home?.promos ?? [],
    announcements: home?.announcements ?? [],
    topics: topics ?? [],
  }
}

export async function loadBrowse(): Promise<ContentSnapshot> {
  const [books, booklists] = await Promise.all([
    allBooks(),
    apiGetPaged<ApiBookList>('/api/v1/booklists?pageSize=20&sort=hot'),
  ])
  return { books, booklists: (booklists?.data ?? []) as BookList[] }
}

export async function loadRanking(): Promise<ContentSnapshot> {
  return { books: await allBooks() }
}

export async function loadCommunity(): Promise<ContentSnapshot> {
  const [posts, booklists, users, topics] = await Promise.all([
    apiGetPaged<ApiPost>('/api/v1/posts?pageSize=50&sort=new'),
    apiGetPaged<ApiBookList>('/api/v1/booklists?pageSize=50&sort=hot'),
    allUsers(),
    apiGet<Topic[]>('/api/v1/topics'),
  ])
  return {
    posts: (posts?.data ?? []) as Post[],
    booklists: (booklists?.data ?? []) as BookList[],
    users: userMap(users),
    topics: topics ?? [],
  }
}

export async function loadBook(id: string): Promise<ContentSnapshot & { book: Book | null }> {
  const [detail, chapters, reviews, hotPara, posts, users, books] = await Promise.all([
    apiGet<{ book: ApiBook; related: ApiBook[] }>(`/api/v1/books/${encodeURIComponent(id)}`),
    allChapters(id),
    apiGetPaged<ApiReview>(`/api/v1/books/${encodeURIComponent(id)}/reviews?pageSize=20&sort=hot`),
    apiGet<ApiComment[]>(`/api/v1/books/${encodeURIComponent(id)}/hot-comments?limit=10`),
    apiGetPaged<ApiPost>(`/api/v1/posts?bookId=${encodeURIComponent(id)}&pageSize=20&sort=new`),
    allUsers(),
    allBooks(),
  ])
  const book = (detail?.book ?? null) as Book | null
  return {
    books: books.length ? books : book ? [book] : [],
    bookById: book ? { [book.id]: book } : {},
    chaptersByBook: { [id]: chapters },
    users: userMap(users),
    reviews: (reviews?.data ?? []) as Review[],
    hotPara: (hotPara ?? []) as Comment[],
    posts: (posts?.data ?? []) as Post[],
    book,
  }
}

export async function loadRead(bookId: string, chapterId: string): Promise<ContentSnapshot> {
  const [payload, chapters, users, allComments] = await Promise.all([
    apiGet<{
      chapter: Chapter
      book: Book
      stats: { paragraphComments: Array<{ index: number; count: number }> }
    }>(`/api/v1/chapters/${encodeURIComponent(chapterId)}`),
    allChapters(bookId),
    allUsers(),
    apiGet<ApiComment[]>(`/api/v1/chapters/${encodeURIComponent(chapterId)}/comments?limit=1000`),
  ])
  const chapter = payload?.chapter ?? null
  const book = payload?.book ?? null
  const comments = flattenComments(allComments ?? [])
  const para = commentSnapshot(comments).para
  return {
    books: book ? [book] : [],
    bookById: book ? { [book.id]: book } : {},
    chapterById: chapter ? { [chapter.id]: chapter } : {},
    chaptersByBook: { [bookId]: chapters },
    users: userMap(users),
    comments,
    paraStats: chapter ? paraStats(para, chapter.id) : {},
    hotPara: para.filter((c) => !c.replyToId).slice(0, 10),
  }
}

export async function loadProfile(id: string): Promise<ContentSnapshot & { user: User | null }> {
  const [user, posts, reviews, booklists, comments, users, books] = await Promise.all([
    apiGet<User>(`/api/v1/users/${encodeURIComponent(id)}`),
    apiGetPaged<ApiPost>(`/api/v1/users/${encodeURIComponent(id)}/posts?pageSize=50&sort=new`),
    apiGetPaged<ApiReview>(`/api/v1/users/${encodeURIComponent(id)}/reviews?pageSize=50&sort=new`),
    apiGetPaged<ApiBookList>(`/api/v1/users/${encodeURIComponent(id)}/booklists?pageSize=50&sort=new`),
    apiGetPaged<ApiComment>(`/api/v1/users/${encodeURIComponent(id)}/comments?pageSize=100`),
    allUsers(),
    allBooks(),
  ])
  return {
    user: (user ?? null) as User | null,
    users: userMap(users),
    posts: (posts?.data ?? []) as Post[],
    reviews: (reviews?.data ?? []) as Review[],
    booklists: (booklists?.data ?? []) as BookList[],
    comments: flattenComments((comments?.data ?? []) as ApiComment[]),
    books,
  }
}
