import type { ClientLoaderFunctionArgs, LoaderFunctionArgs, MetaFunction } from 'react-router'
import { useLoaderData } from 'react-router'
import { useEffect, useState } from 'react'
import { publicRequest } from '@/lib/api'
import type { Comment, User } from '@/types'

import { ContentProvider } from '@/lib/content-context'
import ReaderPage from '@/pages/ReaderPage'
import { cachedChapter, chapterSnapshot } from '@/lib/chapter-cache'

import { publicHeaders } from '../lib/cache'
import { loadRead } from '../lib/data.server'
import { excerpt, seoMeta, SITE_NAME } from '../lib/seo'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export async function loader({ params, request }: LoaderFunctionArgs) {
  const bookId = params.bookId ?? ''
  const chapterId = params.chapterId ?? ''
  const snapshot = await withApiRequest(request, () => loadRead(bookId, chapterId))
  return {
    chapterId,
    chapter: snapshot.chapterById?.[chapterId] ?? null,
    book: snapshot.bookById?.[bookId] ?? null,
    snapshot,
  }
}

export async function clientLoader({ params, serverLoader }: ClientLoaderFunctionArgs) {
  const payload = cachedChapter(params.chapterId ?? '')
  if (payload && payload.book.id === params.bookId) {
    return { chapterId: payload.chapter.id, chapter: payload.chapter, book: chapterSnapshot(payload).bookById![payload.book.id]!, snapshot: chapterSnapshot(payload) }
  }
  return serverLoader<typeof loader>()
}

export default function ReadRoute() {
  const { snapshot, chapterId, chapter } = useLoaderData<typeof loader>()
  const [discussion, setDiscussion] = useState<{ id: string; comments: Comment[]; users: Record<string, User> }>()
  useEffect(() => {
    if (!chapter) return
    const controller = new AbortController()
    publicRequest<(Comment & { author?: User })[]>(`chapters/${encodeURIComponent(chapterId)}/comments?limit=200`, 'GET', controller.signal)
      .then((comments) => {
        const users = Object.fromEntries(comments.flatMap((item) => item.author ? [[item.author.id, item.author]] : []))
        if (!controller.signal.aborted) setDiscussion({ id: chapterId, comments, users })
      }).catch(() => {})
    return () => controller.abort()
  }, [chapterId, chapter])
  return (
    <ContentProvider value={discussion?.id === chapterId ? { ...snapshot, comments: discussion.comments, users: discussion.users } : snapshot}>
      <ReaderPage />
    </ContentProvider>
  )
}

export const meta: MetaFunction<typeof loader> = ({ data, params }) => {
  const chapter = data?.chapter
  const book = data?.book
  const path = `/read/${params.bookId ?? book?.id ?? ''}/${params.chapterId ?? data?.chapterId ?? ''}`
  if (!chapter || !book) {
    return seoMeta({
      title: `章节不存在 · ${SITE_NAME}`,
      description: '这一章可能已经被移走，或者还没有发布。',
      path,
      robots: 'noindex,follow',
    })
  }
  return [
    ...seoMeta({
      title: `${chapter.title} - ${book.title} · ${SITE_NAME}`,
      description: excerpt(chapter.paragraphs.join('') || `${book.title} 第 ${chapter.index + 1} 章`, 180),
      path,
      type: 'article',
      image: `/og/book/${book.id}.png`,
    }),
    { name: 'keywords', content: [book.title, book.author, chapter.title, '在线阅读'].join('、') },
    { property: 'article:section', content: book.title },
    { property: 'article:published_time', content: chapter.publishedAt },
  ]
}

export const headers = publicHeaders
