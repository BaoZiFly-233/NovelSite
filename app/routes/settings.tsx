import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/SettingsPage'

export function meta() {
  return seoMeta({ title: `设置 · ${SITE_NAME}`, description: '个人设置。', path: '/settings', robots: 'noindex,follow' })
}
