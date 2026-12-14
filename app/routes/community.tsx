import { useLoaderData, type LoaderFunctionArgs } from 'react-router'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

import { ContentProvider } from '@/lib/content-context'
import CommunityPage from '@/pages/CommunityPage'

import { publicHeaders } from '../lib/cache'
import { loadCommunity } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'

export async function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, async () => ({ snapshot: await loadCommunity(request) }))
}

export default function CommunityRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <CommunityPage />
    </ContentProvider>
  )
}

export function meta() {
  return seoMeta({
    title: `主题书单 · ${SITE_NAME}`,
    description: '书友整理的原创小说主题书单。',
    path: '/community',
  })
}

export const headers = publicHeaders
