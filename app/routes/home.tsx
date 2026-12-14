import { redirect, useLoaderData, type LoaderFunctionArgs } from 'react-router'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

import { ContentProvider } from '@/lib/content-context'
import HomePage from '@/pages/HomePage'

import { loadHome } from '../lib/data.server'
import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_DESC, SITE_NAME, SITE_TAGLINE } from '../lib/seo'

const legacyCategories = new Map([
  ['1b57bc6e-f89e-4242-a436-4567c742557b', '玄幻奇幻'],
  ['71e95036-2334-4459-9bf6-40cbaf863801', '东方玄幻'],
  ['910365d2-7820-4050-b8ff-fd925ab1a5fa', '西方奇幻'],
  ['0ee9df2f-32c8-413a-b6af-ba643edde557', '都市现实'],
  ['73fd9da9-02ab-42cd-9767-8fb053157042', '科幻'],
  ['d594675a-9e69-4340-8884-19293e8b2426', '言情'],
])

export async function loader({ request }: LoaderFunctionArgs) {
  const source = new URL(request.url).searchParams
  if (['category', 'tags', 'route', 'trait', 'tagMode', 'heroines', 'serialState', 'sort', 'q'].some(key => source.has(key))) {
    const params = new URLSearchParams()
    for (const key of ['route', 'trait', 'heroines', 'tagMode', 'sort', 'q', 'page']) {
      const value = source.get(key)
      if (value) params.set(key, value)
    }
    const category = source.get('category')
    if (category) params.set('category', legacyCategories.get(category) ?? category)
    if (source.get('sort') === 'newest') params.set('sort', 'new')
    if (source.get('serialState') === 'completed') params.set('status', 'done')
    if (source.get('serialState') === 'ongoing') params.set('status', 'serial')
    for (const tag of source.getAll('tags').flatMap(value => value.split(',')).filter(Boolean)) params.append('tag', tag)
    return redirect(`/browse?${params}`)
  }
  return withApiRequest(request, async () => ({ snapshot: await loadHome() }))
}

export default function HomeRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <HomePage />
    </ContentProvider>
  )
}

export function meta() {
  return seoMeta({
    title: `${SITE_NAME} · ${SITE_TAGLINE}`,
    description: SITE_DESC,
    path: '/',
  })
}

export const headers = publicHeaders
