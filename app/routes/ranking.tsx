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
    description: '人气、上升、新书与完本榜单，看看据点在读什么。',
    path: '/ranking',
  })
}

export const headers = publicHeaders
