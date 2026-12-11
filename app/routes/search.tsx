import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/SearchPage'

export function meta() {
  return seoMeta({
    title: `搜索 · ${SITE_NAME}`,
    description: '搜索作品、作者、动态与话题。',
    path: '/search',
    robots: 'noindex,follow',
  })
}
