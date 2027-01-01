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
  await post('auth/register', { handle: 'cs_' + suffix, name: '测试' + suffix, password: randomUUID() })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const keyword = '海风+&%_#' + suffix
  const add = (content, topic) => post('comments', { targetType: 'chapter', targetId: 'b1-c1', content, topic })
  const privateText = keyword + ' 不分享'
  await add(privateText)
  for (let i = 1; i <= 13; i++) await add(keyword + ' 第' + i + '条', '推书')
  await add(keyword + ' 求书记录', '求书')

  const params = new URLSearchParams({ q: keyword, topic: '推书', page: '2' })
  const get = async path => context.request.get(path, { maxRedirects: 0 })
  const last = await (await get('/api/v1/circle?' + params)).json()
  assert.deepEqual(last.meta, { page: 2, pageSize: 12, total: 13, totalPages: 2, hasMore: false })
  assert.equal(last.data.length, 1)
  assert.equal((await get('/api/v1/circle?q=' + 'a'.repeat(101))).status(), 400)
  const response = await get('/circle?' + params)
  assert.equal(response.status(), 200)
  const html = await response.text()
  assert.ok(html.includes(last.data[0].content.split(' ').at(-1)))
  assert.ok(!html.includes('不分享'))
  const input = page.getByRole('searchbox', { name: '搜索书名、章节或章评' })
  const topic = name => page.getByRole('navigation', { name: '公开话题' }).getByRole('link', { name, exact: true })
  const found = count => page.getByText('「' + keyword + '」找到 ' + count + ' 条公开章评', { exact: true }).waitFor()
  await page.goto('/circle')
  await page.waitForSelector('html[data-hydrated="true"]')
  await input.fill(keyword)
  await input.press('Enter')
  await found(14)
  await topic('推书').click()
  await found(13)
  await page.getByRole('navigation', { name: '广场翻页' }).getByRole('link', { name: '下一页' }).click()
  await page.getByText(last.data[0].content, { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), keyword)
  assert.equal(new URL(page.url()).searchParams.get('topic'), '推书')
  assert.equal(new URL(page.url()).searchParams.get('page'), '2')
  assert.ok(!(await page.locator('main').ariaSnapshot()).includes('不分享'))
  await topic('求书').click()
  await found(1)
  assert.equal(new URL(page.url()).searchParams.has('page'), false)
  await page.goBack()
  await found(13)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await input.fill(keyword + ' 不匹配')
  await input.press('Enter')
  await page.getByText('没有匹配的公开章评', { exact: true }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole('link', { name: '清空搜索', exact: true }).click()
  await page.waitForURL(url => !url.searchParams.has('q') && url.searchParams.get('topic') === '推书')
  await page.getByRole('link', { name: '清空搜索', exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await input.inputValue(), '')
  await page.goto('/circle?q=' + 'a'.repeat(101))
  await page.getByText(/搜索词最多 100 字/).waitFor()
  assert.deepEqual(errors, [])
  console.log('广场检索通过，已核对公开范围、话题交集、保留字符、翻页和返回、SSR 与窄屏')
} finally {
  await browser.close()
}
