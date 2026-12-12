import type { LoaderFunctionArgs, MetaFunction } from 'react-router'
import { useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import ProfilePage from '@/pages/ProfilePage'

import { loadProfile } from '../lib/data.server'
import { excerpt, seoMeta, SITE_NAME } from '../lib/seo'
import { withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export async function loader({ params, request }: LoaderFunctionArgs) {
  const id = params.id ?? ''
  const snapshot = await withApiRequest(request, () => loadProfile(id))
  return { id, user: snapshot.user, snapshot }
}

export default function ProfileRoute() {
  const { snapshot } = useLoaderData<typeof loader>()
  return (
    <ContentProvider value={snapshot}>
      <ProfilePage />
    </ContentProvider>
  )
}

export const meta: MetaFunction<typeof loader> = ({ data, params }) => {
  const user = data?.user
  const path = `/u/${params.id ?? data?.id ?? ''}`
  if (!user) {
    return seoMeta({
      title: `用户不存在 · ${SITE_NAME}`,
      description: '这个用户可能已经离开据点。',
      path,
      robots: 'noindex,follow',
    })
  }
  const indexable = user.role === 'author'
  return seoMeta({
    title: `${user.name} · ${SITE_NAME}`,
    description: excerpt(user.bio || `${user.name} 在 ${SITE_NAME} 的主页。`, 160),
    path,
    type: 'profile',
    image: user.avatarUrl,
    robots: indexable ? 'index,follow,max-image-preview:large' : 'noindex,follow',
  })
}

export function headers() {
  return { 'Cache-Control': 'private, no-store' }
}
