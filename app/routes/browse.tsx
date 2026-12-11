import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/BrowsePage'

export function meta() {
  return seoMeta({
    title: `作品展览 · ${SITE_NAME}`,
    description: '浏览全部原创作品：分类、状态、字数、标签筛选，找到下一本想读的书。',
    path: '/browse',
  })
}

export function headers() {
  return publicHeaders()
}
