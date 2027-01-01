import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router'
import { createServer } from 'vite'

test('公告检索在全部公开数据上执行，SSR 表单和翻页链接保留筛选条件', async t => {
  // 只用 Vite 转换路由模块，不监听端口，也不访问实际 API。
  const vite = await createServer({
    configFile: false, envDir: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  })
  t.after(() => vite.close())
  const { loader, default: Component } = await vite.ssrLoadModule('/app/routes/announcements.tsx')
  const handler = createStaticHandler([{ id: 'list', path: '/announcements', loader, Component }])
  const tag = '活动&更新'
  const q = 'a+B_%#'
  const entries = [
    { id: 'empty', tag: ' ', text: '无分类' },
    { id: 'other', tag: '站务', text: q },
    { id: 'different', tag, text: 'a+Bxxxxx' },
    ...Array.from({ length: 21 }, (_, i) => ({ id: String(i), tag, text: `A+b_%# 第${i + 1}条` })),
  ]
  const api = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: entries }))
  async function render(path) {
    const context = await handler.query(new Request(new URL(path, 'http://test.invalid')))
    assert.equal(context.statusCode, 200)
    const router = createStaticRouter(handler.dataRoutes, context)
    return renderToStaticMarkup(createElement(StaticRouterProvider, { router, context, hydrate: false }))
  }
  const search = new URLSearchParams({ q: ` ${q} `, tag })
  const first = await render(`/announcements/?${search}`)
  assert.match(first, /<form[^>]*method="get"/)
  assert.match(first, /<form[^>]*action="\/announcements"/)
  assert.match(first, /<input[^>]*name="q"[^>]*value="a\+B_%#"/)
  assert.match(first, /<option[^>]*selected="">活动&amp;更新/)
  assert.match(first, /<option[^>]*>站务/)
  assert.match(first, /<button[^>]*type="submit"/)
  assert.match(first, /href="\/announcements"[^>]*>重置/)
  assert.match(first, /找到 21 条公告/)
  assert.equal(first.match(/<article/g)?.length, 20)
  assert.doesNotMatch(first, /第21条/)
  const next = first.match(/href="([^"]+)"[^>]*>下一页/)[1].replaceAll('&amp;', '&')
  assert.equal(next, `/announcements?${new URLSearchParams({ q, tag, page: '2' })}`)
  const last = await render(next)
  assert.match(last, /第21条/)
  assert.match(last, /page=1"[^>]*>上一页/)
  assert.equal(await render(next.replace('page=2', 'page=99')), last)
  assert.match(await render('/announcements?q=活动'), /找到 22 条公告/)
  assert.match(await render('/announcements?tag=公告'), /找到 1 条公告/)
  assert.match(await render('/announcements?tag=失效'), /没有匹配的公告/)
  assert.match(await render('/announcements?q=%20'), /共 24 条公告/)
  entries.length = 0
  assert.match(await render('/announcements'), /暂无公告/)
  api.mock.mockImplementation(async () => new Response(null, { status: 503 }))
  const failure = await handler.query(new Request('http://test.invalid/announcements'))
  assert.equal(failure.statusCode, 503)
})
