import { publicHeaders } from '../lib/cache'
import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/PromotePage'

export function meta() {
  return seoMeta({
    title: `推广与共建 · ${SITE_NAME}`,
    description: '站内推广位、春季征文、志愿者招募与共建者鸣谢。',
    path: '/promote',
  })
}

export function headers() {
  return publicHeaders()
}
