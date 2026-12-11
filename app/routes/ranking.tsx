import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/RankingPage'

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
