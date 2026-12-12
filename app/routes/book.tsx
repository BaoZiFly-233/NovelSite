import type { LoaderFunctionArgs, MetaFunction } from 'react-router'
import { data, useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import BookDetailPage from '@/pages/BookDetailPage'
import type { Book } from '@/types'

import { publicHeaders } from '../lib/cache'
import { loadBook } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export async function loader({ params, request }: LoaderFunctionArgs) {
  const id = params.id ?? ''
  const snapshot = await withApiRequest(request, () => loadBook(id))
  return data({ id, book: snapshot.book, snapshot }, snapshot.unavailableSections?.length ? { headers: { 'Cache-Control': 'no-store' } } : undefined)
}

export default function BookRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <BookDetailPage key={snapshot.book.id} />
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
      image: `/og/book/${book.id}.png`,
    }),
    { name: 'keywords', content: [book.title, book.author, book.category, ...book.tags].join('、') },
    { property: 'book:author', content: book.author },
    { property: 'book:tag', content: book.tags.join(',') },
  ]
}

export const headers = publicHeaders
