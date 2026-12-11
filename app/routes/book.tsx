import type { LoaderFunctionArgs, MetaFunction } from 'react-router'
import { useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import BookDetailPage from '@/pages/BookDetailPage'
import type { Book } from '@/types'

import { publicHeaders } from '../lib/cache'
import { loadBook } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'

export async function loader({ params }: LoaderFunctionArgs) {
  const id = params.id ?? ''
  const snapshot = await loadBook(id)
  return { id, book: snapshot.book, snapshot }
}

export default function BookRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <BookDetailPage />
    </ContentProvider>
  )
}

export const meta: MetaFunction<typeof loader> = ({ data, params }) => {
  const book = data?.book as Book | null | undefined
  const path = `/book/${params.id ?? data?.id ?? ''}`
  if (!book) {
    return seoMeta({
      title: `作品不存在 · ${SITE_NAME}`,
      description: '这本书可能已经被移走，或者从来没有存在过。',
      path,
      robots: 'noindex,follow',
    })
  }
  return [
    ...seoMeta({
      title: `${book.title} - ${book.author} · ${SITE_NAME}`,
      description: book.synopsis,
      path,
      type: 'book',
      image: book.coverUrl ?? `/og/book/${book.id}.svg`,
    }),
    { name: 'keywords', content: [book.title, book.author, book.category, ...book.tags].join('、') },
    { property: 'book:author', content: book.author },
    { property: 'book:tag', content: book.tags.join(',') },
  ]
}

export function headers() {
  return publicHeaders()
}
