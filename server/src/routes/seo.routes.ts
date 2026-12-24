import { config } from '../config.ts'
import sharp from 'sharp'
import { seoResponse } from '../lib/seo-response.ts'
import { HttpError, sendJson, sendText, type Router } from '../lib/http.ts'
import { buildJsonFeed, buildRobots, buildRss, buildSitemap, buildSitemapIndex, getSeoPage, ogBookSvg, ogSiteSvg, renderSeoHtml } from '../services/seo.service.ts'

const CACHE_LONG = 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400'
const CACHE_HTML = 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400'

export function registerSeoRoutes(router: Router): void {
  router.get('/robots.txt', (ctx) => {
    sendText(ctx.res, 200, buildRobots(), 'text/plain; charset=utf-8', {
      'cache-control': CACHE_LONG,
    })
    return undefined
  }, { summary: 'robots.txt', tags: ['seo'] })

  router.get('/sitemap.xml', (ctx) => {
    return seoResponse(ctx, 'sitemap', 'application/xml; charset=utf-8', () => buildSitemap())
  }, { summary: '全站 sitemap（作品 / 章节 / 作者 / 静态页）', tags: ['seo'] })

  router.get('/sitemap-index.xml', (ctx) => seoResponse(ctx, 'sitemap-index', 'application/xml; charset=utf-8', buildSitemapIndex), { summary: 'Sitemap 分片索引', tags: ['seo'] })
  router.get('/sitemap-:part.xml', (ctx) => {
    const part = Number(ctx.params.part)
    if (!Number.isSafeInteger(part) || part < 1) throw new HttpError(404, 'Sitemap 不存在', 'NOT_FOUND')
    return seoResponse(ctx, `sitemap-part:${part}`, 'application/xml; charset=utf-8', () => {
      const xml = buildSitemap(part)
      if (!xml) throw new HttpError(404, 'Sitemap 不存在', 'NOT_FOUND')
      return xml
    })
  }, { summary: '每片最多 10000 URL 的 sitemap', tags: ['seo'] })

  router.get('/rss.xml', (ctx) => {
    return seoResponse(ctx, 'rss', 'application/rss+xml; charset=utf-8', buildRss)
  }, { summary: 'RSS 2.0 最近更新', tags: ['seo'] })

  router.get('/feed.json', (ctx) => {
    return seoResponse(ctx, 'feed', 'application/feed+json; charset=utf-8', buildJsonFeed)
  }, { summary: 'JSON Feed 1.1', tags: ['seo'] })

  router.get('/og/site.svg', (ctx) => {
    return seoResponse(ctx, 'og:site:svg', 'image/svg+xml; charset=utf-8', ogSiteSvg)
  }, { summary: '站点 OG 图（SVG）', tags: ['seo'] })

  router.get('/og/book/:id.svg', (ctx) => {
    return seoResponse(ctx, `og:book:${ctx.params.id}:svg`, 'image/svg+xml; charset=utf-8', () => {
      const svg = ogBookSvg(ctx.params.id ?? '')
      if (!svg) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
      return svg
    })
  }, { summary: '书籍动态 OG 图（SVG）', tags: ['seo'] })

  router.get('/og/site.png', (ctx) => seoResponse(ctx, 'og:site:png', 'image/png', () => sharp(Buffer.from(ogSiteSvg())).png().toBuffer()), { summary: '站点分享 PNG', tags: ['seo'] })
  router.get('/og/book/:id.png', (ctx) => seoResponse(ctx, `og:book:${ctx.params.id}:png`, 'image/png', () => {
    const svg = ogBookSvg(ctx.params.id ?? '')
    if (!svg) throw new HttpError(404, '作品不存在', 'BOOK_NOT_FOUND')
    return sharp(Buffer.from(svg)).png().toBuffer()
  }), { summary: '作品分享 PNG', tags: ['seo'] })

  /**
   * 动态渲染：把前端路由交给后端输出完整 HTML。
   * Nginx 示例：bot 请求 /book/b1 -> /seo/render?path=/book/b1
   */
  router.get('/seo/render', (ctx) => {
    if (!config.seoEnabled) throw new HttpError(404, 'SEO 输出已关闭', 'SEO_DISABLED')
    const raw = ctx.query.get('path') ?? '/'
    if (!raw.startsWith('/')) throw new HttpError(400, 'path 必须以 / 开头', 'INVALID_PATH')
    const path = raw.split('?')[0] ?? '/'
    const page = getSeoPage(path)
    const html = renderSeoHtml(page)
    const headers: Record<string, string> = {
      'cache-control': page.meta.status === 200 ? CACHE_HTML : 'no-store',
      'content-language': 'zh-CN',
      vary: 'User-Agent',
    }
    if (page.meta.status === 200) {
      const safeCanonical = encodeURI(page.meta.canonical).replace(/[<>]/g, (ch) => (ch === '<' ? '%3C' : '%3E'))
      // oxlint-disable-next-line no-control-regex
      if (!/[\r\n\u0000-\u001F\u007F]/.test(safeCanonical)) {
        headers.link = `<${safeCanonical}>; rel="canonical"`
      }
    }
    if (page.meta.updatedAt) headers['last-modified'] = new Date(page.meta.updatedAt).toUTCString()
    sendText(ctx.res, page.meta.status, html, 'text/html; charset=utf-8', headers)
    return undefined
  }, { summary: '给爬虫的完整 SSR HTML（path 参数）', tags: ['seo'] })

  router.get('/seo/meta', (ctx) => {
    if (!config.seoEnabled) throw new HttpError(404, 'SEO 输出已关闭', 'SEO_DISABLED')
    const raw = ctx.query.get('path') ?? '/'
    if (!raw.startsWith('/')) throw new HttpError(400, 'path 必须以 / 开头', 'INVALID_PATH')
    const page = getSeoPage(raw.split('?')[0] ?? '/')
    sendJson(ctx.res, page.meta.status, page.meta, {
      'cache-control': page.meta.status === 200 ? CACHE_HTML : 'no-store',
      'content-language': 'zh-CN',
    })
    return undefined
  }, { summary: '路由对应的 SEO 元数据（JSON，调试用）', tags: ['seo'] })

  router.get('/seo/health', () => ({
    enabled: config.seoEnabled,
    siteUrl: config.siteUrl,
    apiUrl: config.apiUrl,
    sitemap: `${config.siteUrl}/sitemap.xml`,
    rss: `${config.apiUrl}/rss.xml`,
    renderer: `${config.apiUrl}/seo/render?path=/book/b1`,
  }), { summary: 'SEO 配置检查', tags: ['seo'] })
}
