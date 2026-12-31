import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const preview = await (await fetch(base + '/__isolated_preview', { redirect: 'error' })).json()
assert.ok(preview.isolated && preview.library === 'fixtures', '仅允许使用本机隔离样例')
const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })

try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(10_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const { request } = context
  const post = async (path, data) => {
    const response = await request.post('/api/v1/' + path, {
      data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
    })
    assert.equal(response.status(), 200, path)
    return (await response.json()).data
  }
  const suffix = randomUUID().slice(0, 8)
  await post('auth/register', { handle: 'bm_' + suffix, name: '书签测试' + suffix, password: randomUUID() })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const row = id => page.locator(`[data-bookmark-id="${id}"]`)
  const button = name => page.getByRole('button', { name, exact: true })
  const marked = pressed => page.locator(`[aria-label="书签 (B)"][aria-pressed="${pressed}"]`).waitFor({ state: 'attached' })
  const chapterRequest = () => page.waitForResponse(response => response.url().includes('/me/bookmarks?') &&
    response.url().includes('chapterId=b1-c1') && response.ok())
  const toggle = async (method, click = false) => {
    const done = chapterRequest()
    const response = page.waitForResponse(res => res.url().includes('/me/bookmarks') && res.request().method() === method)
    if (click) await button('书签 (B)').click()
    else await page.keyboard.press('b')
    const result = await response
    assert.equal(result.status(), 200)
    await done
    await marked(method === 'POST')
    return (await result.json()).data
  }
  const visit = async () => {
    const ready = chapterRequest()
    const restored = page.waitForResponse(response => response.url().endsWith('/me/progress/b1') &&
      response.request().method() === 'PUT' && response.ok())
    await page.goto('/read/b1/b1-c1?entry=start')
    await Promise.all([ready, restored])
    await page.waitForFunction(() => document.fonts.status === 'loaded' && document.documentElement.dataset.hydrated === 'true')
  }
  const scroll = async index => {
    await page.locator(`[data-reading-body] [data-para="${index}"]`).evaluate(el => {
      window.scrollBy({ top: el.getBoundingClientRect().top - 65, behavior: 'instant' })
    })
    await page.waitForFunction(i => Math.abs(document.querySelector(`[data-reading-body] [data-para="${i}"]`).getBoundingClientRect().top - 65) < 2, index)
  }
  const located = async mark => {
    await page.waitForFunction(index => {
      const rect = document.querySelector(`[data-reading-body] [data-para="${index}"]`)?.getBoundingClientRect()
      return !document.querySelector('[data-reader-panel="toc"]') && rect && rect.top <= 68 && rect.bottom > 64
    }, mark.position.index)
    await marked(true)
  }
  await visit()
  const start = await toggle('POST', true)
  assert.equal(start.position.kind, 'start')
  await toggle('DELETE', true)
  await scroll(3)
  const first = await toggle('POST')
  assert.equal(first.position.index, 3)
  await scroll(16)
  await marked(false)
  const second = await toggle('POST')
  assert.equal(second.position.index, 16)
  assert.notEqual(first.id, second.id)
  await page.keyboard.press('t')
  await button('本书书签').click()
  await row(first.id).locator('a').click()
  await located(first)
  await toggle('DELETE')
  const saved = await (await request.get('/api/v1/me/bookmarks')).json()
  assert.deepEqual(saved.data.map(item => item.id), [second.id])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await page.goto('/shelf')
  await page.getByRole('tab', { name: '书签', exact: true }).click()
  await row(second.id).locator('a').click()
  await located(second)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await toggle('DELETE')
  const old = await post('me/bookmarks', { bookId: 'b1', chapterId: 'b1-c1', excerpt: '旧版章节书签' })
  await page.keyboard.press('t')
  await button('本书书签').click()
  await row(old.id).locator('a').click()
  await page.getByText('旧书签未记录位置，已回到章首', { exact: true }).first().waitFor()
  await page.waitForFunction(() => !document.querySelector('[data-reader-panel="toc"]') && scrollY === 0)
  assert.deepEqual(errors, [])
  console.log('同章多书签、目录回跳、独立取消、窄屏书架回跳和旧书签回退通过')
} finally {
  await browser.close()
}
