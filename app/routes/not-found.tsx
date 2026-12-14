import { data } from 'react-router'

import { seoMeta, SITE_NAME } from '../lib/seo'
import NotFoundPage from '@/pages/NotFoundPage'

export default function MissingRoute() {
  return <NotFoundPage />
}

export function loader() {
  return data(null, { status: 404 })
}

export function meta() {
  return seoMeta({
    title: `404 · 找不到页面 · ${SITE_NAME}`,
    description: '链接可能已经失效，去海风团书库找找想读的故事吧。',
    path: '/404',
    robots: 'noindex,follow',
  })
}
