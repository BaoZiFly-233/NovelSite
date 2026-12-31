import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
async function localJson(path) {
  const response = await fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(response.status, 200)
  return response.json()
}
const preview = await localJson('/__isolated_preview')
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

// 样例中这组标签按“任意”匹配 25 本，末页只有一本。保留重复参数和 URL 保留字符。
const filters = new URLSearchParams({ q: '。  。', sort: 'hot', category: '全部', format: 'novel', tagMode: 'any' })
for (const tag of ['群像', '单元剧', '轻松', '悬疑', '热血', '慢热', '推理', '治愈', '群像']) filters.append('tag', tag)
for (const tag of ['剑道', '太空', '测试+&?#%', '剑道']) filters.append('excludeTag', tag)
const { data, meta } = await localJson(`/api/v1/books?${filters}&pageSize=100`)
assert.equal(meta.total, 25, '隔离样例的匹配数发生变化')
const ids = data.map(book => book.id)
const first = `/browse?${filters}`
const second = `${first}&page=2`

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const errors = []
  async function open(javaScriptEnabled) {
    const context = await browser.newContext({ baseURL: base, javaScriptEnabled, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
    context.setDefaultTimeout(12_000)
    await context.route(url => url.origin !== base, route => route.abort())
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    const form = page.getByRole('form', { name: '书库跳页' })
    const input = form.getByRole('spinbutton', { name: '书库页码' })
    const submit = form.getByRole('button', { name: '跳转' })
    const nav = page.getByRole('navigation', { name: '分页', exact: true })
    const check = async (path, number) => {
      await page.waitForURL(base + path)
      await form.getByText(`第 ${number} 页，共 2 页`, { exact: true }).waitFor()
      assert.equal(await input.inputValue(), '')
      assert.equal(await nav.locator('a[aria-current="page"]').innerText(), String(number))
      const other = nav.getByRole('link', { name: number === 1 ? '2' : '1', exact: true })
      // 路由链接使用规范路径，原生表单则沿用访问时的尾斜杠。
      assert.equal(await other.getAttribute('href'), number === 1 ? second : first + '&page=1')
      const cards = page.locator('main [data-book-card] [data-book-id]')
      assert.deepEqual(await cards.evaluateAll(items => items.map(item => item.dataset.bookId)), number === 1 ? ids.slice(0, 24) : ids.slice(24))
    }
    return { page, input, submit, nav, check }
  }

  const ssr = await open(false)
  for (const pathname of ['/browse', '/browse/']) {
    const path = `${pathname}?${filters}`
    assert.equal((await ssr.page.goto(path + '&page=2')).status(), 200)
    await ssr.check(path + '&page=2', 2)
    await ssr.input.fill('1')
    await ssr.submit.click()
    await ssr.check(path + '&page=1', 1)
  }
  assert.equal((await ssr.page.goto(first + '&page=99')).status(), 200)
  const expired = ssr.page.getByRole('status').filter({ hasText: '页码超出范围' })
  await expired.getByText('当前筛选结果共 2 页。', { exact: true }).waitFor()
  assert.equal(await ssr.nav.count(), 0)
  await expired.getByRole('link', { name: '回到第一页' }).press('Enter')
  await ssr.check(first + '&page=1', 1)
  await ssr.page.context().close()

  const { page, input, submit, nav, check } = await open(true)
  const requests = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === '/browse.data') requests.push(url)
  })
  await page.goto(first)
  await page.waitForSelector('html[data-hydrated="true"]')
  await check(first, 1)
  for (const value of ['', '0', '-1', '3', '1.5', '2e0']) {
    await input.fill(value)
    await input.press('Enter')
    assert.equal(await input.evaluate(field => field.validationMessage), '请输入 1 至 2 之间的整数')
    assert.ok(await input.evaluate(field => field === document.activeElement))
    assert.equal(page.url(), base + first)
  }
  await input.fill('1')
  await input.press('Enter')
  await check(first, 1)
  assert.equal(requests.length, 0, '无效页码和当前页不应重新请求书库')

  await input.fill('2')
  await input.press('Enter')
  await check(second, 2)
  assert.ok(requests.some(url => url.searchParams.get('page') === '2'))
  await page.goBack()
  await check(first, 1)
  await page.goForward()
  await check(second, 2)
  await nav.getByRole('link', { name: '上一页' }).click()
  await check(first + '&page=1', 1)
  await nav.getByRole('link', { name: '下一页' }).click()
  await check(second, 2)

  await input.fill('1')
  await page.getByRole('combobox', { name: '作品排序' }).click()
  await page.getByRole('option', { name: '评分', exact: true }).click()
  const rating = new URLSearchParams(filters)
  rating.set('sort', 'rating')
  await page.waitForURL(`${base}/browse?${rating}`)
  assert.equal(await input.inputValue(), '')
  // 同样是第一页、共两页，切换筛选后也不能沿用刚才输入的页码。
  await input.fill('2')
  await page.getByRole('combobox', { name: '作品排序' }).click()
  await page.getByRole('option', { name: '人气', exact: true }).click()
  await check(first, 1)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.evaluate(() => localStorage.setItem('zhiyuan-ui', JSON.stringify({ state: { theme: 'system' }, version: 0 })))
  await page.reload()
  await page.waitForSelector('html.dark[data-hydrated="true"][data-motion="off"]')
  await input.fill('2')
  await submit.click()
  await check(second, 2)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.ok(await nav.evaluate(node => [...node.querySelectorAll('a, input:not([type=hidden]), button')].every(control => {
    const rect = control.getBoundingClientRect()
    return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth
  })))

  await page.getByRole('navigation', { name: '作品分类' }).getByRole('link', { name: /仙侠/ }).click()
  await page.waitForURL(url => url.searchParams.get('category') === '仙侠' && !url.searchParams.has('page'))
  assert.equal(await page.locator('main [data-book-card]').count(), 2)
  assert.equal(await nav.count(), 0)
  const search = page.getByRole('searchbox', { name: '在书库中搜索' })
  await search.fill('书库跳页无匹配样例')
  await search.press('Enter')
  await page.getByText('没有符合条件的作品', { exact: true }).waitFor()
  assert.equal(await nav.count(), 0)
  assert.deepEqual(errors, [])
  console.log('书库跳页验证通过，已核对无脚本提交与尾斜杠、越界恢复、输入校验、筛选与历史、分页链接、窄屏深色和单页空页。')
} finally {
  await browser.close()
}
