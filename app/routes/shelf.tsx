import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/ShelfPage'

export function meta() {
  return seoMeta({ title: `我的书架 · ${SITE_NAME}`, description: '个人书架。', path: '/shelf', robots: 'noindex,follow' })
}
