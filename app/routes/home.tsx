import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_DESC, SITE_NAME, SITE_TAGLINE } from '../lib/seo'

export { default } from '@/pages/HomePage'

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
