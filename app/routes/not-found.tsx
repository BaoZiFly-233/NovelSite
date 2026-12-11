import { data } from 'react-router'

import { seoMeta, SITE_NAME } from '../lib/seo'
import NotFoundPage from '@/pages/NotFoundPage'

export default NotFoundPage

export function loader() {
  return data(null, { status: 404 })
}

export function meta() {
  return seoMeta({
    title: `页面不存在 · ${SITE_NAME}`,
    description: '这个页面可能已经被移走，或者从来没有存在过。',
    path: '/404',
    robots: 'noindex,follow',
  })
}
