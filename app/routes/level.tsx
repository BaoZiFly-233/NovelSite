import { seoMeta, SITE_NAME } from '../lib/seo'

export { default } from '@/pages/LevelPage'

export function meta() {
  return seoMeta({ title: `等级 · ${SITE_NAME}`, description: '等级、经验与任务。', path: '/level', robots: 'noindex,follow' })
}
