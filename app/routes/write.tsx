import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/CreatorPage'

export function meta() {
  return seoMeta({ title: `专注写作 · ${SITE_NAME}`, description: '撰写章节，编排插画并核对草稿。', path: '/creator', robots: 'noindex,nofollow' })
}
