import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/CreatorPage'

export function meta() {
  return seoMeta({ title: `创作中心 · ${SITE_NAME}`, description: '创建作品、发布章节与数据看板。', path: '/creator', robots: 'noindex,follow' })
}
