import type { LoaderFunctionArgs, MetaFunction } from 'react-router'

import { apiGet } from '../lib/api.server'
import { publicHeaders } from '../lib/cache'
import { excerpt, seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/ProfilePage'

interface UserPayload {
  id: string
  name: string
  handle: string
  role: string
  bio: string
  avatarUrl: string | null
  followers: number
  following: number
}

export async function loader({ params }: LoaderFunctionArgs) {
  const id = params.id ?? ''
  const user = await apiGet<UserPayload>(`/api/v1/users/${encodeURIComponent(id)}`)
  return { id, user }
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
  const indexable = user.role === 'author' || user.role === 'editor' || user.role === 'admin'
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
  return publicHeaders()
}
