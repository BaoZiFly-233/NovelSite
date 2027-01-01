import { useLoaderData, type LoaderFunctionArgs } from 'react-router'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

import { ContentProvider } from '@/lib/content-context'
import RankingPage from '@/pages/RankingPage'

import { publicHeaders } from '../lib/cache'
import { loadRanking } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'

export async function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, async () => ({ snapshot: await loadRanking(request) }))
}

export default function RankingRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <RankingPage />
    </ContentProvider>
  )
}

export function meta() {
  return seoMeta({
    title: `排行榜 · ${SITE_NAME}`,
    description: '浏览人气榜、飙升榜、新书榜、完本榜、推荐票榜、点赞榜和阅读榜，按分类发现作品。',
    path: '/ranking',
  })
}

export const headers = publicHeaders
