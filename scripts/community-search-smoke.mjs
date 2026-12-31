import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium, request } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const get = (path, headers) => fetch(base + path, { headers, redirect: 'error', signal: AbortSignal.timeout(5000) })
const marker = await get('/__isolated_preview')
assert.equal(marker.status, 200)
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
// 建书单的读者和浏览列表的游客分开，避免把登录态带入公开首屏。
const reader = await request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0 })
const created = []
async function write(path, data, method = 'POST') {
  const response = await reader.fetch('/api/v1/' + path, { method, data })
  assert.equal(response.status(), 200, path)
  return response
}
async function lists(params) {
  const response = await get('/api/v1/booklists?' + new URLSearchParams({ ...params, pageSize: '20' }))
  assert.equal(response.status, 200)
  return response.json()
}

try {
  const suffix = randomUUID().slice(0, 8)
  const query = '雾港  ' + suffix
  const special = '星河  +&sort=hot&list=other#书单?%_\\/' + suffix
  const tag = '标签' + suffix
  await write('auth/register', { handle: 'cs_' + suffix, name: '选书测试' + suffix, password: randomUUID() })
  for (let i = 0; i < 21; i++) {
    const description = i === 0 ? special + ' ' + 'a'.repeat(128) : i === 1 ? special.replace('%_', '任意') : '夜读选集'
    const response = await write('booklists', { title: `${query} · ${i + 1}`, description, tags: [tag] })
    created.push((await response.json()).data.id)
  }
  await write(`booklists/${created[0]}/save`, {})
  const start = new URLSearchParams({ q: query, sort: 'new', page: '2' })
  const last = await lists(Object.fromEntries(start))
  assert.equal(last.meta.total, 21)
  assert.equal(last.data.length, 1)
  const single = last.data[0]

  // 隔离代理统一覆写 Cache-Control，仍可核对匿名 ETag、条件请求和带会话的响应。
  const dataPath = '/community.data?' + start
  const data = await get(dataPath)
  assert.equal(data.status, 200)
  const etag = data.headers.get('etag')
  assert.ok(etag)
  assert.match(data.headers.get('vary') ?? '', /Cookie/i)
  assert.ok((await data.text()).includes(single.id))
  assert.equal((await get(dataPath, { 'if-none-match': etag })).status, 304)
  const other = await get('/community.data?' + new URLSearchParams({ q: tag }), { 'if-none-match': etag })
  assert.equal(other.status, 200)
  assert.ok(!(await other.text()).includes(single.id))
  const signedIn = await reader.get(dataPath)
  assert.equal(signedIn.status(), 200)
  assert.equal(signedIn.headers().etag, undefined)

  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const input = page.getByRole('searchbox', { name: '搜索书单标题或简介' })
  const clear = page.getByRole('button', { name: '清空搜索', exact: true })
  const link = name => page.getByRole('link', { name, exact: true })
  const cards = page.locator('main [id^="list-"]')
  const ids = () => cards.evaluateAll(nodes => nodes.map(node => node.id.slice(5)))
  const check = async (q, sort, number = 1, expectedInput = q) => {
    const params = { ...(q && { q }), sort, ...(number > 1 && { page: String(number) }) }
    await page.waitForURL(url => url.pathname === '/community' && !url.hash &&
      Object.entries(params).every(([key, value]) => url.searchParams.get(key) === value) &&
      url.searchParams.size === Object.keys(params).length)
    const { data } = await lists(params)
    await page.waitForFunction(value => document.querySelector('main input[name="q"]')?.value === value, expectedInput)
    assert.equal(await input.inputValue(), expectedInput)
    assert.equal(await link({ new: '最新', saves: '收藏最多', hot: '热门' }[sort]).getAttribute('aria-current'), 'page')
    assert.deepEqual(await ids(), data.map(list => list.id))
  }
  const submit = async q => {
    await input.fill(q)
    await input.press('Enter')
  }
  const detail = async id => {
    await page.waitForURL(url => url.searchParams.get('list') === id && url.hash === '#list-' + id)
    await input.waitFor({ state: 'detached' })
    assert.deepEqual(await ids(), [id])
    assert.equal(await page.getByRole('navigation', { name: '书单翻页' }).count(), 0)
  }

  const response = await page.goto('/community?' + start)
  assert.equal(response.status(), 200)
  const html = await response.text()
  assert.deepEqual([...html.matchAll(/id="list-([\w-]+)"/g)].map(match => match[1]), [single.id])
  assert.ok(html.includes('aria-label="搜索书单标题或简介"') && html.includes(`value="${query}"`))
  await page.waitForSelector('html[data-hydrated="true"]')
  await check(query, 'new', 2)
  await link('上一页').press('Enter')
  await check(query, 'new')
  await link('下一页').click()
  await check(query, 'new', 2)
  await link(single.title).press('Enter')
  await detail(single.id)
  await page.goBack()
  await check(query, 'new', 2)
  await page.goForward()
  await detail(single.id)
  await page.reload()
  await page.waitForSelector('html[data-hydrated="true"]')
  await link('← 返回搜索结果').click()
  await check(query, 'new', 2)
  await link('收藏最多').click()
  await check(query, 'saves')
  assert.equal((await ids())[0], created[0])
  await link('下一页').click()
  await check(query, 'saves', 2)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await submit('  ' + special + '  ')
  await check(special, 'saves')
  assert.deepEqual(await ids(), [created[0]], '只按简介中的字面内容匹配')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await submit(tag)
  await check(tag, 'saves')
  await page.getByRole('status').filter({ hasText: '没有匹配的书单' }).waitFor()
  assert.deepEqual(await ids(), [], '标签不属于关键词搜索范围')
  await clear.press('Enter')
  await check('', 'saves')
  assert.ok(await input.evaluate(field => field === document.activeElement))
  await page.goBack()
  await check(tag, 'saves')
  await page.goBack()
  await check(special, 'saves')
  await submit('   ')
  await check('', 'saves')

  // 在无关键词的列表上暂扣首次搜索响应，清空时不能等它返回，也不能多写一条历史。
  const pending = Promise.withResolvers()
  const isSearch = url => url.origin === base && url.pathname === '/community.data' && url.searchParams.has('q')
  await page.route(isSearch, route => pending.resolve(route), { times: 1 })
  await input.dispatchEvent('compositionstart')
  await input.fill('xinghe')
  await input.press('Enter')
  await input.dispatchEvent('compositionend')
  await Promise.all([
    page.waitForRequest(req => isSearch(new URL(req.url()))),
    submit(special),
  ])
  const route = await pending.promise
  const search = new URL(route.request().url()).searchParams
  assert.equal(search.get('q'), special, '输入法确认候选词时不能提前提交')
  assert.equal(search.get('sort'), 'saves')
  const delayed = await route.fetch({ maxRedirects: 0 })
  assert.equal(delayed.status(), 200)
  assert.ok((await delayed.text()).includes(created[0]), '迟到响应应包含对应的书单')
  const loading = page.getByRole('status').filter({ hasText: '正在加载书单' })
  try {
    await loading.waitFor({ state: 'attached' })
    await clear.click()
    await loading.waitFor({ state: 'detached' })
  } finally {
    await route.fulfill({ response: delayed })
  }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await check('', 'saves')
  assert.ok(await input.evaluate(field => field === document.activeElement))
  await page.goBack()
  await check(special, 'saves')
  await input.press('Escape')
  await check('', 'saves')

  // 首次搜索返回时只更新结果，继续输入的词仍可直接回车提交。
  const release = Promise.withResolvers()
  await page.route(isSearch, async route => {
    const response = await route.fetch({ maxRedirects: 0 })
    await release.promise
    await route.fulfill({ response })
  }, { times: 1 })
  try {
    await Promise.all([
      page.waitForRequest(req => isSearch(new URL(req.url()))),
      submit(special),
    ])
    await loading.waitFor({ state: 'attached' })
    await input.fill(query)
  } finally {
    release.resolve()
  }
  await loading.waitFor({ state: 'detached' })
  await check(special, 'saves', 1, query)
  assert.ok(await input.evaluate(field => field === document.activeElement))
  await page.keyboard.press('Enter')
  await check(query, 'saves')
  await page.goBack()
  await check(special, 'saves')
  await page.goForward()
  await check(query, 'saves')

  // 已在当前页的锚点只定位卡片。指向结果外的书单时，才按 ID 单独加载。
  const legacy = '/community?' + new URLSearchParams({ q: special, sort: 'new' }) + '#list-'
  await page.goto(legacy + created[0])
  await page.waitForSelector('html[data-hydrated="true"]')
  assert.equal(await input.inputValue(), special)
  assert.equal(new URL(page.url()).searchParams.has('list'), false)
  await link('热门').click()
  await check(special, 'hot')
  await input.fill(query)
  await page.getByRole('button', { name: '搜索书单', exact: true }).click()
  await check(query, 'hot')
  await page.goto(legacy + created[1])
  await detail(created[1])
  await link('← 返回搜索结果').press('Enter')
  await check(special, 'new')
  assert.deepEqual(errors, [])
  console.log('主题书单验证通过，已核对标题、简介、首屏缓存、排序翻页、详情返回、旧锚点、特殊字符、输入法、键盘清空与迟到响应。')
} finally {
  await browser.close()
  try {
    for (const id of created) await write('booklists/' + encodeURIComponent(id), undefined, 'DELETE')
  } finally {
    await reader.dispose()
  }
}
