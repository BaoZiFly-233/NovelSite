import { useLoaderData, useSearchParams, type LoaderFunctionArgs } from 'react-router'
import { ContentProvider } from '@/lib/content-context'
import SearchPage from '@/pages/SearchPage'
import { withApiRequest } from '../lib/api.server'
import { loadSearch } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export async function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, () => loadSearch(request))
}

export default function SearchRoute() {
  const snapshot = useLoaderData<typeof loader>()
  const [params] = useSearchParams()
  return <ContentProvider value={snapshot}><SearchPage key={params.get('q') ?? ''} /></ContentProvider>
}

export function meta() {
  return seoMeta({
    title: `搜索 · ${SITE_NAME}`,
    description: '搜索作品、作者、用户与书单。',
    path: '/search',
    robots: 'noindex,follow',
  })
}
