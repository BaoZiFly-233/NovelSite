import { useLoaderData, type LoaderFunctionArgs } from 'react-router'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

import { ContentProvider } from '@/lib/content-context'
import BrowsePage from '@/pages/BrowsePage'

import { publicHeaders } from '../lib/cache'
import { loadBrowse } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'

export async function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, async () => ({ snapshot: await loadBrowse(request) }))
}

export default function BrowseRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <BrowsePage />
    </ContentProvider>
  )
}

export function meta() {
  return seoMeta({
    title: `作品展览 · ${SITE_NAME}`,
    description: '浏览全部原创作品：分类、状态、字数、标签筛选，找到下一本想读的书。',
    path: '/browse',
  })
}

export const headers = publicHeaders
