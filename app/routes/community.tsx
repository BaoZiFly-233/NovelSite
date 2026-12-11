import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/CommunityPage'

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
