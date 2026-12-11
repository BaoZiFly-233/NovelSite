/**
 * 真浏览器冒烟测试：使用本机 ego lite（Chromium 内核），不下载 Chromium。
 * 需要：后端 8787 + React Router dev 5173（或 BASE_URL 指向带 /api 代理的地址）
 *
 * EGO_LITE_PATH=C:\Program Files\Citro Labs\ego lite\Application\ego.exe
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE_URL ?? 'http://localhost:5173'
const EGO = process.env.EGO_LITE_PATH ?? 'C:/Program Files/Citro Labs/ego lite/Application/ego.exe'
const port = 9300 + Math.floor(Math.random() * 300)
const profile = mkdtempSync(path.join(tmpdir(), 'ego-lite-'))
const log = []

const child = spawn(EGO, [
  `--remote-debugging-port=${port}`,
  '--headless=new',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${profile}`,
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
child.stdout.on('data', (d) => log.push(d.toString()))
child.stderr.on('data', (d) => log.push(d.toString()))

async function waitForCdp() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`ego lite DevTools 未启动\n${log.join('').slice(-3000)}`)
}

let browser
try {
  await waitForCdp()
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const context = browser.contexts()[0] ?? (await browser.newContext())
  const page = context.pages()[0] ?? (await context.newPage())
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('  [console]', msg.text())
  })

  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === 'true', { timeout: 15000 })
  console.log('✓ 首页加载', await page.title())

  // 1. 退出本地演示账号，走真实登录
  const menu = page.locator('[aria-label="账号菜单"]')
  if (await menu.count()) {
    await menu.first().click()
    await page.getByRole('menuitem', { name: '退出登录' }).click()
    await page.waitForTimeout(300)
  }
  await page.getByRole('button', { name: '登录', exact: true }).first().click()
  await page.locator('#login-name').fill('banzhan')
  await page.locator('#login-password').fill('demo1234')
  await page.locator('#login-password').press('Enter')
  await page.waitForTimeout(1200)
  const token = await page.evaluate(() => localStorage.getItem('zhiyuan-api-token'))
  if (!token) throw new Error('真实登录后没有拿到 API token')
  console.log('✓ 真实登录，token 已写入')

  // 2. 上传头像（走 /api/v1/uploads）
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' })
  const fileInput = page.locator('input[type="file"]').first()
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl9sAAAAASUVORK5CYII=', 'base64')
  await fileInput.setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png })
  await page.waitForTimeout(1800)
  const avatarSrc = await page.locator('img[alt="头像"]').first().getAttribute('src')
  if (!avatarSrc || !avatarSrc.includes('/uploads/')) throw new Error(`头像上传失败：${avatarSrc}`)
  console.log('✓ 头像上传', avatarSrc)

  // 3. 首次打开弹层的 enter 动画必须真的可感知
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.locator('[aria-label="外观"]').first().click()
  const enterTiming = await page.locator('[data-slot="popover-content"]').evaluate((el) => {
    const anim = el.getAnimations()[0]
    if (!anim) return null
    const timing = anim.effect?.getTiming?.()
    return timing ? { name: anim.animationName, duration: Number(timing.duration), delay: Number(timing.delay), fill: timing.fill } : null
  })
  if (!enterTiming || enterTiming.name !== 'enter' || enterTiming.duration < 160 || enterTiming.fill !== 'both') {
    throw new Error(`弹层打开动画未生效：${JSON.stringify(enterTiming)}`)
  }
  console.log(`✓ 首次打开弹层动画 ${enterTiming.name} ${enterTiming.duration}ms / delay ${enterTiming.delay}ms / fill ${enterTiming.fill}`)
  const flickerFix = await page.locator('[data-slot="popover-content"]').evaluate((el) => {
    const s = getComputedStyle(el)
    return { backface: s.backfaceVisibility, willChange: s.willChange, transformStyle: s.transformStyle }
  })
  if (flickerFix.backface !== 'hidden' || !flickerFix.willChange.includes('transform')) {
    throw new Error(`弹层防闪烁合成层未生效：${JSON.stringify(flickerFix)}`)
  }
  console.log('✓ 弹层防闪烁合成层已启用')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)

  // 4. 原生 View Transition + 封面共享元素
  await page.goto(BASE, { waitUntil: 'networkidle' })
  const hasVT = await page.evaluate(() => typeof document.startViewTransition === 'function')
  if (!hasVT) throw new Error('ego lite 不支持 View Transitions，转场测试无法进行')
  await page.evaluate(() => {
    const original = document.startViewTransition.bind(document)
    window.__vtCalls = 0
    document.startViewTransition = (cb) => {
      window.__vtCalls += 1
      return original(cb)
    }
  })
  const bookLink = page.locator('a[href="/book/b1"]').first()
  await bookLink.click()
  await page.waitForURL('**/book/b1', { timeout: 10000 })
  await page.waitForTimeout(600)
  const vtCalls = await page.evaluate(() => window.__vtCalls)
  if (!vtCalls) throw new Error('点击书籍没有触发 startViewTransition')
  const vtName = await page.locator('[data-book-id="b1"]').first().evaluate((el) => getComputedStyle(el).viewTransitionName)
  console.log(`✓ View Transition 触发 ${vtCalls} 次，详情页封面 view-transition-name=${vtName}`)
  if (vtName !== 'book-cover') throw new Error(`详情页封面没有共享元素名：${vtName}`)

  // 4. 通知弹层跳转后必须关闭，不能盖在新页面上
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.locator('[aria-label^="通知"]').first().click()
  const popover = page.locator('[data-slot="popover-content"]')
  await popover.waitFor({ state: 'visible' })
  const layout = await popover.evaluate((el) => {
    const scroll = el.querySelector('[data-slot="scroll-area"]')
    const viewport = el.querySelector('[data-slot="scroll-area-viewport"]')
    const footer = el.lastElementChild
    if (!scroll || !viewport || !footer) return null
    const sr = scroll.getBoundingClientRect()
    const fr = footer.getBoundingClientRect()
    return {
      scrollHeight: scroll.clientHeight,
      viewportHeight: viewport.clientHeight,
      contentHeight: viewport.scrollHeight,
      overflow: getComputedStyle(scroll).overflow,
      overlap: sr.bottom > fr.top + 1,
    }
  })
  if (!layout) throw new Error('通知面板结构异常')
  if (layout.overlap) throw new Error(`通知列表溢出到 footer：${JSON.stringify(layout)}`)
  if (layout.scrollHeight > 400) throw new Error(`通知列表未被 max-height 限制：${JSON.stringify(layout)}`)
  if (layout.contentHeight <= layout.viewportHeight) throw new Error(`通知列表无法滚动：${JSON.stringify(layout)}`)
  console.log('✓ 通知面板滚动区域与 footer 不再重叠')
  await popover.locator('[role="button"]').first().click()
  await popover.waitFor({ state: 'detached', timeout: 5000 })
  console.log('✓ 通知跳转后弹层已关闭')

  // 5. 其他 SSR 页面水合检查
  for (const [pathname, marker] of [
    ['/book/b1', '青崖白鹿'],
    ['/read/b1/b1-c1', '第一章 山中一日'],
    ['/community', '社区'],
    ['/u/u_me', '半盏清茶'],
  ]) {
    await page.goto(`${BASE}${pathname}`, { waitUntil: 'networkidle' })
    const body = await page.locator('body').innerText()
    if (!body.includes(marker)) throw new Error(`${pathname} 没有渲染出内容：${marker}`)
    console.log(`✓ 水合 ${pathname}`)
  }

  // 6. 首屏主题：localStorage 里的 dark + sakura 必须在首次绘制前生效
  const themePage = await context.newPage()
  await themePage.addInitScript(() => {
    localStorage.setItem('zhiyuan-ui', JSON.stringify({ state: { theme: 'dark', colorTheme: 'sakura', searchHistory: [] }, version: 0 }))
  })
  await themePage.goto(BASE, { waitUntil: 'domcontentloaded' })
  const bootTheme = await themePage.evaluate(() => ({
    dark: document.documentElement.classList.contains('dark'),
    colorTheme: document.documentElement.dataset.theme,
    colorScheme: document.documentElement.style.colorScheme,
  }))
  if (!bootTheme.dark || bootTheme.colorTheme !== 'sakura' || bootTheme.colorScheme !== 'dark') {
    throw new Error(`首屏主题闪烁：${JSON.stringify(bootTheme)}`)
  }
  await themePage.close()
  console.log('✓ 首屏主题无闪烁（dark/sakura）')

  // 7. reduced-motion（Firefox 隐私设置可能强制开启）下仍有短动画
  const reducedPage = await context.newPage()
  await reducedPage.emulateMedia({ reducedMotion: 'reduce' })
  await reducedPage.goto(BASE, { waitUntil: 'networkidle' })
  await reducedPage.waitForFunction(() => document.documentElement.dataset.hydrated === 'true', { timeout: 15000 })
  await reducedPage.locator('[aria-label="外观"]').first().click()
  const reducedAnim = await reducedPage.locator('[data-slot="popover-content"]').evaluate((el) => {
    const anim = el.getAnimations()[0]
    const timing = anim?.effect?.getTiming?.()
    return timing ? { duration: Number(timing.duration), fill: timing.fill } : null
  })
  if (!reducedAnim || reducedAnim.duration <= 0) throw new Error(`reduced-motion 下动画被完全关闭：${JSON.stringify(reducedAnim)}`)
  await reducedPage.close()
  console.log(`✓ reduced-motion 下仍有动画 ${reducedAnim.duration}ms`)

  const hydrationErrors = pageErrors.filter(
    (message) => message.includes('Hydration failed') || message.includes('hydration mismatch') || message.includes('Minified React error #418'),
  )
  if (hydrationErrors.length) throw new Error(`发现 hydration 错误：\n${hydrationErrors.join('\n')}`)

  console.log('Browser smoke passed')
} finally {
  try {
    await browser?.close()
  } catch {
    /* ignore */
  }
  child.kill('SIGTERM')
  setTimeout(() => {
    child.kill('SIGKILL')
    rmSync(profile, { recursive: true, force: true })
  }, 500).unref()
}
