import type { LoaderFunctionArgs, MetaFunction } from 'react-router'

import { apiGet } from '../lib/api.server'
import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/BookDetailPage'

interface BookPayload {
  book: {
    id: string
    title: string
    author: string
    category: string
    synopsis: string
    coverUrl: string | null
    tags: string[]
    wordCount: number
    chapters: number
    rating: number
    status: string
  }
}

export async function loader({ params }: LoaderFunctionArgs) {
  const id = params.id ?? ''
  const data = await apiGet<BookPayload>(`/api/v1/books/${encodeURIComponent(id)}`)
  return { id, book: data?.book ?? null }
}

export const meta: MetaFunction<typeof loader> = ({ data, params }) => {
  const book = data?.book
  const path = `/book/${params.id ?? data?.id ?? ''}`
  if (!book) {
    return seoMeta({
      title: `作品不存在 · ${SITE_NAME}`,
      description: '这本书可能已经被移走，或者从来没有存在过。',
      path,
      robots: 'noindex,follow',
    })
  }
  const keywords = [book.title, book.author, book.category, ...book.tags].join('、')
  return [
    ...seoMeta({
      title: `${book.title} - ${book.author} · ${SITE_NAME}`,
      description: book.synopsis,
      path,
      type: 'book',
      image: book.coverUrl ?? `/og/book/${book.id}.svg`,
    }),
    { name: 'keywords', content: keywords },
    { property: 'book:author', content: book.author },
    { property: 'book:tag', content: book.tags.join(',') },
  ]
}

export function headers() {
  return publicHeaders()
}
