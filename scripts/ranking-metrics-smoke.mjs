import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { formatCount } from '../src/lib/utils.ts'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
async function get(path) {
  const response = await fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(response.status, 200)
  return response.json()
}
const preview = await get('/__isolated_preview')
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

const labels = { hot: '人气榜', rise: '飙升榜', new: '新书榜', done: '完本榜', votes: '推荐票榜', likes: '点赞榜', views: '阅读榜' }
const units = { votes: '推荐票', likes: '点赞', views: '阅读' }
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
  const tab = type => page.getByRole('tab', { name: labels[type], exact: true })
  const links = page.locator('main section a[href^="/book/"]')
  async function check(type, category = '全部') {
    await page.waitForURL(url => url.pathname === '/ranking' && url.searchParams.get('type') === type &&
      (url.searchParams.get('category') ?? '全部') === category)
    await page.getByRole('tab', { name: labels[type], selected: true, exact: true }).waitFor()
    await page.getByRole('button', { name: category, pressed: true, exact: true }).waitFor()
    const params = new URLSearchParams({ type, category, limit: '20' })
    const { data } = await get('/api/v1/rankings?' + params)
    assert.deepEqual(await links.evaluateAll(items => items.map(item => item.pathname)), data.map(book => '/book/' + book.id))
    const metrics = page.locator('main section data[value]')
    if (units[type]) {
      if (category === '全部') assert.ok(data.length > 3)
      assert.ok(data.length > 0)
      const shown = await metrics.evaluateAll(items => items.map(item => [
        Number(item.value), item.textContent.trim(), item.offsetWidth > 0,
      ]))
      assert.deepEqual(shown, data.map(book => [book[type], formatCount(book[type]) + ' ' + units[type], true]))
    } else {
      assert.equal(await metrics.count(), 0)
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    return data
  }

  const response = await page.goto('/ranking?type=votes')
  assert.equal(response.status(), 200)
  const html = await response.text()
  await page.waitForSelector('html[data-hydrated="true"]')
  const votes = await check('votes')
  assert.ok(html.includes(`<data value="${votes[0].votes}"`), '服务端首屏缺少推荐票')
  const category = votes[0].category
  await page.getByRole('button', { name: category, exact: true }).click()
  await check('votes', category)
  await tab('likes').press('Enter')
  await check('likes', category)
  await page.goBack()
  await check('votes', category)
  await page.goForward()
  await check('likes', category)
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await check('likes')

  // 首个请求尚未完成时再选分类，两次选择都要生效。
  let release
  const held = new Promise(resolve => { release = resolve })
  const target = url => url.pathname === '/ranking.data' && url.searchParams.get('type') === 'votes'
  await page.route(target, async route => {
    await held
    await route.abort()
  }, { times: 1 })
  const started = page.waitForRequest(req => target(new URL(req.url())))
  await tab('votes').click()
  await started
  await page.getByRole('button', { name: category, exact: true }).click()
  release()
  await check('votes', category)

  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/ranking?type=views')
  await page.waitForSelector('html[data-hydrated="true"]')
  const views = await check('views')
  await page.waitForFunction(() => {
    const rect = document.querySelector('main [role="tab"][aria-selected="true"]')?.getBoundingClientRect()
    return rect && rect.left >= 0 && rect.right <= innerWidth
  })
  await links.first().click()
  await page.waitForURL(url => url.pathname === '/book/' + views[0].id)
  await page.goBack()
  await check('views')
  for (const type of ['votes', 'likes', 'hot', 'rise', 'new', 'done']) {
    await tab(type).click()
    await check(type)
  }
  assert.deepEqual(errors, [])
  console.log('已对照接口核验七榜顺序、三榜数值、分类切换、历史返回和窄屏直达。')
} finally {
  await browser.close()
}
