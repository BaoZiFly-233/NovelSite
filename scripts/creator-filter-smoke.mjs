import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:[1-9]\d{0,4}\/?$/.test(target), '仅允许本机回环预览地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
assert.equal(marker.status, 200, '缺少隔离预览标记')
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用隔离样例库')

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  await context.routeWebSocket(/.*/, socket => socket.close())
  const session = await context.request.post('/api/v1/auth/demo', {
    data: { handle: 'u_a1' }, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
  })
  assert.equal(session.status(), 200, '样例作者登录失败')
  const { data: { user } } = await session.json()
  assert.ok(user.id && user.role === 'author', '需要已拥有小说的隔离样例作者')

  const page = await context.newPage()
  const works = page.getByRole('region', { name: '我的作品列表' })
  const input = works.getByRole('searchbox', { name: '搜索我的作品' })
  const rows = works.locator('[data-book-card]')
  /** @param {string} name */
  const button = name => works.getByRole('button', { name, exact: true })
  /** @param {string} name */
  const tab = name => page.getByRole('tab', { name, exact: true })
  const status = works.getByRole('combobox', { name: '连载状态' })
  /** @param {string[]} ids */
  const check = async (ids, prefix = '找到') => {
    await works.getByText(`${prefix} ${ids.length} 部作品`, { exact: true }).waitFor()
    assert.deepEqual(await rows.locator('[data-book-id]').evaluateAll(nodes => nodes.map(el => el.dataset.bookId)), ids)
  }
  /** @param {URL} url */
  const isBooks = url => url.origin === base && url.pathname === '/api/v1/creator/books'
  const probe = randomUUID()
  let leaked = false
  let loads = 0
  let errors = 0
  page.on('pageerror', () => { errors++ })
  page.on('console', message => { if (message.text().includes(probe)) leaked = true })
  page.on('request', request => {
    if (isBooks(new URL(request.url()))) loads++
    if (request.url().includes(probe) || request.postData()?.includes(probe)) leaked = true
  })

  const [response] = await Promise.all([
    page.waitForResponse(res => isBooks(new URL(res.url()))),
    page.goto('/studio?tab=works'),
  ])
  assert.equal(response.status(), 200)
  assert.equal(page.url(), base + '/creator?tab=works')
  /** @type {{ data: import('../src/types/index.ts').Book[] }} */
  const { data: books } = await response.json()
  assert.ok(books.every(book => book.authorId === user.id))
  const novel = books.find(book => book.format !== 'comic')
  assert.ok(novel, '样例作者需要至少一部小说')
  const original = books.map(book => book.id)
  await check(original, '共')

  // 只替换一次当前作者的列表响应，保留真实小说供卷章、投稿和写作入口使用。
  const sample = { ...novel, coverUrl: null, coverThumbUrl: null, category: '雾港奇谭', tags: ['潮汐航图'] }
  const fixtures = [
    { ...sample, id: 'comic-a', title: '北岸%_A', format: 'comic', status: 'serial' },
    { ...sample, id: 'illustrated', title: '北岸图鉴', format: 'illustrated', status: 'done', tags: [] },
    { ...sample, id: 'legacy', title: '旧时沉钟', format: undefined, status: 'serial' },
    { ...sample, id: 'comic-b', title: '北岸终章', format: 'comic', status: 'done', category: '科幻' },
    novel,
  ]
  const all = fixtures.map(book => book.id)
  const url = base + '/creator?book=' + encodeURIComponent(novel.id)
  await page.route(isBooks, route => route.fulfill({ json: { data: fixtures } }), { times: 1 })
  await page.goto(url)
  await check(all, '共')
  const initialLoads = loads
  await input.fill('  %_a  ')
  await check(['comic-a'])
  await input.fill('雾港奇谭')
  await check(['comic-a', 'illustrated', 'legacy'])
  await input.fill('  雾港奇谭   潮汐航图  ')
  await check(['comic-a', 'legacy'])
  await button('小说').press('Space')
  await check(['legacy'])
  await button('清空搜索').press('Enter')
  await check(['illustrated', 'legacy', novel.id])
  assert.ok(await input.evaluate(el => document.activeElement === el))
  assert.equal(await button('小说').getAttribute('aria-pressed'), 'true')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await input.fill('北岸')
  await button('漫画').click()
  await check(['comic-a', 'comic-b'])
  await status.click()
  await page.getByRole('option', { name: '已完结', exact: true }).click()
  await check(['comic-b'])
  await rows.getByRole('button', { name: '上传漫画' }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.match(await works.getByRole('group', { name: '作品形式' }).ariaSnapshot(), /button "漫画" \[pressed\]/)
  await input.fill('雾港奇谭')
  await check([])
  await button('清空搜索').press('Enter')
  await check(['comic-b'])
  await input.fill(probe)
  await input.press('Enter')
  await check([])
  await works.getByText('没有匹配的作品', { exact: true }).waitFor()
  assert.equal(page.url(), url)
  assert.ok(await page.evaluate(term => [localStorage, sessionStorage, history.state].every(
    value => !JSON.stringify(value).includes(term)), probe))
  await button('重置筛选').press('Enter')
  await check(all, '共')
  assert.ok(await input.evaluate(el => document.activeElement === el))
  assert.equal(await input.inputValue(), '')
  assert.equal(await button('全部').getAttribute('aria-pressed'), 'true')
  assert.equal(await status.innerText(), '全部状态')
  assert.equal(loads, initialLoads)

  await page.setViewportSize({ width: 1440, height: 900 })
  await button('漫画').click()
  await check(['comic-a', 'comic-b'])
  for (const [name, label] of [['投稿记录', '查看作品投稿'], ['卷章管理', '卷章所属作品']]) {
    await tab(name).click()
    const select = page.getByRole('combobox', { name: label })
    assert.equal(await select.inputValue(), novel.id)
    assert.deepEqual(await select.locator('option').evaluateAll(nodes => nodes.map(el => el.getAttribute('value'))), all)
  }
  await tab('数据看板').click()
  assert.equal(await page.getByText('作品数', { exact: true }).locator('../..').locator('p').innerText(), String(all.length))
  await tab('我的作品').click()
  await button('全部').click()
  await input.fill(novel.title)
  await check([novel.id])
  await rows.getByRole('button', { name: '收录资料' }).waitFor()
  assert.equal(await rows.getByRole('link', { name: '查看书页' }).getAttribute('href'), '/book/' + novel.id)
  await rows.getByRole('button', { name: '写章节' }).press('Enter')
  await page.getByRole('link', { name: '专注写作' }).waitFor()
  assert.equal(page.url(), base + '/creator?tab=write&book=' + encodeURIComponent(novel.id))
  await page.getByRole('combobox', { name: '作品', exact: true }).click()
  await page.getByRole('option', { name: '北岸图鉴' }).waitFor()
  const options = page.locator('[data-panel-select]').getByRole('option')
  assert.deepEqual(await options.allTextContents(), fixtures.map(book => book.title))
  await page.keyboard.press('Escape')

  await page.route(isBooks, route => route.fulfill({ json: { data: [] } }), { times: 1 })
  await page.goto('/creator')
  await page.getByText('还没有作品', { exact: true }).waitFor()
  assert.equal(await works.count(), 0)
  await page.reload()
  await check(original, '共')
  await input.fill(probe)
  await check([])
  await page.locator('[aria-label="账号菜单"]').first().click()
  const [logout] = await Promise.all([
    page.waitForResponse(res => res.url() === base + '/api/v1/auth/logout'),
    page.getByRole('menuitem', { name: '退出登录' }).click(),
  ])
  assert.equal(logout.status(), 200)
  await page.waitForURL(base + '/')
  await works.waitFor({ state: 'detached' })
  await page.goto('/creator')
  await page.getByRole('heading', { name: /申请作者认证/ }).waitFor()
  assert.equal(await works.count(), 0)
  assert.equal(leaked, false, '搜索词出现在请求或控制台中')
  assert.equal(errors, 0, '创作中心出现浏览器脚本错误')
  console.log('创作中心检索、组合筛选与顺序、窄屏键盘操作、旧链接、完整作品列表、空状态和退出清理通过')
} finally {
  await browser.close()
}
