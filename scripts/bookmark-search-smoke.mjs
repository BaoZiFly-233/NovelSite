import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const preview = await (await fetch(base + '/__isolated_preview', { redirect: 'error' })).json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')
const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })

try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const post = async (path, data) => {
    const response = await context.request.post('/api/v1/' + path, {
      data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
    })
    assert.equal(response.status(), 200, path)
    return (await response.json()).data
  }
  const suffix = randomUUID().slice(0, 8)
  await post('auth/register', { handle: 'bs_' + suffix, name: '测试' + suffix, password: randomUUID() })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const secret = '灯塔+%_' + suffix
  const entry = { bookId: 'b1', chapterId: 'b1-c1', excerpt: secret }
  const old = await post('me/bookmarks', entry)
  const other = await post('me/bookmarks', { bookId: 'b2', chapterId: 'b2-c1', excerpt: secret })
  const { chapter } = (await (await context.request.get('/api/v1/chapters/b1-c1?track=false')).json()).data
  let saved = 0
  for (const [index, text] of chapter.paragraphs.entries()) {
    if (saved === 30) break
    if (!text) continue
    await post('me/bookmarks', { ...entry, position: { kind: 'text', index, offset: 0, version: chapter.version } })
    saved++
  }
  assert.equal(saved, 30)
  const calls = []
  page.on('request', request => {
    if (request.url().includes('/me/bookmarks/search?')) calls.push(request)
  })
  const field = page.getByRole('searchbox', { name: '搜索书签' })
  const button = name => page.getByRole('button', { name, exact: true })
  const row = id => page.locator(`[data-bookmark-id="${id}"]`)
  const found = (count, current = 1) => page.getByText(`找到 ${count} 个书签 · 第 ${current} / ${Math.ceil(count / 30)} 页`, { exact: true }).waitFor()
  await page.goto('/shelf')
  await page.getByRole('tab', { name: '书签', exact: true }).click()
  await page.getByText('共 32 个书签 · 第 1 / 2 页').waitFor()
  await field.fill(old.bookTitle)
  await found(31)
  await button('下一页书签').click()
  await found(31, 2)
  assert.equal(await page.locator('[data-bookmark-id]').count(), 1)
  await field.fill(secret)
  await found(2)
  assert.ok(calls.every(call => call.method() === 'POST' && !new URL(call.url()).searchParams.has('q')))
  assert.equal(calls.at(-1).postDataJSON().q, secret)
  assert.ok(!decodeURIComponent(page.url()).includes(secret))
  assert.match(await page.getByRole('region', { name: '全部书签' }).ariaSnapshot(), /旧书签/)
  await page.getByText(/32 个书签 · 0 条笔记/).waitFor()
  await row(other.id).getByRole('button', { name: '删除书签' }).click()
  await found(1)
  await page.getByText(/31 个书签 · 0 条笔记/).waitFor()
  await page.route('**/me/bookmarks/search?*', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await field.fill('未命中' + suffix)
  await button('重试').click()
  await page.getByText(/没有匹配的书签/).waitFor()
  await field.press('Escape')
  await page.getByText('共 31 个书签 · 第 1 / 2 页').waitFor()
  await post('me/bookmarks', { bookId: 'b2', chapterId: 'b2-c1', excerpt: secret })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/read/b1/b1-c1')
  await page.waitForSelector('html[data-hydrated="true"]')
  await page.keyboard.press('t')
  await button('本书书签').click()
  await field.fill(secret)
  await found(1)
  assert.equal(new URL(calls.at(-1).url()).searchParams.get('bookId'), 'b1')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await row(old.id).locator('a').click()
  await page.getByText('旧书签未记录位置，已回到章首', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('书签检索通过，已核对跨页、仅本书、摘要计数、失败重试、窄屏回跳和搜索词隐私')
} finally {
  await browser.close()
}
