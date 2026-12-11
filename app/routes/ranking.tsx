import { useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import RankingPage from '@/pages/RankingPage'

import { publicHeaders } from '../lib/cache'
import { loadRanking } from '../lib/data.server'
import { seoMeta, SITE_NAME } from '../lib/seo'

export async function loader() {
  return { snapshot: await loadRanking() }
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
    description: '人气、上升、新书、完本与推荐票榜单，看看据点在读什么。',
    path: '/ranking',
  })
}

export function headers() {
  return publicHeaders()
}
