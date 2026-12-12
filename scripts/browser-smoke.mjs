import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

if (typeof globalThis.useTaskSpace !== 'function') {
  const base = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:5724')
  assert.equal(base.hostname, '127.0.0.1')
  const script = `await (await import('${import.meta.url}')).smoke('${base.origin}')`
  const result = spawnSync('ego-browser', ['nodejs', '-e', script], { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

export async function smoke(base) {
  assert.equal((await (await fetch(base + '/__isolated_preview')).json()).isolated, true)
  const name = 'NovelSite 阅读转场检查'
  const space = (await listTaskSpaces()).find((entry) => entry.name === name)
  const task = space ? await globalThis.useTaskSpace(name) : await createTaskSpace(name)
  const page = task.page('p1')
  const wait = (predicate, argument) => page.waitForFunction(predicate, argument, { timeout: 8000 })
  const ready = () => wait(() => document.documentElement.dataset.hydrated === 'true')
  async function visit(path) {
    await page.goto(base + path)
    await ready()
    assert.equal(await page.evaluate(() => location.origin), base)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path + ' 横向溢出')
  }
  const observe = () => page.snapshot({ scope: 'full_page' })
  const click = async (selector) => { await observe(); await page.click(selector) }
  const button = (text) => click(`button:text-is("${text}") >> nth=0`)
  const text = (value) => wait((marker) => document.body?.innerText.includes(marker), value)
  const motion = (mode) => wait((value) => document.documentElement.dataset.motion === value, mode)
  const media = (value) => page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] })
  const mobile = () => page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  const desktop = () => page.cdp('Emulation.clearDeviceMetricsOverride')
  const settings = async (label, mode) => {
    await visit('/settings')
    await click('loc=role:tab[name="外观"]')
    await text('界面动效')
    await click(`[aria-labelledby="motion-label"] [role="tab"]:text-is("${label}")`)
    await motion(mode)
    await page.reload()
    await ready()
    await motion(mode)
  }
  async function journey(mode, fallback = false) {
    await visit('/')
    await motion(mode)
    await page.evaluate(() => {
      window.transitions = []
      window.entries = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        if (this.matches('main,article')) window.entries.push([this.tagName, options.duration])
        return animate.call(this, frames, options)
      }
      if (!document.startViewTransition) return
      const transition = document.startViewTransition.bind(document)
      document.startViewTransition = (...args) => {
        const result = transition(...args)
        window.transitions.push(result.ready.then(() => true, () => false))
        return result
      }
    })
    await click('section a[href="/book/b1"]:has(h3) >> nth=0')
    await text('段评精选')
    await wait(() => !document.activeViewTransition)
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-book-id="b1"]')).viewTransitionName), 'book-cover')
    await click('a[href="/read/b1/b1-c1"] >> nth=0')
    await wait(() => document.querySelector('article')?.innerText.includes('第一章 山中一日'))
    await wait(() => !document.activeViewTransition)
    await button('下一章')
    await wait(() => location.pathname === '/read/b1/b1-c2' && document.querySelector('article') && !document.activeViewTransition)
    const result = await page.evaluate(async () => ({
      native: await Promise.all(window.transitions), animations: window.entries,
      overflow: document.documentElement.scrollWidth - innerWidth,
      danmaku: !!document.querySelector('.danmaku-layer'),
    }))
    console.log(mode, fallback ? '无原生接口' : '', result)
    assert.deepEqual(result.native, mode === 'full' && !fallback ? [true, true] : [])
    const expected = mode === 'light' ? [['MAIN', 120], ['ARTICLE', 120], ['ARTICLE', 120]]
      : mode === 'off' ? [] : fallback ? [['MAIN', 220], ['ARTICLE', 240], ['ARTICLE', 160]] : [['ARTICLE', 160]]
    assert.deepEqual(result.animations, expected)
    assert.ok(result.overflow <= 0, `页面横向溢出 ${result.overflow}px`)
    if (mode !== 'full') assert.equal(result.danmaku, false)
  }
  await mobile()
  await media('reduce')
  await settings('跟随系统', 'light')
  await media('no-preference')
  await motion('full')
  await settings('关闭', 'off')
  await journey('off')
  await settings('轻柔', 'light')
  await journey('light')
  await desktop()
  await settings('完整', 'full')
  await journey('full')
  const disabled = await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(document, 'startViewTransition', {value:undefined})",
  })
  try { await journey('full', true) }
  finally { await page.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: disabled.identifier }) }
  await media('reduce')
  await settings('跟随系统', 'light')
  await page.cdp('Emulation.setEmulatedMedia', { features: [] })
  await visit('/browse')
  const firstPageIds = await page.evaluate(() => [...document.querySelectorAll('[data-book-id]')].map((element) => element.dataset.bookId))
  await click('a[aria-label="下一页"]')
  await wait(() => new URLSearchParams(location.search).get('page') === '2')
  await wait((previous) => [...document.querySelectorAll('[data-book-id]')].some((element) => !previous.includes(element.dataset.bookId)), firstPageIds)
  await visit('/book/b1')
  await button('下一页目录')
  await text('2 /')
  await click('a[href="/read/b1/b1-c101"]')
  await wait(() => location.pathname === '/read/b1/b1-c101' && !!document.querySelector('article h1'))
  await click('[aria-label="目录 (T)"]')
  await text('2 /')
  await page.press('[data-slot="sheet-content"]', 'Escape')
  console.log('服务端书库分页、百章目录分页与阅读目录定位通过')
  for (const [path, marker] of [['/community', '主题书单'], ['/community?tab=feed', '主题书单'], ['/u/u_me', '半盏清茶'], ['/search?q=青崖', '书单']]) {
    await visit(path)
    await text(marker)
    assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /发布动态|热门话题|演示工具/)
  }
  const username = '海风试读' + Date.now().toString(36)
  const handle = 'reader_' + Date.now().toString(36)
  const password = 'read-' + crypto.randomUUID()
  const fill = async (selector, value) => {
    await page.waitForSelector(selector)
    await observe()
    await page.fill(selector, value)
  }
  const logout = async () => {
    await click('[aria-label="账号菜单"]')
    await click('loc=role:menuitem[name="退出登录"]')
    await wait(() => !document.querySelector('[aria-label="账号菜单"]'))
  }
  const login = async (account, secret) => {
    await visit('/creator')
    await button('登录 / 注册')
    await fill('#login-name', account)
    await fill('#login-password', secret)
    await page.press('#login-password', 'Enter')
    await page.waitForSelector('[aria-label="账号菜单"]')
  }
  await visit('/creator')
  if (await page.evaluate(() => !!localStorage.getItem('zhiyuan-api-token'))) {
    await wait(() => document.querySelector('[aria-label="账号菜单"]') || !localStorage.getItem('zhiyuan-api-token'))
    if (await page.evaluate(() => !!document.querySelector('[aria-label="账号菜单"]'))) await logout()
    await visit('/creator')
  }
  await button('登录 / 注册')
  await mobile()
  await fill('#login-password', 'do-not-carry-over')
  await click('loc=role:tab[name="注册"]')
  assert.equal(await page.evaluate(() => document.querySelector('#reg-password').value), '')
  await fill('#reg-name', username)
  await fill('#reg-handle', 'BANZHAN')
  await text('账号已被使用')
  await fill('#reg-handle', handle)
  await text(`@${handle} 可以使用`)
  await fill('#reg-password', password)
  await fill('#reg-confirm', 'different')
  await button('注册并登录')
  await text('两次输入的密码不一致')
  await wait(() => document.activeElement?.id === 'reg-confirm')
  assert.equal(await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]')
    return dialog.scrollWidth <= dialog.clientWidth && dialog.clientHeight <= innerHeight && !localStorage.getItem('zhiyuan-api-token')
  }), true)
  await fill('#reg-confirm', password)
  await page.press('#reg-confirm', 'Enter')
  await page.waitForSelector('#author-statement')
  await visit('/settings')
  await text('@' + handle)
  await button('修改密码')
  const newPassword = 'new-' + crypto.randomUUID()
  await fill('#current-password', 'incorrect')
  await fill('#change-password', newPassword)
  await fill('#change-confirm', newPassword)
  await button('确认修改密码')
  await text('当前密码不正确')
  await fill('#current-password', password)
  await button('确认修改密码')
  await text('密码已更新')
  await fill('#tieba-name', '书友' + handle)
  await fill('#tieba-bars', '有男不玩ML吧')
  assert.ok(await page.evaluate(() => {
    const submit = document.querySelector('#tieba-bars').form.querySelector('button[type="submit"]')
    submit.scrollIntoView({ block: 'end', behavior: 'instant' })
    const rect = submit.getBoundingClientRect()
    return submit.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
  }), '手机底栏遮挡了提交按钮')
  await button('提交资料')
  await text('资料已提交，等待管理员审核')
  await desktop()
  await visit('/creator')
  await fill('#author-statement', '我准备创作一本关于海边书店与夏日相遇的原创长篇小说，计划每周更新两章。')
  await button('提交申请')
  await text('等待管理员审核')
  await logout()
  await login('admin', 'demo1234')
  await text('吧友审核')
  await click('loc=role:tab[name="吧友审核"]')
  await text('贴吧昵称：书友' + handle)
  await text('关注的贴吧：有男不玩ML吧')
  await button('通过审核')
  await text('贴吧资料审核已通过')
  await text('作者审核')
  await click('loc=role:tab[name="作者审核"]')
  await text(username)
  await click(`xpath=//article[.//h3[contains(.,'${username}')]]//button[normalize-space(.)='通过认证']`)
  await text('已通过作者认证')
  await logout()
  await login(handle, newPassword)
  await text('创建新作品')
  await click('[aria-label="账号菜单"] >> nth=0')
  await click('a:text-is("个人主页") >> nth=0')
  await text('认证吧友')
  await text('书友' + handle)
  const profilePath = await page.evaluate(() => location.pathname)
  await button('主页公开设置')
  await text('保存公开设置')
  await click('[role="switch"][aria-label="贴吧昵称"]')
  await button('保存公开设置')
  await wait(nickname => !document.body.innerText.includes(nickname), '书友' + handle)
  const profileResponse = await page.fetch(profilePath)
  assert.equal(profileResponse.status, 200)
  assert.ok(!profileResponse.body.includes('书友' + handle))
  assert.ok(profileResponse.body.includes('认证吧友'))
  await visit(profilePath)
  await text('认证吧友')
  assert.ok(!(await page.evaluate(() => document.body.innerText)).includes('书友' + handle))
  await visit('/creator')
  await text('创建新作品')
  await click('[aria-label^="通知"] >> nth=0')
  await text('作者认证已通过')
  await click('[data-slot="popover-content"] [role="button"] >> nth=0')
  await page.waitForSelector('[data-slot="popover-content"]', { state: 'hidden' })
  await button('创建新作品')
  await fill('#book-title', username)
  await fill('#book-synopsis', '在一个夏日的午后，海边书店收到一封寄给未来的信，故事由此开始。')
  await button('创建作品')
  await fill('#ch-title', '第一章 海风来信')
  await fill('textarea[placeholder^="在这里写作"]', '海风掀起了书页。\n她将信封放在窗前。')
  await button('保存草稿')
  await text('草稿已保存')
  await button('发布章节')
  await text('章节已发布')
  await click('a:text-is("查看书页") >> nth=0')
  await text('第一章 海风来信')
  await page.evaluate(() => {
    window.savedFetch = window.fetch
    window.shelfStates = []
    window.shelfObserver = new MutationObserver(() => {
      window.shelfStates.push([...document.querySelectorAll('button')].some((button) => button.innerText === '已在书架'))
    })
    window.shelfObserver.observe(document.body, { childList: true, subtree: true, characterData: true })
    window.fetch = (url, options) => {
      if (String(url).includes('/api/v1/me/shelf/') && options?.method === 'POST') {
        return new Promise((resolve, reject) => setTimeout(() => reject(new TypeError('模拟网络失败，请重试')), 300))
      }
      return window.savedFetch(url, options)
    }
  })
  await button('加入书架')
  await text('模拟网络失败，请重试')
  assert.equal(await page.evaluate(() => window.shelfStates.includes(true)), true)
  await text('加入书架')
  await page.evaluate(() => { window.fetch = window.savedFetch; window.shelfObserver.disconnect() })
  await button('重试')
  await text('已在书架')
  console.log('收藏乐观更新、失败回滚与重试通过')
  await visit('/shelf')
  await text(username)
  await click('a:text-is("开始") >> nth=0')
  await text('她将信封放在窗前。')
  await wait(() => performance.getEntriesByType('resource').some((item) => item.name.endsWith('/view')))
  await visit('/shelf')
  await text('继续')
  const unreadBefore = await page.evaluate(() => document.querySelector('[aria-label^="通知"]')?.getAttribute('aria-label'))
  const realtimeTitle = 'SSE 实时通知验证 ' + Date.now()
  assert.equal(await page.evaluate(async (title) => {
    const response = await fetch('/api/v1/notifications/test', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('zhiyuan-api-token') },
      body: JSON.stringify({ title, content: '浏览器验证通知流' }),
    })
    return response.status
  }, realtimeTitle), 200)
  await wait((previous) => document.querySelector('[aria-label^="通知"]')?.getAttribute('aria-label') !== previous, unreadBefore)
  await click('[aria-label^="通知"] >> nth=0')
  await text(realtimeTitle)
  await page.press('[data-slot="popover-content"]', 'Escape')
  console.log('SSE 自动更新未读角标与通知列表通过')
  await logout()
  await visit('/shelf')
  await text('登录后查看你的书架')
  assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(username))
  console.log('注册、认证、通知、投稿、收藏与退出隔离通过')
  console.log('Browser smoke passed')
}
