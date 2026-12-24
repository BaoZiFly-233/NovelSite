import { PassThrough } from 'node:stream'
import { createReadableStreamFromReadable } from '@react-router/node'
import { createHash, randomBytes } from 'node:crypto'
import { isbot } from 'isbot'
import { renderToPipeableStream } from 'react-dom/server'
import { ServerRouter, type AppLoadContext, type EntryContext } from 'react-router'
import { NonceContext } from './lib/nonce'
import { securityHeaders } from './lib/security.server'
import { hasAuthCookie, isPrivatePage } from './lib/session.server'

export const streamTimeout = 5000

const PUBLIC_DATA_PATHS = /^\/(?:$|_root$|index$|browse$|ranking$|community$|book\/[\w-]+$|read\/[\w-]+\/[\w-]+$)/

export async function handleDataRequest(response: Response, { request }: { request: Request }): Promise<Response> {
  response.headers.append('Vary', 'Cookie')
  const url = new URL(request.url)
  const pathname = url.pathname.replace(/\.data$/, '')
  const cacheable = request.method === 'GET' && !hasAuthCookie(request) && PUBLIC_DATA_PATHS.test(pathname)
    && response.status === 200 && !response.headers.get('cache-control')?.includes('no-store')
  if (!cacheable) {
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
  const body = await response.text()
  const etag = `"${createHash('sha256').update(body).digest('base64url')}"`
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=600')
  headers.set('ETag', etag)
  const incoming = String(request.headers.get('if-none-match') ?? '').split(',').map(tag => tag.trim().replace(/^W\//, ''))
  if (incoming.includes('*') || incoming.includes(etag)) return new Response(null, { status: 304, headers })
  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: AppLoadContext,
): Promise<Response> | Response {
  const loaderNonce = (routerContext.staticHandlerContext.loaderData.root as { nonce?: string } | undefined)?.nonce
  // 错误页/异常状态始终使用随机 nonce，避免公共错误响应固定脚本许可值。
  const nonce = responseStatusCode >= 400 || !loaderNonce ? randomBytes(18).toString('base64') : loaderNonce
  securityHeaders(responseHeaders, request, nonce)
  if (hasAuthCookie(request) || isPrivatePage(request)) responseHeaders.set('Cache-Control', 'private, no-store')
  responseHeaders.append('Vary', 'Cookie')
  if (responseStatusCode >= 400) responseHeaders.set('Cache-Control', 'no-store')
  if (request.method === 'HEAD') return new Response(null, { status: responseStatusCode, headers: responseHeaders })

  return new Promise((resolve, reject) => {
    let shellRendered = false
    const readyOption = isbot(request.headers.get('user-agent') ?? '') || routerContext.isSpaMode ? 'onAllReady' : 'onShellReady'
    const timer = setTimeout(() => abort(), streamTimeout + 1000)
    const { pipe, abort } = renderToPipeableStream(
      <NonceContext.Provider value={nonce}>
        <ServerRouter context={routerContext} url={request.url} nonce={nonce} />
      </NonceContext.Provider>,
      {
        nonce,
        [readyOption]() {
          shellRendered = true
          const body = new PassThrough()
          body.on('close', () => clearTimeout(timer))
          body.on('finish', () => clearTimeout(timer))
          responseHeaders.set('Content-Type', 'text/html; charset=utf-8')
          if (responseStatusCode >= 400) responseHeaders.set('Cache-Control', 'no-store')
          resolve(new Response(createReadableStreamFromReadable(body), { headers: responseHeaders, status: responseStatusCode }))
          pipe(body)
        },
        onShellError(error: unknown) {
          clearTimeout(timer)
          reject(error)
        },
        onError(error: unknown) {
          responseStatusCode = 500
          if (shellRendered) console.error(error)
        },
      },
    )
  })
}
