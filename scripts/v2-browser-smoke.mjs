import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

if (typeof globalThis.useTaskSpace !== 'function') {
  const base = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:5724')
  assert.match(base.hostname, /^127\.0\.0\.[12]$/)
  const spaceName = encodeURIComponent(process.env.SMOKE_TASK_NAME ?? 'NovelSite 阅读转场检查').replaceAll("'", '%27')
  const result = spawnSync('ego-browser', ['nodejs', '-e', `await (await import('${import.meta.url}')).smoke('${base.origin}',decodeURIComponent('${spaceName}'))`], { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

export async function smoke(base, name = process.env.SMOKE_TASK_NAME ?? 'NovelSite 阅读转场检查') {
  assert.equal((await (await fetch(base + '/__isolated_preview')).json()).isolated, true)
  const entry = (await listTaskSpaces()).find((space) => space.name === name)
  const task = entry ? await globalThis.useTaskSpace(name) : await createTaskSpace(name)
  const page = task.page('p1')
  const wait = (predicate, argument) => page.waitForFunction(predicate, argument, { timeout: 10_000 })
  const ready = () => wait(() => document.documentElement.dataset.hydrated === 'true')
  const text = (value) => wait((marker) => document.body?.innerText.includes(marker), value)
  const click = async (selector) => { await page.snapshot({ scope: 'full_page' }); await page.click(selector) }
  const button = (label) => click(`button:text-is("${label}") >> nth=0`)
  const visit = async (path) => { await page.goto(base + path); await ready() }
  await visit('/admin')
  await wait(() => document.querySelector('h2')?.textContent === '用户' || !document.querySelector('[aria-label="账号菜单"]'))
  if (await page.evaluate(() => !document.querySelector('[aria-label="账号菜单"]'))) {
    await text('请使用管理员账号登录')
    await button('登录')
    await page.snapshot()
    await page.fill('#login-name', 'admin')
    await page.fill('#login-password', 'demo1234')
    await click('form button[type="submit"]')
  }
  await wait(() => document.querySelector('h2')?.textContent === '用户')
  for (const section of ['用户', '内容审核', '举报', '推广申请', '推广位', '公告', '审计日志']) {
    await click(`loc=role:tab[name="${section}"]`)
    await wait(() => ![...document.querySelectorAll('[role="status"]')].some((element) => element.textContent.includes('正在加载')))
    assert.equal(await page.evaluate(() => document.querySelector('[role="alert"]')?.textContent ?? ''), '', section)
  }
  await click('loc=role:tab[name="公告"]')
  const announcement = 'v2 后台浏览器验证 ' + Date.now()
  await page.snapshot()
  await page.fill('[aria-label="新公告内容"]', announcement)
  await button('发布公告')
  await text(announcement)
  await wait((marker) => [...document.querySelectorAll('article h2')].some((heading) => heading.textContent === marker), announcement)
  await click('loc=role:tab[name="审计日志"]')
  await text('admin.announcement.create')
  console.log('管理后台八个模块、公告发布与审计日志通过')

  const existing = (await task.tabs()).find((tab) => tab.label !== 'p1' && tab.openedBy === 'agent')
  const second = existing ? task.page(existing.label) : await task.newPage()
  await second.goto(base + '/settings')
  await second.waitForFunction(() => document.documentElement.dataset.hydrated === 'true', undefined, { timeout: 10_000 })
  await visit('/settings')
  await click('.settings-layout :is(.m3e-navigation-drawer,.m3e-tabs__list) button:has-text("外观")')
  await click('loc=role:radio[name="深色"]')
  await second.waitForFunction(() => document.documentElement.classList.contains('dark'), undefined, { timeout: 10_000 })
  await click('loc=role:radio[name="浅色"]')
  await second.waitForFunction(() => !document.documentElement.classList.contains('dark'), undefined, { timeout: 10_000 })
  console.log('BroadcastChannel 跨标签主题同步通过')

  await second.goto(base + '/shelf')
  await second.waitForFunction(() => !!document.querySelector('[aria-label="账号菜单"]'), undefined, { timeout: 10_000 })
  await visit('/book/b1')
  await wait(() => [...document.querySelectorAll('button')].some((button) => ['已在书架', '加入书架'].includes(button.textContent)))
  if (await page.evaluate(() => [...document.querySelectorAll('button')].some((button) => button.textContent === '已在书架'))) {
    await button('已在书架')
    await text('加入书架')
    await second.waitForFunction(() => !document.querySelector('[data-cover-area="shelf"] a[href="/book/b1"]'), undefined, { timeout: 10_000 })
  }
  await button('加入书架')
  await text('已在书架')
  await second.waitForFunction(() => !!document.querySelector('[data-cover-area="shelf"] a[href="/book/b1"]'), undefined, { timeout: 10_000 })
  console.log('BroadcastChannel 跨标签书架同步通过')

  await visit('/read/b1/b1-c1?entry=start')
  await text('下一章')
  await wait(() => !!document.querySelector('article [data-para]'))
  const prefetch = '/api/v1/chapters/b1-c2?track=false'
  const readPastThreshold = async effectiveType => {
    await page.evaluate(network => {
      Object.defineProperty(navigator, 'connection', { configurable: true, value: { effectiveType: network, saveData: false } })
      scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) * .8, behavior: 'instant' })
    }, effectiveType)
    await wait(() => Number(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')) >= 70)
  }
  try {
    await readPastThreshold('3g')
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
    await wait(() => Number(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')) < 70)
    assert.equal(await page.evaluate(path => performance.getEntriesByType('resource').some(entry => entry.name.includes(path)), prefetch), false, '3G 不应自动下载下一章')
    await readPastThreshold('4g')
    await wait(path => performance.getEntriesByType('resource').some(entry => entry.name.includes(path)), prefetch)
  } finally {
    await page.evaluate(() => Reflect.deleteProperty(navigator, 'connection'))
  }
  await click('a:text-is("下一章") >> nth=0')
  await wait(() => location.pathname === '/read/b1/b1-c2' && !!document.querySelector('article [data-para]'))
  await wait(() => performance.getEntriesByType('resource').some((entry) => entry.name.endsWith('/chapters/b1-c2/view')))
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some((entry) => entry.name.includes('/read/b1/b1-c2.data'))), false)
  await second.waitForFunction(() => {
    const value = localStorage.getItem('zhiyuan-session-id')
    return !!value && !localStorage.getItem('zhiyuan-api-token') && !document.cookie.includes('novelsite-session=')
  }, undefined, { timeout: 10_000 })
  console.log('3G 跳过预取、4G 阅读至 70% 预取、缓存切章与阅读补报通过')
  await visit('/read/b1/b1-c2')
  await wait(async () => {
    const keys = await caches.keys()
    const pages = keys.find((key) => key.endsWith('-pages') && key.startsWith('novelsite-reader-'))
    return !!pages && !!await (await caches.open(pages)).match(location.href)
  })
  await page.cdp('Network.enable')
  await page.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  try {
    await page.reload()
    await ready()
    await wait(() => !!document.querySelector('article [data-para]'))
    assert.equal(await page.evaluate(() => location.pathname), '/read/b1/b1-c2')
  } finally {
    await page.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  }
  console.log('书架章节断网刷新与正文兜底通过')
  await page.goto(base + '/admin')
  await ready()
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.cdp('Emulation.clearDeviceMetricsOverride')
  await second.close()
  console.log('v2 browser smoke passed')
}
