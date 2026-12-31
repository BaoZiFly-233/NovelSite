import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

// 现有样例中，“人”和句号共同匹配 25 本。将句号换成逗号则恰好匹配 24 本。
const query = '人  。'
const exact = '人  ，'
async function catalog(q, sort = 'hot') {
  const params = new URLSearchParams({ q, sort, pageSize: '25' })
  const response = await fetch(`${base}/api/v1/books?${params}`, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(response.status, 200)
  const { data, meta } = await response.json()
  assert.equal(meta.total, q === exact ? 24 : 25, '隔离样例的匹配数发生变化')
  return data.map(book => book.id)
}

const expected = await catalog(query)
const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const input = page.getByRole('searchbox', { name: '站内搜索' })
  const link = page.getByRole('link', { name: '在书库查看全部', exact: true })
  const cardSelector = 'main [data-book-card] [data-book-id]'
  async function checkCards(expectedIds) {
    // 地址可能先于路由内容提交。等新页的书卡落入 DOM 后再核对整页顺序。
    await page.waitForFunction(({ selector, ids }) => {
      const items = document.querySelectorAll(selector)
      return items.length === ids.length && items[0]?.dataset.bookId === ids[0]
    }, { selector: cardSelector, ids: expectedIds })
    assert.deepEqual(await page.locator(cardSelector).evaluateAll(items => items.map(item => item.dataset.bookId)), expectedIds)
  }
  const browse = async (q, sort, number = '1') => {
    await page.waitForURL(url => url.pathname === '/browse' && url.searchParams.get('q') === q &&
      url.searchParams.get('sort') === sort && (url.searchParams.get('page') ?? '1') === number)
    if (q === query) {
      await page.getByRole('navigation', { name: '分页', exact: true })
        .locator('a[aria-current="page"]').filter({ hasText: new RegExp('^' + number + '$') }).waitFor()
    }
    assert.equal(await page.getByRole('searchbox', { name: '在书库中搜索' }).inputValue(), q)
  }
  const submit = async q => {
    await input.fill(q)
    await input.press('Enter')
    await page.waitForURL(url => url.pathname === '/search' && url.searchParams.get('q') === q)
  }
  const response = await page.goto('/search?' + new URLSearchParams({ q: query }))
  assert.equal(response.status(), 200)
  const original = page.url()
  const html = await response.text()
  await page.waitForSelector('html[data-hydrated="true"]')
  await link.waitFor()
  const href = await link.getAttribute('href')
  assert.ok(html.includes(`href="${href.replaceAll('&', '&amp;')}"`), '服务端首屏缺少书库链接')
  await checkCards(expected.slice(0, 24))
  await link.press('Enter')
  await browse(query, 'hot')
  await checkCards(expected.slice(0, 24))
  await page.getByRole('link', { name: '下一页' }).click()
  await browse(query, 'hot', '2')
  await checkCards(expected.slice(24))
  await page.getByRole('combobox', { name: '作品排序' }).click()
  await page.getByRole('option', { name: '评分', exact: true }).click()
  await browse(query, 'rating')
  await checkCards((await catalog(query, 'rating')).slice(0, 24))
  await page.goBack()
  await browse(query, 'hot', '2')
  await checkCards(expected.slice(24))
  await page.goBack()
  await browse(query, 'hot')
  await checkCards(expected.slice(0, 24))
  await page.goBack()
  await page.waitForURL(original)
  assert.equal(await input.inputValue(), query)
  await checkCards(expected.slice(0, 24))

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.getByRole('tab', { name: /^用户/ }).click()
  await link.waitFor({ state: 'hidden' })
  await page.getByRole('tab', { name: /^作品/ }).click()
  await link.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await submit(exact)
  await link.waitFor({ state: 'detached' })
  await checkCards(await catalog(exact))
  assert.equal(await link.count(), 0)

  // 样例没有含 URL 保留字符的书名。仅这次搜索借用满页结果，书库仍处理实际关键词。
  const special = '人  +&sort=new#章节?%_/'
  await page.route(url => url.pathname === '/search.data' && url.searchParams.get('q') === special, async route => {
    const url = new URL(route.request().url())
    url.searchParams.set('q', query)
    await route.fulfill({ response: await route.fetch({ url: url.href, maxRedirects: 0 }) })
  }, { times: 1 })
  await submit(special)
  await link.click()
  await browse(special, 'hot')
  const url = new URL(page.url())
  assert.deepEqual([...url.searchParams.keys()].sort(), ['q', 'sort'])
  assert.equal(url.hash, '')
  await page.getByText('没有符合条件的作品', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('站内搜索与书库验证通过，已核对首屏、24/25 本边界、排序翻页、历史返回和特殊字符。')
} finally {
  await browser.close()
}
