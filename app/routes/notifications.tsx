import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/NotificationsPage'

export function meta() {
  return seoMeta({ title: `通知 · ${SITE_NAME}`, description: '站内通知。', path: '/notifications', robots: 'noindex,follow' })
}
