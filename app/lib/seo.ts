import { SITE } from '@/config/site'

export function siteUrl(): string {
  if (typeof window !== 'undefined') return window.location.origin
  return process.env.PUBLIC_SITE_URL ?? 'http://localhost:3000'
}

export function absolute(path: string): string {
  return `${siteUrl().replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

/** 后端资源（OG 图 / 上传图）走 PUBLIC_API_URL，页面路由走站点域名。 */
export function assetAbsolute(path: string): string {
  if (!path) return absolute('/hero/spring.svg')
  if (/^(https?:|data:|blob:)/.test(path)) return path
  if (path.startsWith('/og/') || path.startsWith('/uploads/')) {
    const api =
      typeof window !== 'undefined'
        ? import.meta.env.VITE_API_URL || window.location.origin
        : process.env.PUBLIC_API_URL ?? 'http://localhost:8787'
    return `${api.replace(/\/+$/, '')}${path}`
  }
  return absolute(path)
}

export function excerpt(text: string, max = 150): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

interface MetaInput {
  title: string
  description: string
  path: string
  type?: 'website' | 'book' | 'article' | 'profile'
  image?: string | null
  robots?: string
}

export function seoMeta(input: MetaInput) {
  const url = absolute(input.path)
  const image = assetAbsolute(input.image ?? '/hero/spring.svg')
  return [
    { title: input.title },
    { name: 'description', content: excerpt(input.description, 200) },
    { name: 'robots', content: input.robots ?? 'index,follow,max-image-preview:large,max-snippet:-1' },
    { tagName: 'link', rel: 'canonical', href: url },
    { property: 'og:title', content: input.title },
    { property: 'og:description', content: excerpt(input.description, 200) },
    { property: 'og:url', content: url },
    { property: 'og:type', content: input.type ?? 'website' },
    { property: 'og:image', content: image },
    { property: 'og:site_name', content: SITE.name },
    { property: 'og:locale', content: 'zh_CN' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: input.title },
    { name: 'twitter:description', content: excerpt(input.description, 200) },
    { name: 'twitter:image', content: image },
  ]
}

export const SITE_NAME = SITE.name
export const SITE_DESC = SITE.desc
export const SITE_TAGLINE = SITE.tagline
