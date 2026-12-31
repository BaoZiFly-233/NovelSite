import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:\d+\/?$/.test(target), '仅允许本机隔离预览地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(marker.ok && preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

async function api(context, path, data) {
  const response = await context.request.fetch('/api/v1/' + path, {
    method: data ? 'POST' : 'GET', data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
  })
  assert.equal(response.status(), 200, path)
  return (await response.json()).data
}

async function reader(browser) {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const suffix = randomUUID().slice(0, 8)
  const account = { handle: 'nt_' + suffix, name: '通知测试' + suffix, password: randomUUID() }
  await api(context, 'auth/register', account)
  return {
    context, account,
    inbox: () => api(context, 'notifications/inbox?pageSize=100'),
    send: (title, content) => api(context, 'notifications/test', { title, content }),
  }
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const first = await reader(browser)
  const second = await reader(browser)
  const initial = await first.inbox()
  const term = '潮汐%_ab'
  const foreign = await second.send('另一位读者', term)
  const other = await first.send('潮汐XXAB', '不应命中通配符')
  const oldest = await first.send('最早的通知', '首条正文 潮汐%_AB')
  const matches = []
  for (let i = 1; i <= 20; i++) matches.push(await first.send('潮汐%_AB ' + i, '测试正文'))
  const total = initial.total + 22
  const page = await first.context.newPage()
  const list = page.locator('.notice-center')
  const rows = list.locator('[data-notice-id]')
  const row = item => list.locator(`[data-notice-id="${item.id}"]`)
  const input = list.getByRole('searchbox', { name: '搜索通知' })
  const button = name => list.getByRole('button', { name, exact: true })
  const text = name => list.getByText(name, { exact: true }).waitFor()
  const unread = list.getByRole('switch', { name: '只看未读' })
  const path = '/api/v1/notifications/'
  const isSearch = url => url.pathname === path + 'inbox/search'
  const isCounts = url => url.pathname === path + 'counts'
  const errors = []
  let searches = 0
  let countRequests = 0
  let batches = 0
  // 只在反向时序用例中暂扣真实通知事件，连接和其余事件照常处理。
  await page.addInitScript(() => {
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args)
        this.addEventListener('notification', event => {
          if (!window.heldNotices) return
          event.stopImmediatePropagation()
          window.heldNotices.push(() => this.dispatchEvent(new MessageEvent('notification', { data: event.data })))
        })
      }
    }
  })
  page.on('pageerror', error => errors.push(error.name))
  page.on('console', msg => { if (msg.text().toLowerCase().includes(term)) errors.push('搜索词进入日志') })
  page.on('request', req => {
    const url = new URL(req.url())
    if (isSearch(url)) searches++
    if (isCounts(url)) {
      countRequests++
      if (req.method() !== 'GET' || url.search) errors.push('未读计数请求不应携带检索范围')
    }
    if (url.pathname === path + 'batch') batches++
    if (url.pathname.startsWith(path + 'inbox') || url.pathname === path + 'batch') {
      const allowed = ['page', 'pageSize', 'type', 'unread', 'through']
      if ([...url.searchParams.keys()].some(key => !allowed.includes(key))) errors.push('通知请求含多余 URL 参数')
      if (isSearch(url) ? req.method() !== 'POST' : url.pathname === path + 'inbox' && req.method() !== 'GET') errors.push('检索方法错误')
    }
    if (url.pathname === path + 'read' || url.pathname === path + 'read-all') errors.push('触发了全局操作')
  })

  async function result(q, action, expected, index = 1) {
    const [response] = await Promise.all([
      page.waitForResponse(res => isSearch(new URL(res.url())) && res.request().postDataJSON().q === q),
      action(),
    ])
    assert.equal(response.status(), 200)
    assert.deepEqual(response.request().postDataJSON(), { q })
    assert.match(response.headers()['cache-control'] ?? '', /no-store/)
    const params = new URL(response.url()).searchParams
    assert.equal(params.get('page'), String(index))
    const { data } = await response.json()
    assert.equal(data.total, expected)
    await text(`找到 ${expected} 条通知`)
    assert.equal(await rows.count(), data.items.length)
    return { data, params }
  }
  const search = (q, expected) => result(q, () => input.fill(q), expected)
  async function batch(action, changed) {
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === path + 'batch'),
      action(),
    ])
    assert.equal(response.status(), 200)
    assert.equal((await response.json()).data.changed, changed)
    await list.locator('.notice-selection').waitFor({ state: 'detached' })
    return response.request().postDataJSON()
  }
  async function holdResponse(match, start, q) {
    const pending = Promise.withResolvers()
    await page.route(match, route => pending.resolve(route), { times: 1 })
    const [request] = await Promise.all([
      page.waitForRequest(req => match(new URL(req.url()))),
      start(),
    ])
    if (q !== undefined) assert.deepEqual(request.postDataJSON(), { q })
    const route = await pending.promise
    const response = await route.fetch({ maxRedirects: 0 })
    assert.equal(response.status(), 200)
    return async (fail = false) => {
      await route.fulfill(fail ? { status: 503, json: {} } : { response })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }
  }
  const holdSearch = q => holdResponse(isSearch, () => input.fill(q), q)

  await page.goto('/notifications')
  await text(`共 ${total} 条通知`)
  assert.equal(await input.getAttribute('maxlength'), '100')
  await input.focus()
  await input.dispatchEvent('compositionstart')
  await input.fill('chaoxi')
  await text('输入中…')
  // 超过防抖间隔也不提交尚未选定的拼音。
  await page.waitForTimeout(350)
  assert.equal(searches, 0)
  assert.equal(await rows.count(), 0)
  await input.fill('  ' + term + '  ')
  await result(term, () => input.dispatchEvent('compositionend'), 21)
  assert.equal(searches, 1)
  assert.equal(await rows.count(), 20)
  assert.equal(await row(other).count(), 0)
  await result(term, () => button('下一页').press('Enter'), 21, 2)
  await row(oldest).waitFor()
  assert.ok(await list.locator('.notice-query [role=status]').evaluate(el => document.activeElement === el))
  await button('选择').click()
  await row(oldest).getByRole('checkbox').check()
  await search('不存在的通知', 0)
  await text('没有匹配的通知')
  assert.equal(await button('取消选择').count(), 0)
  assert.ok(await button('匹配项已读').isDisabled())
  await button('更多通知操作').click()
  await page.getByRole('menuitem', { name: '刷新通知' }).waitFor()
  assert.equal(await page.getByRole('menuitem', { name: '清除已读' }).count(), 0)
  await page.keyboard.press('Escape')
  await button('清空搜索').press('Enter')
  await text(`共 ${total} 条通知`)
  assert.ok(await input.evaluate(el => document.activeElement === el))

  await page.route(isSearch, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await input.fill('首条正文')
  await list.getByRole('alert').filter({ hasText: '通知加载失败' }).waitFor()
  await result('首条正文', () => button('重试').click(), 1)
  const releaseOld = await holdSearch(term)
  await search('最早的通知', 1)
  await releaseOld()
  await row(oldest).waitFor()
  assert.equal(await rows.count(), 1)
  const releaseFailure = await holdSearch(term)
  await search('首条正文', 1)
  await releaseFailure(true)
  await row(oldest).waitFor()
  assert.equal(await list.getByRole('alert').count(), 0)

  const readOne = await batch(() => button('匹配项已读').click(), 1)
  assert.equal(readOne.search.q, '首条正文')
  assert.ok(readOne.search.selection && !('selection' in readOne) && !('ids' in readOne))
  await row(oldest).locator('button').waitFor()
  await list.locator(`[data-notice-id="${oldest.id}"]:not([data-unread])`).waitFor()
  await button('选择').click()
  await row(oldest).getByRole('checkbox').check()
  const manual = await batch(() => button('标为未读').click(), 1)
  assert.deepEqual(manual, { action: 'unread', search: { ids: [oldest.id], q: '首条正文' } })
  await search(term, 21)
  await button('选择').click()
  await button('跨页全选 21 条').click()
  await result(term, () => list.getByRole('tab', { name: /互动/ }).click(), 0)
  assert.equal(await button('取消选择').count(), 0)
  await result(term, () => list.getByRole('tab', { name: /系统/ }).click(), 21)
  await result(term, () => button('系统').click(), 21)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const snapshot = await result(term, () => unread.press('Space'), 21)
  assert.equal(snapshot.params.get('type'), 'system')
  assert.equal(snapshot.params.get('unread'), '1')
  assert.equal(snapshot.data.counts.all, initial.counts.all + 22)
  assert.match(await list.locator('.notice-tools').ariaSnapshot(), /searchbox "搜索通知"/)
  async function selectAcross(total, snapshot) {
    await button('选择').click()
    await button(`跨页全选 ${total} 条`).click()
    const next = await result(term, () => button('下一页').click(), total, 2)
    assert.equal(next.params.get('through'), String(snapshot.through))
    await row(oldest).getByRole('checkbox').uncheck()
    await text(`已选 ${total - 1} 条`)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await selectAcross(21, snapshot.data)
  const arriving = await first.send('选择时到达', '潮汐%_Ab')
  await text(`共 ${initial.counts.all + 23} 条未读`)
  const back = await result(term, () => button('上一页').click(), 21)
  assert.equal(back.params.get('through'), String(snapshot.data.through))
  assert.equal(await row(arriving).count(), 0)
  const read = await batch(() => button('已读').click(), 20)
  assert.deepEqual(read, { action: 'read', search: { q: term, selection: {
    through: snapshot.data.through, unreadVersion: snapshot.data.unreadVersion, unread: true, type: 'system', except: [oldest.id],
  } } })
  await text('找到 2 条通知')
  await row(arriving).waitFor()
  await row(oldest).waitFor()
  const afterRead = await first.inbox()
  assert.deepEqual(afterRead.items.filter(item => item.read).map(item => item.id).sort(), matches.map(item => item.id).sort())

  const all = await result(term, () => unread.press('Space'), 22)
  await selectAcross(22, all.data)
  await button('删除').click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByText('将永久删除搜索结果中所选的 21 条通知。').waitFor()
  const latest = await first.send('确认时到达', term)
  await text(`共 ${afterRead.counts.all + 1} 条未读`)
  const deleted = await batch(() => dialog.getByRole('button', { name: '确认删除' }).click(), 21)
  assert.deepEqual(deleted, { action: 'delete', search: { q: term, selection: {
    through: all.data.through, unreadVersion: all.data.unreadVersion, unread: false, type: 'system', except: [oldest.id],
  } } })
  await text('找到 2 条通知')
  await row(oldest).waitFor()
  await row(latest).waitFor()
  const remaining = await first.inbox()
  assert.deepEqual(remaining.items.map(item => item.id), [latest, oldest, other, ...initial.items].map(item => item.id))
  assert.equal(remaining.counts.all, initial.counts.all + 3)
  assert.equal((await second.inbox()).items.find(item => item.id === foreign.id)?.read, false)
  assert.equal(batches, 4)
  assert.equal(page.url(), base + '/notifications')
  assert.ok(await page.evaluate(term => [localStorage, sessionStorage].every(store => !JSON.stringify(store).toLowerCase().includes(term)), term))

  await page.setViewportSize({ width: 1440, height: 900 })
  // 暂扣服务端已生成的响应。真实 SSE 不命中搜索，不能回滚全局和分类计数或重查列表。
  const rangeTerm = '选区复核'
  async function expectCounts(delta) {
    await text(`共 ${remaining.counts.all + delta} 条未读`)
    for (const [name, key] of [[/全部/, 'all'], [/系统/, 'service']]) {
      await list.getByRole('tab', { name }).getByText(String(remaining.counts[key] + delta), { exact: true }).waitFor()
    }
  }
  async function holdAfterArrival(q, title, delta) {
    const before = searches
    const release = await holdSearch(q)
    const item = await first.send(title, '检索期间到达')
    await expectCounts(delta)
    const releaseCounts = await holdResponse(isCounts, release)
    await text('找到 1 条通知')
    await expectCounts(delta)
    assert.equal(await list.locator('.notice-arrival').count(), 0)
    assert.equal(searches, before + 1)
    return { item, releaseCounts }
  }
  const raced = await holdAfterArrival('最早的通知', rangeTerm + ' A', 1)
  await row(oldest).waitFor()
  await first.send(rangeTerm + ' B', '补查期间到达')
  await expectCounts(2)
  const [retry] = await Promise.all([
    page.waitForRequest(req => isCounts(new URL(req.url()))),
    raced.releaseCounts(),
  ])
  const fresh = await retry.response()
  assert.equal(fresh?.status(), 200)
  assert.equal((await fresh.json()).data.byType.service, remaining.counts.service + 2)
  await expectCounts(2)

  const { item: excluded, releaseCounts: failCounts } = await holdAfterArrival('确认时到达', rangeTerm + ' C', 3)
  await failCounts(true)
  await row(latest).waitFor()
  assert.equal(await list.getByRole('alert').count(), 0)
  await expectCounts(3)

  const switched = await holdAfterArrival('首条正文', '切换前到达', 4)
  await api(first.context, 'notifications/batch', { action: 'read', ids: [switched.item.id] })
  await search(term, 2)
  await expectCounts(3)
  await switched.releaseCounts()
  await expectCounts(3)

  // 搜索先计入两条不匹配的通知，随后才送达 SSE。合并补查，保留当前结果和选择。
  await page.evaluate(() => { window.heldNotices = [] })
  await first.send('延迟送达 A', '未命中查询')
  await first.send('延迟送达 B', '未命中查询')
  await page.waitForFunction(() => window.heldNotices.length === 2)
  const ahead = await search('最早的通知', 1)
  assert.equal(ahead.data.counts.all, remaining.counts.all + 5)
  await expectCounts(5)
  await button('选择').click()
  await row(oldest).getByRole('checkbox').check()
  const beforeCounts = countRequests
  const beforeSearches = searches
  const releaseDelayed = await holdResponse(isCounts, () => page.evaluate(() => {
    const held = window.heldNotices
    delete window.heldNotices
    for (const deliver of held) deliver()
  }))
  await expectCounts(5)
  const [recount] = await Promise.all([
    page.waitForResponse(res => isCounts(new URL(res.url()))),
    releaseDelayed(),
  ])
  assert.equal(recount.status(), 200)
  assert.equal((await recount.json()).data.byType.all, remaining.counts.all + 5)
  await expectCounts(5)
  await first.send('正常送达', '未命中查询')
  await expectCounts(6)
  await page.waitForTimeout(450)
  assert.equal(countRequests, beforeCounts + 1)
  assert.equal(searches, beforeSearches)
  await text('已选 1 条')
  assert.ok(await row(oldest).getByRole('checkbox').isChecked())
  await button('取消选择').click()
  assert.equal(await list.locator('.notice-arrival').count(), 0)
  await search(term, 2)
  const beforePeer = await first.inbox()

  // 另一标签页修改收件箱后，打开中的删除确认不能沿用旧范围。
  const peer = await first.context.newPage()
  await peer.goto('/notifications')
  const peerList = peer.locator('.notice-center')
  await peerList.getByRole('button', { name: '选择', exact: true }).click()
  await peerList.locator(`[data-notice-id="${latest.id}"]`).getByRole('checkbox').check()
  await button('选择').click()
  await row(oldest).getByRole('checkbox').check()
  await button('删除').click()
  await dialog.waitFor()
  const [plain, refreshed] = await Promise.all([
    peer.waitForResponse(res => new URL(res.url()).pathname === path + 'batch'),
    page.waitForResponse(res => isSearch(new URL(res.url()))),
    peerList.getByRole('button', { name: '已读', exact: true }).click(),
  ])
  assert.deepEqual(plain.request().postDataJSON(), { action: 'read', ids: [latest.id] })
  assert.equal(refreshed.status(), 200)
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await page.getByText('通知范围已变化，请重新选择', { exact: true }).waitFor()
  assert.equal(batches, 4)
  assert.equal((await first.inbox()).total, beforePeer.total)
  await input.press('Escape')
  await text(`共 ${beforePeer.total} 条通知`)
  assert.equal(await input.inputValue(), '')

  async function selectExcept(total, item) {
    await button('选择').click()
    await button(`跨页全选 ${total} 条`).click()
    await row(item).getByRole('checkbox').uncheck()
    await text(`已选 ${total - 1} 条`)
  }
  async function changeInPeer(action, snapshot) {
    await peerList.getByRole('button', { name: '选择', exact: true }).click()
    await peerList.locator(`[data-notice-id="${excluded.id}"]`).getByRole('checkbox').check()
    const changed = await result(rangeTerm, async () => {
      await peerList.getByRole('button', { name: action, exact: true }).click()
      if (action === '删除') await peer.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    }, 2)
    assert.equal(changed.params.get('through'), String(snapshot.through))
    assert.equal(changed.data.through, snapshot.through)
    await list.locator('.notice-selection').waitFor({ state: 'detached' })
    await page.getByText(action === '删除' ? '通知范围已变化，请重新选择' : '未读范围已变化，请重新选择', { exact: true }).last().waitFor()
    assert.equal(batches, 4)
    return changed.data
  }
  // 同一上限和未读版本下，排除项 C 被移出未读范围或删除，旧排除项必须失效。
  await search(rangeTerm, 3)
  const unreadRange = await result(rangeTerm, () => unread.click(), 3)
  await selectExcept(3, excluded)
  const withoutC = await changeInPeer('已读', unreadRange.data)
  assert.equal(withoutC.unreadVersion, unreadRange.data.unreadVersion)
  assert.equal(await row(excluded).count(), 0)

  // 两次写入合并为一次刷新，未读结果由 A、B 换成 B、C，条数相同也要让旧选择失效。
  await selectExcept(2, raced.item)
  await api(first.context, 'notifications/batch', { action: 'read', ids: [raced.item.id] })
  const replaced = await changeInPeer('标为未读', withoutC)
  assert.ok(replaced.unreadVersion > withoutC.unreadVersion)
  await row(excluded).waitFor()
  assert.equal(await row(raced.item).count(), 0)

  const fullRange = await result(rangeTerm, () => unread.click(), 3)
  await selectExcept(3, excluded)
  const reduced = await changeInPeer('删除', fullRange.data)
  assert.equal(reduced.unreadVersion, fullRange.data.unreadVersion)
  assert.equal(await row(excluded).count(), 0)
  await button('选择').click()
  await button('跨页全选 2 条').click()
  await button('删除').click()
  await dialog.getByText('将永久删除搜索结果中所选的 2 条通知。').waitFor()
  const reselected = await batch(() => dialog.getByRole('button', { name: '确认删除' }).click(), 2)
  assert.deepEqual(reselected.search.selection.except, [])
  await text('找到 0 条通知')

  const releaseLogout = await holdSearch(term)
  await peer.locator('[aria-label="账号菜单"]').first().click()
  await peer.getByRole('menuitem', { name: '退出登录' }).click()
  await list.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.locator('#login-name').fill(second.account.handle)
  await page.locator('#login-password').fill(second.account.password)
  await page.locator('#login-password').press('Enter')
  await row(foreign).waitFor()
  await releaseLogout()
  assert.equal(await input.inputValue(), '')
  assert.equal(await row(oldest).count(), 0)
  assert.equal(await row(foreign).count(), 1)
  assert.deepEqual(errors, [])
  console.log('通知标题和正文检索、输入法、窄屏键盘、乱序重试、跨页排除失效、SSE 计数同步与切换账号通过')
} finally {
  await browser.close()
}
