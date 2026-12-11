import { useLoaderData } from 'react-router'

import { ContentProvider } from '@/lib/content-context'
import HomePage from '@/pages/HomePage'

import { loadHome } from '../lib/data.server'
import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_DESC, SITE_NAME, SITE_TAGLINE } from '../lib/seo'

export async function loader() {
  return { snapshot: await loadHome() }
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

export function headers() {
  return publicHeaders()
}
