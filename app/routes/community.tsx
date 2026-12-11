import { useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import CommunityPage from '@/pages/CommunityPage'

import { publicHeaders } from '../lib/cache'
import { loadCommunity } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'

export async function loader() {
  return { snapshot: await loadCommunity() }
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
    title: `社区 · ${SITE_NAME}`,
    description: '读者动态、话题、书单与共读讨论。',
    path: '/community',
  })
}

export function headers() {
  return publicHeaders()
}
