import type { LoaderFunctionArgs, MetaFunction } from 'react-router'

import { apiGet } from '../lib/api.server'
import { publicHeaders } from '../lib/cache'
import { excerpt, seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/ReaderPage'

interface ChapterPayload {
  chapter: {
    id: string
    title: string
    index: number
    paragraphs: string[]
    wordCount: number
    bookTitle: string
    publishedAt: string
  }
  book: { id: string; title: string; author: string; coverUrl: string | null }
  navigation: {
    prev: { id: string; title: string } | null
    next: { id: string; title: string } | null
    total: number
  }
}

export async function loader({ params }: LoaderFunctionArgs) {
  const chapterId = params.chapterId ?? ''
  const data = await apiGet<ChapterPayload>(`/api/v1/chapters/${encodeURIComponent(chapterId)}`)
  return { chapterId, data }
}

export const meta: MetaFunction<typeof loader> = ({ data, params }) => {
  const payload = data?.data
  const path = `/read/${params.bookId ?? payload?.book.id ?? ''}/${params.chapterId ?? data?.chapterId ?? ''}`
  if (!payload) {
    return seoMeta({
      title: `章节不存在 · ${SITE_NAME}`,
      description: '这一章可能已经被移走，或者还没有发布。',
      path,
      robots: 'noindex,follow',
    })
  }
  const { chapter, book } = payload
  const body = chapter.paragraphs.join('')
  return [
    ...seoMeta({
      title: `${chapter.title} - ${book.title} · ${SITE_NAME}`,
      description: excerpt(body || `${book.title} 第 ${chapter.index + 1} 章`, 180),
      path,
      type: 'article',
      image: book.coverUrl ?? `/og/book/${book.id}.svg`,
    }),
    { name: 'keywords', content: [book.title, book.author, chapter.title, '在线阅读'].join('、') },
    { property: 'article:section', content: book.title },
    { property: 'article:published_time', content: chapter.publishedAt },
  ]
}

export function headers() {
  return publicHeaders()
}
