import type { HeadersArgs } from 'react-router'

/** 公开内容页的 CDN / 浏览器缓存策略。 */
export function publicHeaders({ errorHeaders, loaderHeaders, parentHeaders }: HeadersArgs): Record<string, string> {
  const headers = [errorHeaders, loaderHeaders, parentHeaders]
  const requestId = headers.find((value) => value?.has('x-request-id'))?.get('x-request-id')
  return {
    'Cache-Control': headers.some((value) => value?.get('Cache-Control')?.includes('no-store'))
      ? 'no-store'
      : 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
    ...(requestId ? { 'x-request-id': requestId } : {}),
  }
}
