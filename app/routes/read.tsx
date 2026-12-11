import type { LoaderFunctionArgs, MetaFunction } from 'react-router'
import { useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import ReaderPage from '@/pages/ReaderPage'

import { publicHeaders } from '../lib/cache'
import { loadRead } from '../lib/data.server'
import { excerpt, seoMeta, SITE_NAME } from '../lib/seo'

export async function loader({ params }: LoaderFunctionArgs) {
  const bookId = params.bookId ?? ''
  const chapterId = params.chapterId ?? ''
  const snapshot = await loadRead(bookId, chapterId)
  return {
    chapterId,
    chapter: snapshot.chapterById?.[chapterId] ?? null,
    book: snapshot.bookById?.[bookId] ?? null,
    snapshot,
  }
}

export default function ReadRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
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
