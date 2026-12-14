import { PassThrough } from 'node:stream'
import { createReadableStreamFromReadable } from '@react-router/node'
import { isbot } from 'isbot'
import { renderToPipeableStream } from 'react-dom/server'
import { ServerRouter, type AppLoadContext, type EntryContext } from 'react-router'
import { securityHeaders } from './lib/security.server'

export const streamTimeout = 5000

export function handleDataRequest(response: Response): Response {
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: AppLoadContext,
): Promise<Response> | Response {
  const nonce = (routerContext.staticHandlerContext.loaderData.root as { nonce?: string } | undefined)?.nonce
  securityHeaders(responseHeaders, request, nonce)
  if (request.headers.get('cookie')?.includes('novelsite-session=') || /^\/(?:shelf|creator|settings|notifications|admin)(?:\/|\.|$)/.test(new URL(request.url).pathname)) responseHeaders.set('Cache-Control', 'private, no-store')
  responseHeaders.append('Vary', 'Cookie')
  if (responseStatusCode >= 400) responseHeaders.set('Cache-Control', 'no-store')
  if (request.method === 'HEAD') return new Response(null, { status: responseStatusCode, headers: responseHeaders })

  return new Promise((resolve, reject) => {
    let shellRendered = false
    const readyOption = isbot(request.headers.get('user-agent') ?? '') || routerContext.isSpaMode ? 'onAllReady' : 'onShellReady'
    const timer = setTimeout(() => abort(), streamTimeout + 1000)
    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} nonce={nonce} />,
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
