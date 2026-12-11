/** 公开内容页的 CDN / 浏览器缓存策略。 */
export function publicHeaders(): Record<string, string> {
  return {
    'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
  }
}
