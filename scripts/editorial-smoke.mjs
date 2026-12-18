import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export async function checkEditorial({ base, page, adminPassword }) {
  assert.match(new URL(base).hostname, /^127\.0\.0\.[12]$/)
  assert.equal((await (await fetch(base + '/__isolated_preview')).json()).isolated, true)
  const request = async (path, method = 'GET', body, token) => {
    const response = await fetch(base + '/api/v1/' + path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, 200, path + ' ' + (result.error?.code ?? ''))
    return result.data
  }
  const admin = await request('auth/login', 'POST', { login: 'admin', password: adminPassword })
  const policy = await request('creator/publishing', 'GET', undefined, admin.token)
  const password = randomUUID()
  const suffix = Date.now().toString(36)
  const editors = []
  for (const duty of ['author','editor','managing_editor']) {
    const handle = duty + '_' + suffix
    const registration = await request('auth/register', 'POST', { handle, name: handle, password })
    const userPath = 'admin/users/' + registration.user.id
    if (duty === 'author') await request(userPath, 'PATCH', { role: 'author' }, admin.token)
    else await request(userPath + '/duties', 'PATCH', { previous: [], duties: [duty] }, admin.token)
    editors.push({ handle, token: registration.token })
  }
  const snapshot = () => page.snapshot({ scope: 'full_page' })
  const wait = (condition, input) => page.waitForFunction(condition, input, { timeout: 10000 })
  const text = term => wait(value => document.body.innerText.includes(value), term)
  const visit = async path => {
    await page.goto(base + path)
    await wait(() => document.documentElement.dataset.hydrated === 'true')
    assert.equal(await page.evaluate(() => location.origin), base)
  }
  const click = async selector => { await snapshot(); await page.click(selector) }
  const button = name => click(`loc=role:button[name="${name}"] >> nth=0`)
  const fill = async (selector,value) => { await snapshot(); await page.fill(selector,value) }
  async function login(handle) {
    await visit('/creator')
    await button('登录 / 注册')
    await fill('#login-name', handle)
    await fill('#login-password', password)
    await page.press('#login-password', 'Enter')
    await wait(() => !!document.querySelector('[aria-label="账号菜单"]'))
  }
  async function logout() {
    await click('[aria-label="账号菜单"] >> nth=0')
    await click('loc=role:menuitem[name="退出登录"]')
    await wait(() => !document.querySelector('[aria-label="账号菜单"]'))
  }
  try {
    await request('admin/publishing', 'PATCH', { policy: 'double', previous: policy.policy }, admin.token)
    const book = await request('books', 'POST', { title: '微光书店' + suffix, category: '科幻', synopsis: '起风的夏日，海边书店的橱窗里出现了一张来自星空的明信片。' }, editors[0].token)
    const title = '第一章 · 寄往明天 ' + suffix
    const chapters = () => request('books/' + book.id + '/chapters')
    await login(editors[0].handle)
    await text('创建新作品')
    await click('loc=role:tab[name="写章节"]')
    await text('已与云端同步')
    await fill('#ch-title', title)
    await fill('textarea[placeholder^="在这里写作"]', '夜色中的明信片。\n远处传来潮声。')
    await snapshot()
    await page.setInputFiles('input[aria-label="上传章节插画"]', [fileURLToPath(new URL('../public/tieba/tieba_banana.png', import.meta.url))])
    await text('同一位置按列表顺序展示')
    await fill('[aria-label="插画 1 的图注"]', '海边的星光')
    await button('段前')
    await button('插画 1 靠右')
    await text('已与云端同步')
    const draft = await request('creator/drafts/' + book.id, 'GET', undefined, editors[0].token)
    const art = draft.illustrations[0]
    assert.deepEqual([art.anchor, art.position, art.caption, art.align], [1, 'before', '海边的星光', 'right'])
    const artUrl = new URL(art.url, base)
    assert.equal(artUrl.origin, base)
    assert.equal((await fetch(artUrl)).status, 404)
    await click('loc=role:link[name="专注写作"]')
    await text('返回创作中心')
    assert.equal(new URL(await page.url()).pathname, '/creator/write/' + book.id)
    await text('已与云端同步')
    await fill('textarea[placeholder^="在这里写作"]', '序言。\n夜色中的明信片。\n远处传来潮声。')
    await text('已与云端同步')
    await visit('/creator/write/' + book.id)
    await text('已与云端同步')
    await wait(() => document.querySelector('[aria-label="插画 1 的段落"]')?.value === '3')
    await click('loc=role:link[name="返回创作中心"]')
    await text('存入当前章节')
    await text('已与云端同步')
    await snapshot()
    await wait(() => {
      const submit = [...document.querySelectorAll('main button')].find(entry => entry.textContent.trim() === '提交审核')
      if (!submit || submit.disabled || document.activeViewTransition) return false
      const rect = submit.getBoundingClientRect()
      if (rect.top < 72 || rect.bottom > innerHeight - 80) {
        submit.scrollIntoView({ block: 'center', behavior: 'instant' })
        return false
      }
      return submit.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
    })
    await button('提交审核')
    await text('通过后立即发布')
    await button('确认提交审核')
    await text('待初审')
    await snapshot()
    await wait(() => {
      const tab = [...document.querySelectorAll('main [role="tab"]')].find(item => item.textContent.trim() === '投稿记录')
      if (!tab || document.activeViewTransition) return false
      const rect = tab.getBoundingClientRect()
      if (rect.top < (document.querySelector('[data-site-header]')?.getBoundingClientRect().bottom ?? 0) || rect.bottom > innerHeight) {
        tab.scrollIntoView({ block: 'center', behavior: 'instant' })
        return false
      }
      return tab.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
    })
    await click('loc=role:tab[name="投稿记录"]')
    await text(title)
    assert.equal((await chapters()).length, 0)
    await logout()
    for (const [index, label] of [[1, '通过初审'], [2, '通过复审']]) {
      if (index === 2) await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
      await login(editors[index].handle)
      await visit('/editor')
      await text('全部待审')
      await fill('[aria-label="搜索稿件"]', title)
      await page.press('[aria-label="搜索稿件"]', 'Enter')
      await wait(value => document.querySelectorAll('main li h2').length === 1 && document.querySelector('main li h2')?.textContent === value, title)
      await button('领取审核')
      await text('夜色中的明信片')
      await wait(() => document.querySelector('article img[alt="海边的星光"]')?.naturalWidth > 0)
      assert.equal((await fetch(artUrl)).status, 404)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await snapshot()
      const count = await page.evaluate(() => document.querySelectorAll('fieldset input[type="checkbox"]').length)
      assert.equal(count, 3)
      for (let check = 0; check < count; check++) await click(`fieldset input[type="checkbox"] >> nth=${check}`)
      await fill('aside textarea >> nth=0', '核对通过')
      await fill('aside textarea >> nth=1', '仅内部可见')
      await button(label)
      await text(label + '？')
      await click(`[role="alertdialog"] button:text-is("${label}")`)
      await text('全部待审')
      assert.equal((await chapters()).length, index === 1 ? 0 : 1)
      await logout()
    }
    const published = (await chapters())[0]
    assert.equal(published.title, title)
    await visit(`/read/${book.id}/${published.id}`)
    await text('远处传来潮声')
    await wait(() => document.querySelector('article img[alt="海边的星光"]')?.naturalWidth > 0)
    assert.equal((await fetch(artUrl)).status, 200)
    const visible = await page.evaluate(() => document.body.innerText)
    assert.doesNotMatch(visible, /仅内部可见/)
    console.log('双审浏览器检查通过', { page: await page.url(), chapters: 1, width: await page.evaluate(() => innerWidth) })
  } finally {
    await page.cdp('Emulation.clearDeviceMetricsOverride')
    await request('admin/publishing', 'PATCH', { previous: 'double', policy: policy.policy }, admin.token)
    await request('auth/logout', 'POST', {}, admin.token)
  }
}
