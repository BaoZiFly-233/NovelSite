import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { checkHomeReveal, checkNavigation, checkPersonalLayout } from './navigation-smoke.mjs'

if (typeof globalThis.useTaskSpace !== 'function') {
  const base = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:5724')
  assert.match(base.hostname, /^127\.0\.0\.[12]$/)
  const spaceName = encodeURIComponent(process.env.SMOKE_TASK_NAME ?? 'NovelSite 阅读转场检查').replaceAll("'", '%27')
  const script = `await (await import('${import.meta.url}')).smoke('${base.origin}',decodeURIComponent('${spaceName}'))`
  const result = spawnSync('ego-browser', ['nodejs', '-e', script], { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

export async function checkSlider(page) {
  await page.snapshot({ scope: 'full_page' })
  const slider = '.settings-body input[aria-label="字号"]'
  const read = () => page.evaluate(selector => {
    const control = document.querySelector(selector)
    const bounds = control.getBoundingClientRect()
    return {
      left: bounds.left, width: bounds.width, center: bounds.top + bounds.height / 2,
      value: Number(control.ariaValueNow), preview: parseFloat(document.querySelector('.lit-excerpt').style.fontSize),
      saved: JSON.parse(localStorage.getItem('zhiyuan-reader') ?? '{}').state?.settings?.fontSize,
      focused: document.activeElement === control,
    }
  }, slider)
  const start = await read()
  const point = fraction => ({ x: start.left + start.width * fraction, y: start.center })
  const touch = (type, fraction) => page.cdp('Input.dispatchTouchEvent', {
    type, touchPoints: fraction === undefined ? [] : [point(fraction)],
  })
  await touch('touchStart', .4)
  try {
    await touch('touchMove', start.value > 20 ? .1 : .9)
    await page.waitForFunction(value => parseFloat(document.querySelector('.lit-excerpt').style.fontSize) !== value, start.value)
    const moving = await read()
    assert.equal(moving.saved, start.saved)
    assert.equal(moving.value, moving.preview)
    assert.equal(moving.center, start.center)
  } finally { await touch('touchCancel') }
  await page.waitForFunction(value => parseFloat(document.querySelector('.lit-excerpt').style.fontSize) === value, start.value)
  const cancelled = await read()
  assert.equal(cancelled.saved, start.saved)
  assert.equal(cancelled.focused, true)
  console.log('字号预览、滑杆位置、触摸取消与焦点通过')
}

export async function openSettings(page) {
  await page.snapshot()
  await page.evaluate(() => {
    const trigger = document.querySelector('[data-site-header] button[aria-label="设置"]')
    const report = { panels: 0, incomplete: false, animations: [] }
    const choices = new Map()
    const original = Element.prototype.animate
    Element.prototype.animate = function (frames, timing) {
      if (timing?.id === 'hf-reveal' && this.matches('.palette-choice')) {
        const previous = choices.get(this)
        choices.set(this, { duration: timing.duration, delay: timing.delay, count: (previous?.count ?? 0) + 1 })
      }
      return original.call(this, frames, timing)
    }
    const seen = new WeakSet()
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          const dialog = node.matches('[role="dialog"]') ? node : node.querySelector('[role="dialog"]')
          if (!dialog || seen.has(dialog)) continue
          seen.add(dialog)
          report.panels += 1
          if (!dialog.querySelector('.settings-body')) report.incomplete = true
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const record = event => {
      if (event.target.closest('[role="dialog"]') && ['ui-surface-in', 'tab-enter'].includes(event.animationName)) report.animations.push(event.animationName)
      if (event.propertyName === 'opacity' && event.target.matches('[role="dialog"], .settings-dialog [role="tabpanel"]')) report.animations.push(event.target.role)
    }
    document.addEventListener('animationstart', record)
    document.addEventListener('transitionrun', record)
    window.finishSettingsProbe = () => {
      observer.disconnect()
      document.removeEventListener('animationstart', record)
      document.removeEventListener('transitionrun', record)
      Element.prototype.animate = original
      return { report, choices: [...choices.values()], stable: trigger?.isConnected }
    }
  })
  await page.click('[data-site-header] button[aria-label="设置"]')
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[role="dialog"]:not([data-starting-style])')
    return dialog?.querySelector('.settings-body') && !dialog.getAnimations().length
  }, undefined, { timeout: 8000 })
  const result = await page.evaluate(() => ({ ...window.finishSettingsProbe(), motion: document.documentElement.dataset.motion }))
  assert.equal(result.stable, true, '设置入口不应随面板的加载被替换')
  if (result.motion === 'full') {
    assert.ok(result.choices.length >= 2, '主题色应逐项渐入')
    assert.ok(result.choices.every(item => item.duration === 320 && item.count === 1 && item.delay <= 180))
    assert.ok(result.choices.some(item => item.delay > 0))
  } else assert.deepEqual(result.choices, [])
  assert.deepEqual(result.report, { panels: 1, incomplete: false, animations: result.motion === 'full' ? ['dialog'] : [] })
  console.log('设置单次入场、入口稳定和选项渐入通过', result.motion, result.choices.length)
}

export async function smoke(base, name = process.env.SMOKE_TASK_NAME ?? 'NovelSite 阅读转场检查') {
  assert.equal((await (await fetch(base + '/__isolated_preview')).json()).isolated, true)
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
  const click = async (selector) => {
    await observe()
    if (selector.startsWith('a[href=') || selector.startsWith('nav[')) {
      const target = selector.split(' >>')[0]
      await wait(value => {
        const link = document.querySelector(value)
        if (!link || document.activeViewTransition) return false
        const rect = link.getBoundingClientRect()
        if (rect.top < 72 || rect.bottom > innerHeight - 72) {
          link.scrollIntoView({ block: 'center', behavior: 'instant' })
          return false
        }
        return link.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
      }, target)
    }
    await page.click(selector)
  }
  const button = (text) => click(`loc=role:button[name="${text}"] >> nth=0`)
  const text = (value) => wait((marker) => document.body?.innerText.includes(marker), value)
  const motion = (mode) => wait((value) => document.documentElement.dataset.motion === value, mode)
  const media = (value) => page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] })
  const mobile = () => page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  const desktop = () => page.cdp('Emulation.clearDeviceMetricsOverride')
  const section = label => click('.settings-layout :is(.m3e-navigation-drawer,.m3e-tabs__list) button:has-text("' + label + '")')
  async function materialMotion(mode) {
    await section('阅读')
    await text('默认字体')
    await page.evaluate(() => {
      window.materialFrames = []
      const body = document.querySelector('.settings-dialog .settings-body')
      body.addEventListener('click', event => {
        if (!event.target.closest('.breeze-m3')) return
        requestAnimationFrame(() => {
          const frames = []
          for (const animation of body.getAnimations({ subtree: true })) {
            const control = animation.effect.target.closest('.breeze-m3')
            if (!control || animation.effect.getTiming().duration < 50) continue
            const key = control.matches('button') ? 'button' : control.querySelector('input')?.type
            frames.push([key, animation.transitionProperty || Object.keys(animation.effect.getKeyframes()[0]).find(name => ['scale', 'opacity'].includes(name))])
          }
          window.materialFrames.push(frames)
        })
      })
    })
    const increase = await page.evaluate(() => !document.querySelector('[aria-label="增大字号"]').disabled)
    await click(increase ? '[aria-label="增大字号"]' : '[aria-label="减小字号"]')
    await wait(() => window.materialFrames.length >= 1)
    const toggle = '.settings-dialog input[role="switch"] >> nth=0'
    await click(toggle)
    await wait(() => window.materialFrames.length >= 2)
    const frames = await page.evaluate(() => window.materialFrames.flat().map(frame => frame.join(':')))
    console.log('MD3E 交互动画', mode, [...new Set(frames)])
    if (mode === 'full') {
      assert.ok(frames.includes('button:scale'))
      assert.ok(frames.some(name => /^range:(left|right|inset-inline-start)$/.test(name)))
      assert.ok(frames.some(name => /^checkbox:(left|width|height|transform|inset-inline-start)$/.test(name)))
    } else assert.deepEqual(frames, [])
    await click(toggle)
    await click(increase ? '[aria-label="减小字号"]' : '[aria-label="增大字号"]')
  }
  const settings = async (label, mode, reading = false) => {
    await visit('/')
    await openSettings(page)
    await text('界面动效')
    await wait(() => {
      const categories = document.querySelector('.settings-dialog :is(.m3e-navigation-drawer,.m3e-tabs__list)')
      const body = document.querySelector('.settings-dialog .settings-body')
      if (!categories || !body || body.scrollWidth > body.clientWidth) return false
      const navRect = categories.getBoundingClientRect()
      const bodyRect = body.getBoundingClientRect()
      return matchMedia('(min-width: 720px)').matches
        ? navRect.right <= bodyRect.left && !!categories.querySelector('nav')
        : navRect.bottom <= bodyRect.top && categories.getAttribute('role') === 'tablist'
    })
    await wait(() => location.pathname === '/' && !!document.querySelector('[role="dialog"]') && !!document.querySelector('[aria-label="首页推荐"]'))
    assert.equal(await page.evaluate(() => !!document.querySelector('[aria-label="账号菜单"]')), false)
    assert.doesNotMatch(await page.evaluate(() => document.querySelector('[role="dialog"]').innerText), /请先登录|资料|通知/)
    if (reading) {
      await section('阅读')
      await text('默认字体')
      const fontSize = await page.evaluate(() => parseFloat(document.querySelector('.settings-body p').style.fontSize))
      if (mode === 'full' && await page.evaluate(() => innerWidth >= 960)) await checkSlider(page)
      const increase = fontSize < 28
      const slider = '.settings-body .breeze-m3 input[type="range"][aria-label="字号"]'
      await wait(selector => document.querySelector(selector)?.getBoundingClientRect().width > 60, slider)
      await page.press(slider, increase ? 'ArrowRight' : 'ArrowLeft')
      await wait(size => parseFloat(document.querySelector('.settings-body p').style.fontSize) === size, fontSize + (increase ? 1 : -1))
      await page.press(slider, increase ? 'ArrowLeft' : 'ArrowRight')
      await wait(size => parseFloat(document.querySelector('.settings-body p').style.fontSize) === size, fontSize)
      await click(increase ? '[aria-label="增大字号"]' : '[aria-label="减小字号"]')
      await wait(size => parseFloat(document.querySelector('.settings-body p').style.fontSize) === size, fontSize + (increase ? 1 : -1))
      await click(increase ? '[aria-label="减小字号"]' : '[aria-label="增大字号"]')
      await section('外观')
    }
    const toggle = '.settings-motion input[role="switch"]'
    const enabled = mode === 'full'
    const currentMotion = await page.evaluate(selector => document.querySelector(selector).checked, toggle)
    if (currentMotion !== enabled) {
      await page.evaluate(() => {
        window.replayed = false
        const record = event => {
          if (event.target.matches('[role="dialog"], [data-slot="dialog-backdrop"]') && (event.propertyName === 'opacity' || event.animationName)) window.replayed = true
        }
        document.addEventListener('transitionrun', record)
        document.addEventListener('animationstart', record)
      })
      await click(toggle)
      await motion(mode)
      assert.equal(await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.replayed))))), false)
    }
    await motion(mode)
    if (reading) await materialMotion(mode)
    await page.keyboard.press('Escape')
    await wait(() => !document.querySelector('[role="dialog"]') && location.pathname === '/')
    await page.reload()
    await ready()
    await motion(mode)
    await openSettings(page)
    await wait(expected => document.querySelector('.settings-motion input[role="switch"]')?.checked === expected, enabled)
    await click('[aria-label="关闭设置"]')
    await wait(() => !document.querySelector('[role="dialog"]'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('游客原地打开设置并刷新', label)
  }
  async function checkParagraphReveals(mode) {
    await visit('/read/b1/b1-c1?entry=start')
    await motion(mode)
    await wait(() => document.fonts.status === 'loaded' && performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/b1-c1/view')))
    await observe()
    const index = await page.evaluate(() => {
      window.paragraphEnters = []
      const original = Element.prototype.animate
      Element.prototype.animate = function (frames, timing) {
        if (this.matches('.reader-para') && timing?.id === 'hf-reveal') {
          window.paragraphEnters.push({ index: this.dataset.para, duration: timing.duration, delay: timing.delay })
        }
        return original.call(this, frames, timing)
      }
      const nodes = document.querySelectorAll('.reader-paragraph')
      const index = Math.floor(nodes.length / 2)
      nodes[index].scrollIntoView({ block: 'center', behavior: 'instant' })
      return index
    })
    await wait(middle => {
      const element = document.querySelectorAll('.reader-paragraph')[middle]
      const text = element.querySelector('.reader-para')
      return !element.hasAttribute('data-enter-wait') && getComputedStyle(text).opacity === '1' &&
        !text.getAnimations().some(animation => animation.id === 'hf-reveal')
    }, index)
    const entries = await page.evaluate(() => window.paragraphEnters)
    if (mode === 'off') assert.deepEqual(entries, [])
    else {
      assert.ok(entries.some(item => item.index === String(index)))
      assert.ok(entries.every(item => item.duration === 320 && item.delay <= 180))
      assert.equal(new Set(entries.map(item => item.index)).size, entries.length)
    }
    const replayed = await page.evaluate(async middle => {
      const nodes = document.querySelectorAll('.reader-paragraph')
      const painted = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const count = () => window.paragraphEnters.filter(item => item.index === String(middle)).length
      const before = count()
      scrollTo({ top: 0, behavior: 'instant' })
      await painted()
      nodes[middle].scrollIntoView({ block: 'center', behavior: 'instant' })
      await painted()
      return count() !== before
    }, index)
    assert.equal(replayed, false, '滚动回已读段落不应重播')
    console.log('正文渐入与回滚不重播通过', mode, entries.length)
  }
  async function checkTextResume() {
    await visit('/read/b1/b1-c1?entry=start')
    await wait(() => document.fonts.status === 'loaded' && performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/b1-c1/view')))
    const index = await page.evaluate(() => {
      const paragraphs = document.querySelectorAll('.reader-paragraph')
      const middle = Math.floor(paragraphs.length / 2)
      paragraphs[middle].scrollIntoView({ block: 'center', behavior: 'instant' })
      return middle
    })
    await wait(middle => {
      const element = document.querySelectorAll('.reader-paragraph')[middle]
      const bounds = element.getBoundingClientRect()
      if (Math.abs(bounds.top + bounds.height * 0.4 - 64) > 1) {
        window.scrollBy({ top: bounds.top + bounds.height * 0.4 - 64, behavior: 'instant' })
        return false
      }
      const progress = JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}').b1
      return progress?.chapterId === 'b1-c1' && progress.paraIndex === middle && Math.abs(progress.paraOffset - 0.4) < 0.03
    }, index)
    await visit('/read/b1/b1-c1')
    await wait(middle => {
      const rect = document.querySelectorAll('.reader-paragraph')[middle]?.getBoundingClientRect()
      return rect && document.fonts.status === 'loaded' && Math.abs(rect.top + 0.4 * rect.height - 64) < 2
    }, index)
    const error = await page.evaluate(async middle => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const rect = document.querySelectorAll('.reader-paragraph')[middle].getBoundingClientRect()
      return Math.abs(rect.top + rect.height * 0.4 - 64)
    }, index)
    assert.ok(error < 2, '排版后应保留段落和段内阅读位置')
    console.log('游客续读段落与段内偏移通过')
  }
  async function checkRapidChapters() {
    await visit('/read/b1/b1-c1?entry=start')
    await motion('full')
    await wait(() => performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/b1-c1/view')))
    await observe()
    await page.evaluate(() => {
      const original = window.fetch
      const reads = []
      const views = []
      const animations = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        if (options?.id === 'reader-turn') animations.push(options.duration)
        return animate.call(this, frames, options)
      }
      const burst = count => {
        for (let index = 0; index < Math.abs(count); index++) document.body.dispatchEvent(new KeyboardEvent('keydown', {
          key: count > 0 ? 'ArrowRight' : 'ArrowLeft', bubbles: true, cancelable: true,
        }))
      }
      const probe = window.rapidProbe = { reads, views, animations, burst, offline: false, restore() {
        window.fetch = original
        Element.prototype.animate = animate
      } }
      window.fetch = function (input, options) {
        const url = new URL(input.url ?? input, location.href)
        if (url.pathname.startsWith('/api/v1/chapters/')) {
          const [, , , , id, action] = url.pathname.split('/')
          if (action === 'view') views.push(id)
          if (!action && url.searchParams.get('track') === 'false') {
            reads.push(id)
            if (probe.offline) return Promise.reject(new TypeError('offline'))
          }
        }
        return original.call(this, input, options)
      }
      burst(20)
    })
    try {
      const landed = number => wait(value => location.pathname === `/read/b1/b1-c${value}` && !document.querySelector('[data-reader-outgoing]')
        && window.rapidProbe.views.includes(`b1-c${value}`), number)
      const record = () => page.evaluate(() => {
        const { reads, views, animations } = window.rapidProbe
        return { reads, views, animations }
      })
      await landed(21)
      assert.deepEqual(await record(), { reads: ['b1-c21'], views: ['b1-c21'], animations: [160] })
      await page.evaluate(() => { window.rapidProbe.offline = true; window.rapidProbe.burst(1) })
      await text('已保留当前页')
      assert.equal(await page.evaluate(() => location.pathname), '/read/b1/b1-c21')
      await page.evaluate(() => { window.rapidProbe.offline = false })
      await button('重试')
      await landed(22)
      await page.evaluate(() => {
        const { burst } = window.rapidProbe
        const follow = () => {
          const motion = document.getAnimations().find(animation => animation.id === 'reader-turn')
          if (!motion) { requestAnimationFrame(follow); return }
          burst(5)
          burst(-2)
        }
        burst(1)
        requestAnimationFrame(follow)
      })
      await landed(26)
      const final = await record()
      assert.deepEqual(final.views, ['b1-c21', 'b1-c22', 'b1-c26'])
      assert.deepEqual(final.animations, [160, 240, 240, 160])
      await wait(() => JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}').b1?.chapterId === 'b1-c26')
      assert.equal(await page.evaluate(() => document.querySelectorAll('[data-reader-live]:not([inert])').length), 1)
      console.log('小说连翻 20 章、加载失败重试、过渡中改向和落点记录通过', final)
    } finally {
      await page.evaluate(() => { window.rapidProbe.restore(); delete window.rapidProbe })
    }
  }
  async function checkPendingChapter() {
    await visit('/read/b1/b1-c1?entry=start')
    await wait(() => document.querySelector('article[data-chapter-index="0"]') && performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/b1-c1/view')))
    await page.evaluate(() => {
      const original = window.fetch
      const connection = Object.getOwnPropertyDescriptor(navigator, 'connection')
      Object.defineProperty(navigator, 'connection', { configurable: true, value: { effectiveType: '4g', saveData: false } })
      const gate = Promise.withResolvers()
      const counts = { reads: 0, views: 0, loaders: 0 }
      window.chapterProbe = { counts, release: gate.resolve, restore() {
        window.fetch = original
        if (connection) Object.defineProperty(navigator, 'connection', connection)
        else delete navigator.connection
        gate.resolve()
      } }
      window.fetch = async function (input, options) {
        const url = new URL(input.url ?? input, location.href)
        if (url.pathname === '/read/b1/b1-c2.data') counts.loaders++
        if (url.pathname === '/api/v1/chapters/b1-c2/view') counts.views++
        if (url.pathname === '/api/v1/chapters/b1-c2' && url.searchParams.get('track') === 'false') {
          counts.reads++
          const response = await original.call(this, input, options)
          await gate.promise
          return response
        }
        return original.call(this, input, options)
      }
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
    })
    try {
      await wait(() => window.chapterProbe.counts.reads > 0)
      await click('nav[aria-label="章节导航"] a[rel="next"]')
      assert.deepEqual(await page.evaluate(() => window.chapterProbe.counts), { reads: 1, views: 0, loaders: 0 })
      await page.evaluate(() => window.chapterProbe.release())
      await wait(() => location.pathname === '/read/b1/b1-c2' && document.querySelector('article[data-chapter-index="1"]') && !document.activeViewTransition && window.chapterProbe.counts.views > 0)
      assert.deepEqual(await page.evaluate(() => window.chapterProbe.counts), { reads: 1, views: 1, loaders: 0 })
    } finally {
      await page.evaluate(() => { window.chapterProbe.restore(); delete window.chapterProbe })
    }
    console.log('在途预取与翻章合并，只在进入后记录一次阅读')
  }
  async function heroReturn(fallback = false) {
    await visit('/')
    await motion('full')
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    const layout = await page.evaluate(() => {
      const hero = document.querySelector('[aria-label="首页推荐"]')
      const sides = [...document.querySelectorAll('aside[aria-label="精选专题"] a')]
      const bounds = hero.getBoundingClientRect()
      const [top, bottom] = sides.map(link => link.getBoundingClientRect())
      return {
        variants: [...hero.querySelectorAll('[data-hero-layout]')].map(link => link.dataset.heroLayout),
        distinct: sides.every(link => ![...hero.querySelectorAll('a')].some(slide => slide.href === link.href)),
        placed: innerWidth > 960
          ? top.left > bounds.right && top.bottom < bottom.top && Math.abs(bottom.bottom - bounds.bottom) < 2
          : top.top >= bounds.bottom - 1 && bottom.top >= bounds.bottom - 1 && Math.abs(top.top - bottom.top) < 2 && bottom.left > top.right,
        fullWidth: Math.abs(hero.querySelector('[data-active=true]').getBoundingClientRect().width - bounds.width) < 2,
      }
    })
    assert.deepEqual(layout, { variants: ['poster', 'cover', 'cover', 'text'], distinct: true, placed: true, fullWidth: true })
    await click('[aria-label="暂停轮播"]')
    await page.evaluate(() => {
      const track = document.querySelector('.hero-track')
      window.heroReplays = []
      track.addEventListener('animationstart', event => {
        if (event.target.closest('.hero-copy')) window.heroReplays.push(event.animationName)
      })
    })
    await click('[aria-label^="第 3 张："]')
    await wait(() => document.querySelector('[data-cover-area="hero-h3"][data-active="true"]') && !document.querySelector('.hero-track')?.hasAttribute('data-travelling'))
    assert.ok(await page.evaluate(() => {
      const track = document.querySelector('.hero-track')
      const current = track.querySelector('[data-active=true]')
      return Math.abs(current.getBoundingClientRect().left - track.getBoundingClientRect().left) < 2 && track.querySelectorAll('.hero-slide:not([inert])').length === 1
    }), 'Hero 切换应到达目标位置且只有当前推荐可聚焦')
    assert.deepEqual(await page.evaluate(() => window.heroReplays), [], '停靠后文案不应重新入场')
    await page.evaluate(() => {
      window.coverFlights = []
      window.coverReturns = []
      window.coverSource = document.querySelector('[data-cover-area="hero-h3"] [data-book-id]').getBoundingClientRect().toJSON()
      const observer = new MutationObserver(records => {
        for (const record of records) {
          if (record.target.hasAttribute('data-cover-return')) window.coverReturns.push(record.target.closest('[data-cover-area]')?.dataset.coverArea)
        }
      })
      observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-cover-return'] })
      window.coverFlightImages = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        if (this.hasAttribute('data-cover-flight')) {
          window.coverFlights.push([this.dataset.coverFlight, options.duration])
          window.coverFlightImages.push({ srcset: this.hasAttribute('srcset'), ok: this.complete && this.naturalWidth > 0, src: (this.currentSrc || this.src || '') })
        }
        return animate.call(this, frames, options)
      }
    })
    await click('[data-cover-area="hero-h3"] a')
    await wait(() => location.pathname === '/book/b2' && document.querySelector('[data-detail-cover]') && !document.activeViewTransition)
    await page.evaluate(() => history.back())
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
    await wait(() => location.pathname === '/' && document.querySelector('[aria-label="继续轮播"]') && !document.activeViewTransition)
    await wait(() => {
      const cover = document.querySelector('[data-cover-area="hero-h3"][data-active="true"] [data-book-id]')
      return cover && Math.abs(cover.getBoundingClientRect().left - window.coverSource.left) < 2 && !document.querySelector('[data-cover-return], [data-cover-transition], [data-cover-flight]')
    })
    const result = await page.evaluate(() => {
      const returned = document.querySelector('[data-cover-area="hero-h3"] [data-book-id]')
      const rect = returned.getBoundingClientRect()
      return { id: returned.dataset.bookId, visible: getComputedStyle(returned).visibility === 'visible' && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
        returns: window.coverReturns, flights: window.coverFlights }
    })
    assert.equal(result.id, 'b2')
    assert.equal(result.visible, true)
    if (fallback) {
      assert.deepEqual(result.flights, [['detail', 320], ['hero-h3', 320]])
      assert.ok(await page.evaluate(() => window.coverFlightImages.every(image => !image.srcset && image.ok)), '后备封面飞行必须使用已加载的图片')
    } else assert.deepEqual(result.returns, ['hero-h3'])
    console.log('首页布局、第三张往返和暂停状态', result)
    await observe()
    await wait(() => {
      const category = [...document.querySelectorAll('.breeze-featured-cat')].find(entry => entry.textContent.trim() === '科幻')
      if (!category || document.activeViewTransition) return false
      const rect = category.getBoundingClientRect()
      if (rect.top < 76 || rect.bottom > innerHeight - 80 || rect.left < 0 || rect.right > innerWidth) {
        category.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        return false
      }
      return category.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
    })
    await click('loc=role:button[name="科幻"]')
    await wait(() => document.querySelector('[data-cover-area="featured"] a[href="/book/b2"]') && !document.querySelector('[data-cover-area="featured"] a[href="/book/b1"]'))
    await page.evaluate(() => {
      document.querySelector('[data-cover-area="featured"]').scrollIntoView({ block: 'start', behavior: 'instant' })
      window.featuredScroll = scrollY
    })
    await click('[data-cover-area="featured"] a[href="/book/b2"] >> nth=0')
    await wait(() => location.pathname === '/book/b2' && document.querySelector('[data-detail-cover]') && !document.activeViewTransition)
    await page.evaluate(() => history.back())
    await wait(() => location.pathname === '/' && document.querySelector('[data-cover-area="featured"] a[href="/book/b2"]') && !document.activeViewTransition && !document.querySelector('[data-cover-return], [data-cover-transition], [data-cover-flight]'))
    const target = await page.evaluate(useFallback => useFallback ? window.coverFlights.at(-1)?.[0] : window.coverReturns.at(-1), fallback)
    assert.equal(target, 'featured', '同书第二次往返必须回到热门连载而非轮播')
    assert.ok(await page.evaluate(() => window.featuredScroll > 0 && Math.abs(scrollY - window.featuredScroll) < 2 && document.querySelector('.breeze-featured-cat[aria-pressed="true"]')?.textContent.includes('科幻')))
    if (fallback) {
      await page.evaluate(() => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector('[data-cover-flight="detail"]')) return
          observer.disconnect()
          window.interrupted = true
          history.back()
        })
        observer.observe(document.body, { childList: true })
      })
      await click('[data-cover-area="featured"] a[href="/book/b2"] >> nth=0')
      await wait(() => window.interrupted && location.pathname === '/' && document.querySelector('[data-cover-area="featured"] a[href="/book/b2"]') && !document.querySelector('[data-cover-flight], [data-cover-transition], [data-cover-return]'))
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-cover-area="featured"] [data-book-id="b2"]')).visibility), 'visible')
    }
    console.log('同书不同入口、筛选状态与滚动位置恢复通过', { fallback })
  }
  async function coverReturn() {
    await motion('full')
    const source = await page.evaluate(() => {
      const cover = document.querySelector('main [data-book-card]:has(a[href^="/book/"]) [data-book-id], main a[href^="/book/"] [data-book-id]')
      window.returnedBooks = []
      const observer = new MutationObserver(records => {
        for (const record of records) {
          if (record.target.hasAttribute('data-cover-return')) window.returnedBooks.push(record.target.dataset.bookId)
        }
      })
      observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-cover-return'] })
      return { url: location.href, id: cover.dataset.bookId }
    })
    await click(`main a[href="/book/${source.id}"] >> nth=0`)
    await wait(id => document.querySelector('[data-detail-cover]')?.dataset.bookId === id && !document.activeViewTransition, source.id)
    await page.evaluate(() => history.back())
    await wait(url => location.href === url && document.querySelector('main [data-book-id]') && !document.activeViewTransition && !document.querySelector('[data-detail-cover], [data-cover-return]'), source.url)
    assert.deepEqual(await page.evaluate(() => window.returnedBooks), [source.id], source.url)
    console.log(new URL(source.url).pathname, '封面往返通过')
  }
  async function journey(mode, fallback = false) {
    await visit('/')
    await motion(mode)
    await page.evaluate(() => {
      window.transitions = []
      window.entries = []
      window.directions = []
      window.handoffs = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        if (this.matches('main,article')) window.entries.push([this.tagName, options.duration])
        if (options?.id === 'reader-turn' && this.matches('[data-reader-live]')) {
          const old = document.querySelector('[data-reader-outgoing]')
          const row = { samples: 0, covered: true, replay: false, hidden: !!old?.inert && this.inert }
          window.handoffs.push(row)
          window.entries.push(['CHAPTER', options.duration])
          window.directions.push(frames[0].transform)
          const watch = new MutationObserver(() => {
            if (!old?.isConnected) { watch.disconnect(); return }
            if (!this.hasAttribute('data-reader-incoming')) row.covered = false
          })
          watch.observe(this.parentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-reader-incoming'] })
          const sample = () => {
            if (!old?.isConnected) return
            const opacity = Number(getComputedStyle(this).opacity)
            if (opacity > 0 && opacity < 1) row.samples++
            const bounds = old?.getBoundingClientRect()
            row.covered &&= !!old?.isConnected && getComputedStyle(old).opacity === '1' && bounds.top < innerHeight && bounds.bottom > 0
              && !!old.querySelector('.chapter-nav') && document.querySelectorAll('.chapter-comments').length <= 1
            row.replay ||= this.getAnimations({ subtree: true }).some(item => item.id === 'hf-reveal')
            requestAnimationFrame(sample)
          }
          requestAnimationFrame(sample)
        }
        return animate.call(this, frames, options)
      }
      if (!document.startViewTransition) return
      const transition = document.startViewTransition.bind(document)
      document.startViewTransition = (...args) => {
        const result = transition(...args)
        window.transitions.push(result.ready.then(() => document.getAnimations().some(animation =>
          animation.effect?.pseudoElement?.startsWith('::view-transition') && animation.effect.getComputedTiming().activeDuration > 0
        ), () => false))
        return result
      }
    })
    await click('section a[href="/book/b1"]:has(h3) >> nth=0')
    await text('段评精选')
    await wait(() => !document.activeViewTransition)
    // Cover names are applied only for the active navigation, never kept idle.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-book-id="b1"]')).viewTransitionName), 'none')
    await click('a[href="/read/b1/b1-c1"] >> nth=0')
    await wait(() => document.querySelector('article')?.innerText.includes('第一章 山中一日'))
    await wait(() => !document.activeViewTransition && JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}').b1?.chapterId === 'b1-c1')
    await page.evaluate(async () => { await document.fonts.ready })
    await wait(() => document.querySelector('nav[aria-label="章节导航"] a[rel="next"]')?.getBoundingClientRect().height > 0)
    await click('nav[aria-label="章节导航"] a[rel="next"]')
    await wait(() => location.pathname === '/read/b1/b1-c2' && document.querySelector('article[data-chapter-index="1"]') && !document.querySelector('[data-reader-outgoing]') && !document.activeViewTransition)
    const result = await page.evaluate(async () => ({
      native: await Promise.all(window.transitions), animations: window.entries,
      overflow: document.documentElement.scrollWidth - innerWidth,
      danmaku: !!document.querySelector('.danmaku-layer'),
    }))
    console.log(mode, fallback ? '无原生接口' : '', result)
    assert.deepEqual(result.native, mode === 'full' && !fallback ? [true, true] : [])
    const expected = mode === 'off' ? [] : fallback ? [['MAIN', 280], ['ARTICLE', 280], ['CHAPTER', 240]] : [['CHAPTER', 240]]
    assert.deepEqual(result.animations, expected)
    assert.ok(result.overflow <= 0, `页面横向溢出 ${result.overflow}px`)
    if (mode !== 'full') assert.equal(result.danmaku, false)
    await click('nav[aria-label="章节导航"] a[rel="prev"]')
    await wait(() => location.pathname === '/read/b1/b1-c1' && document.querySelector('article')?.innerText.includes('第一章 山中一日'))
    await wait(() => !document.querySelector('[data-reader-outgoing]'))
    assert.deepEqual(await page.evaluate(() => window.directions), mode === 'full' ? ['translateX(12px)', 'translateX(-12px)'] : [])
    const handoffs = await page.evaluate(() => window.handoffs)
    assert.equal(handoffs.length, mode === 'full' ? 2 : 0)
    for (const turn of handoffs) assert.ok(turn.hidden && turn.covered && turn.samples >= 2 && !turn.replay, JSON.stringify(turn))
    await page.evaluate(() => history.go(-3))
    await wait(() => location.pathname === '/book/b1' && document.querySelector('[data-detail-cover]') && !document.activeViewTransition)
    await page.evaluate(() => history.back())
    await wait(() => location.pathname === '/' && document.querySelector('[aria-label="首页推荐"]') && !document.activeViewTransition && !document.querySelector('[data-cover-flight], [data-cover-return], [data-cover-transition]'))
    const returned = await page.evaluate(async () => ({ native: await Promise.all(window.transitions), animations: window.entries }))
    const back = fallback ? [['MAIN', 260], ['MAIN', 260]] : []
    assert.deepEqual(returned.animations, [...expected, ...expected.slice(-1), ...back])
    if (mode === 'full' && !fallback) assert.deepEqual(returned.native, [true, true, true, true])
    else assert.ok(!returned.native.some(Boolean), '关闭和备用模式不应播放原生快照动画')
  }
  await mobile()
  await media('no-preference')
  await settings('开启', 'full', true)
  await media('reduce')
  await motion('off')
  await openSettings(page)
  await wait(() => document.querySelector('.settings-motion input[role="switch"]:disabled:not(:checked)'))
  await page.keyboard.press('Escape')
  await wait(() => !document.querySelector('[role="dialog"]'))
  await media('no-preference')
  await motion('full')
  await visit('/browse')
  await click('button[aria-label="筛选"]')
  await click('loc=role:button[name="连载中"]')
  await wait(() => [...document.querySelectorAll('button.filter-choice[aria-pressed="true"]')].some(button => button.textContent === '连载中'))
  assert.equal(await page.evaluate(() => location.search), '')
  await button('应用筛选')
  await wait(() => location.search.includes('status=serial') && !document.querySelector('[role="dialog"]'))
  await observe()
  await page.fill('input[aria-label="在书库中搜索"]', '青崖')
  await page.press('input[aria-label="在书库中搜索"]', 'Enter')
  await wait(() => new URLSearchParams(location.search).get('q') === '青崖' && document.querySelector('main [data-book-id="b1"]'))
  await click('[aria-label="列表视图"]')
  await page.reload()
  await ready()
  await wait(() => document.querySelector('[aria-label="列表视图"][aria-pressed="true"]'))
  await click('[aria-label="网格视图"]')
  await visit('/book/b1')
  await observe()
  await page.fill('input[aria-label="搜索章节"]', '山中一日')
  await wait(() => document.querySelectorAll('.detail-directory .chapter-list a').length === 1)
  await page.evaluate(() => document.querySelector('.detail-directory .chapter-list a').scrollIntoView({ block: 'center', behavior: 'instant' }))
  await click('.detail-directory .chapter-list a[href="/read/b1/b1-c1"]')
  await wait(() => document.querySelector('article[data-chapter-index="0"]'))
  await wait(() => !document.activeViewTransition)
  await click('[aria-label="纯净阅读 (F)"]')
  await wait(() => document.querySelector('[data-quiet]') && !document.querySelector('.danmaku-layer, [data-comments]'))
  await click('nav[aria-label="章节导航"] a[rel="next"]')
  await wait(() => document.querySelector('[data-quiet] article[data-chapter-index="1"]'))
  await wait(() => !document.activeViewTransition && JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}').b1?.chapterId === 'b1-c2')
  await page.evaluate(() => [...document.querySelectorAll('[data-quiet] button')].find(item => item.textContent === '退出纯净阅读').scrollIntoView({ block: 'center', behavior: 'instant' }))
  await button('退出纯净阅读')
  await wait(() => !document.querySelector('[data-quiet]') && JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}').b1?.chapterId === 'b1-c2')
  await visit('/shelf')
  await wait(() => document.querySelector('[data-cover-area="resume"] a[href="/read/b1/b1-c2"]'))
  console.log('手机组合筛选、视图偏好、章节搜索、纯净翻章与游客续读通过')
  await visit('/')
  await click('button:has-text("站内消息")')
  await wait(() => document.querySelector('main [aria-expanded="true"]'))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await visit('/settings')
  await section('阅读')
  await text('默认字体')
  await click('[data-site-header] button[aria-label="设置"]')
  await text('界面动效')
  assert.equal(await page.evaluate(() => document.querySelector('[role="dialog"]')), null)
  await click('[data-site-header] button[aria-label="搜索"]')
  await wait(() => document.querySelector('[data-slot="command-input"]'))
  await observe()
  await page.fill('[data-slot="command-input"]', '雾岛')
  await wait(() => document.querySelector('[role="dialog"] [data-book-id="b3"]'))
  await click('[role="dialog"] [data-book-id="b3"]')
  await wait(() => location.pathname === '/book/b3' && document.querySelector('[data-detail-cover]'))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('手机公告、设置深链和跨页书库搜索通过')
  await media('no-preference')
  await motion('full')
  await heroReturn()
  await settings('关闭', 'off', true)
  await journey('off')
  const navigation = { page, visit, observe, wait }
  await checkHomeReveal(navigation, 'off')
  await checkNavigation(navigation, 'off')
  await checkParagraphReveals('off')
  await checkTextResume()
  await desktop()
  await media('no-preference')
  await settings('开启', 'full', true)
  await checkParagraphReveals('full')
  await checkPendingChapter()
  await checkRapidChapters()
  await visit('/read/b1/b1-c1?entry=start')
  await page.evaluate(async () => {
    await document.fonts.ready
    window.readerGeometry = () => {
      const paragraph = document.querySelector('[data-para="1"]')
      const { x, y, width, height } = paragraph.getBoundingClientRect()
      const line = getComputedStyle(paragraph.querySelector('.reader-para-text'))
      return [scrollY, x, y, width, height, line.backgroundSize, line.backgroundImage]
    }
  })
  const geometry = await page.evaluate(() => window.readerGeometry())
  assert.ok(await page.evaluate(() => {
    const paragraphs = [...document.querySelectorAll('.reader-para')]
    return !document.querySelector('.reader-hot, .reader-margin-note') && paragraphs.every(paragraph => {
      const counts = paragraph.querySelectorAll('.reader-para-count')
      if (!paragraph.hasAttribute('data-comments')) return !counts.length
      if (counts.length !== 1 || !(Number(counts[0].textContent) > 0)) return false
      const end = counts[0].previousElementSibling.getBoundingClientRect()
      const badge = counts[0].getBoundingClientRect()
      return badge.left >= end.right && badge.left - end.right < 8 && badge.top < end.bottom && badge.bottom > end.top
    })
  }), '段评数必须紧跟段尾文字')
  await click('[data-para="1"] .reader-para-count')
  await wait(() => document.querySelector('[data-reader-panel="discussion"] [data-discussion="1"]'))
  assert.deepEqual(await page.evaluate(() => window.readerGeometry()), geometry)
  assert.ok(await page.evaluate(() => {
    const paragraph = document.querySelector('[data-para="2"]')
    const bounds = paragraph.getBoundingClientRect()
    return !document.querySelector('[data-slot="drawer-overlay"]') && !paragraph.closest('[aria-hidden="true"]') &&
      paragraph.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2))
  }))
  await click('[data-para="2"]')
  await wait(() => document.querySelector('[data-discussion="2"]'))
  assert.equal(await page.evaluate(() => document.querySelectorAll('[data-reader-panel]').length), 1)
  await click('[aria-label="关闭段评"]')
  await wait(() => !document.querySelector('[data-reader-panel]'))
  assert.deepEqual(await page.evaluate(() => window.readerGeometry()), geometry)
  console.log('桌面段评连续切段、正文位置和虚线一致性通过')
  await visit('/browse')
  await click('button[aria-label="筛选"]')
  await page.evaluate(() => {
    window.chipTransitions = []
    document.addEventListener('transitionrun', event => {
      if (event.target.closest('.filter-choice')) window.chipTransitions.push(event.propertyName)
    })
  })
  await click('loc=role:button[name="连载中"]')
  await wait(() => window.chipTransitions.some(name => name.endsWith('radius')) && window.chipTransitions.includes('background-color'))
  await wait(() => [...document.querySelectorAll('button.filter-choice[aria-pressed="true"]')].some(button => button.textContent === '连载中'))
  await click('loc=role:button[name="已完结"]')
  await click('loc=role:button[name="连载中"]')
  await wait(() => [...document.querySelectorAll('button.filter-choice')].every(button => {
    if (!['已完结', '连载中'].includes(button.textContent)) return true
    return button.getAttribute('aria-pressed') === String(button.textContent === '连载中')
  }))
  await media('no-preference')
  await heroReturn()
  await journey('full')
  await checkHomeReveal(navigation, 'native')
  await checkNavigation(navigation, 'native')
  await visit('/browse')
  await click('[aria-label="网格视图"]')
  assert.equal(await page.evaluate(() => document.querySelectorAll('main [data-book-card] button[aria-haspopup="dialog"]').length), 0)
  await click('main [data-book-card] a:has([data-book-id]) >> nth=0')
  await wait(() => location.pathname.startsWith('/book/') && document.querySelector('[data-detail-cover]') && !document.activeViewTransition)
  await click('button:has([data-detail-cover])')
  await wait(() => document.querySelector('.pswp--open .pswp__button--zoom'))
  await click('.pswp__button--zoom')
  await wait(() => document.querySelector('.pswp--zoomed-in'))
  await click('.pswp__button--zoom')
  await wait(() => !document.querySelector('.pswp--zoomed-in'))
  await page.keyboard.press('Escape')
  await wait(() => !document.querySelector('.pswp'))
  await page.evaluate(() => history.back())
  await wait(() => location.pathname === '/browse' && !document.activeViewTransition)
  assert.equal(new URL(await page.url()).pathname, '/browse')
  await click('[aria-label="列表视图"]')
  await coverReturn()
  assert.equal(await page.evaluate(() => document.querySelector('[aria-label="列表视图"]').getAttribute('aria-pressed')), 'true')
  await visit('/search')
  await observe()
  await page.fill('main input', '青崖')
  await page.press('main input', 'Enter')
  await wait(() => document.querySelector('main [data-book-id="b1"]'))
  await coverReturn()
  const disabled = await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(document, 'startViewTransition', {value:undefined})",
  })
  try {
    await heroReturn(true)
    await journey('full', true)
    await checkHomeReveal(navigation, 'WAAPI')
    await checkNavigation(navigation, 'WAAPI')
  }
  finally { await page.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: disabled.identifier }) }
  await media('reduce')
  await motion('off')
  await media('no-preference')
  await settings('开启', 'full')
  await page.cdp('Emulation.setEmulatedMedia', { features: [] })
  await visit('/browse')
  const firstPageIds = await page.evaluate(() => [...document.querySelectorAll('[data-book-id]')].map((element) => element.dataset.bookId))
  await click('a[aria-label="下一页"]')
  await wait(() => new URLSearchParams(location.search).get('page') === '2')
  await wait((previous) => [...document.querySelectorAll('[data-book-id]')].some((element) => !previous.includes(element.dataset.bookId)), firstPageIds)
  await visit('/book/b1')
  const pageInput = 'input[aria-label="目录页码"]'
  await observe()
  await page.fill(pageInput, '2')
  await page.press(pageInput, 'Enter')
  await text('2 /')
  await click('a[href="/read/b1/b1-c101"]')
  await wait(() => location.pathname === '/read/b1/b1-c101' && !!document.querySelector('article h1'))
  await click('[aria-label="目录 (T)"]')
  await text('2 /')
  await wait(() => document.querySelector('[data-reader-panel="toc"]')?.dataset.vaulDrawerDirection === 'left')
  const readerScroll = await page.evaluate(() => scrollY)
  await observe()
  await page.fill(pageInput, '0')
  await page.press(pageInput, 'Enter')
  await wait(() => document.querySelector('input[aria-label="目录页码"]:invalid') && document.querySelector('.toc-rows a[aria-current]'))
  await button('上一页目录')
  await wait(() => document.querySelector('.toc-rows a')?.pathname === '/read/b1/b1-c1')
  await click('[data-reader-panel="toc"] button[aria-label="倒序"]')
  await wait(() => document.querySelector('.toc-rows a') && document.querySelector('.toc-rows a').pathname !== '/read/b1/b1-c1')
  await observe()
  await page.fill('[data-reader-panel="toc"] input[placeholder="搜索章节或卷名"]', '山中一日')
  await wait(() => document.querySelectorAll('.toc-rows a').length === 1 && document.querySelector('.toc-rows a')?.pathname === '/read/b1/b1-c1')
  await button('当前章节')
  await wait(() => {
    const panel = document.querySelector('[data-reader-panel="toc"]')
    const target = panel.querySelector('a[aria-current]')?.getBoundingClientRect()
    const viewport = panel.querySelector('[data-slot="scroll-area-viewport"]').getBoundingClientRect()
    return panel.querySelector('button[aria-label="正序"]') && !panel.querySelector('input').value && target && target.top >= viewport.top && target.bottom <= viewport.bottom
  })
  assert.equal(await page.evaluate(() => scrollY), readerScroll)
  await page.press('[data-reader-panel="toc"]', 'Escape')
  await wait(() => !document.querySelector('[role="dialog"]') && JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}').b1?.chapterId === 'b1-c101')
  await click('a[href="/book/b1#chapter-b1-c101"]')
  await wait(() => {
    const rect = document.getElementById('chapter-b1-c101')?.getBoundingClientRect()
    return rect && rect.top > 0 && rect.bottom < innerHeight
  })
  await visit('/book/b1')
  await click('button:has-text("读至 101 章")')
  await wait(() => document.activeElement?.getAttribute('href') === '/read/b1/b1-c101')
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
    await click('loc=role:button[name="登录 / 注册"]')
    await fill('#login-name', account)
    await fill('#login-password', secret)
    await page.press('#login-password', 'Enter')
    await page.waitForSelector('[aria-label="账号菜单"]')
  }
  await visit('/creator')
  if (await page.evaluate(() => !!document.querySelector('[aria-label="账号菜单"]'))) {
    await wait(() => document.querySelector('[aria-label="账号菜单"]') || !localStorage.getItem('zhiyuan-session-id'))
    if (await page.evaluate(() => !!document.querySelector('[aria-label="账号菜单"]'))) await logout()
    await visit('/creator')
  }
  await click('loc=role:button[name="登录 / 注册"]')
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
    return dialog.scrollWidth <= dialog.clientWidth && dialog.clientHeight <= innerHeight && !document.querySelector('[aria-label="账号菜单"]') && !localStorage.getItem('zhiyuan-api-token')
  }), true)
  await fill('#reg-confirm', password)
  await page.press('#reg-confirm', 'Enter')
  await page.waitForSelector('#author-statement')
  await visit('/community')
  await button('创建书单')
  await page.fill('input[placeholder="书单标题"]', '海风试读书单')
  await page.fill('[data-slot="command-input"]', '青崖')
  await wait(() => [...document.querySelectorAll('[cmdk-item]')].some((item) => item.textContent.includes('青崖白鹿')))
  await click('[cmdk-item]:has-text("青崖白鹿")')
  await page.fill('[aria-label="青崖白鹿 推荐语"]', '海边阅读的温柔仙侠故事。')
  await click('button:text-is("创建（1 本）")')
  await wait(() => new URLSearchParams(location.search).has('list') && location.hash.startsWith('#list-'))
  await click('summary:text-is("逐本推荐与内容提醒")')
  await text('海边阅读的温柔仙侠故事。')
  await page.reload()
  await ready()
  if (await page.evaluate(() => !document.querySelector('main details[open]'))) await click('summary:text-is("逐本推荐与内容提醒")')
  await text('海边阅读的温柔仙侠故事。')
  const bottom = await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
    return scrollY
  })
  await click('[data-site-header] button[aria-label="账号菜单"]')
  await wait(() => document.querySelector('.account-menu[data-open]'))
  assert.ok(await page.evaluate(start => {
    const avatar = document.querySelector('.breeze-account')
    const bounds = avatar.getBoundingClientRect()
    return Math.abs(scrollY - start) < 2 && !document.body.hasAttribute('data-scroll-locked') &&
      avatar.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))
  }, bottom), '打开账号菜单应保留滚动位置和头像')
  await click('.breeze-bell')
  await wait(() => document.querySelector('.notification-popover[data-open]') && !document.querySelector('.account-menu'))
  await page.keyboard.press('Escape')
  await wait(() => !document.querySelector('.notification-popover'))
  await wait(() => document.activeElement === document.querySelector('.breeze-bell'))
  assert.ok(await page.evaluate(start => Math.abs(scrollY - start) < 2, bottom), '通知关闭后焦点回到铃铛且页面不跳动')
  await page.press('[data-site-header] button[aria-label="账号菜单"]', 'Enter')
  await click('.account-menu a[href^="/u/"]')
  await wait(() => location.pathname.startsWith('/u/'))
  await text('我的阅读足迹')
  await wait(() => document.querySelector('[aria-label="每日阅读时长"]')?.childElementCount === 90)
  await page.reload()
  await ready()
  await button('更换横幅')
  await click('loc=role:button[name="盛夏微风"]')
  await wait(() => document.querySelector('[alt="盛夏微风"]')?.getAttribute('src') === '/breeze/summer.webp' && !document.querySelector('[role="dialog"]'))
  await page.reload()
  await ready()
  await wait(() => document.querySelector('[alt="盛夏微风"]')?.getAttribute('src') === '/breeze/summer.webp')
  console.log('逐本推荐书单持久化、个人阅读足迹和横幅持久化通过')
  await desktop()
  await button('编辑资料')
  await wait(() => {
    const body = document.querySelector('.settings-dialog .settings-body')
    return body?.querySelector('#s-name') && body.scrollHeight > body.clientHeight && !body.closest('[role="dialog"]').getAnimations().length
  })
  assert.ok(await page.evaluate(() => {
    const navigation = document.querySelector('.settings-dialog .m3e-navigation-drawer')
    const body = document.querySelector('.settings-dialog .settings-body')
    const top = navigation.getBoundingClientRect().top
    body.scrollTop = body.scrollHeight
    return navigation.querySelectorAll('button').length === 4 && body.scrollTop > 0 && navigation.getBoundingClientRect().top === top
  }))
  await section('通知')
  await text('通知类型')
  assert.equal(await page.evaluate(() => document.querySelector('.settings-dialog .settings-body').scrollTop), 0)
  await click('[aria-label="关闭设置"]')
  await wait(() => !document.querySelector('[role="dialog"]'))
  await mobile()
  await visit('/settings')
  await text('@' + handle)
  async function accountButton(label) {
    await wait(name => {
      const target = [...document.querySelectorAll('.settings-page button')].find(item => item.textContent.trim() === name)
      if (!target) return false
      target.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      const rect = target.getBoundingClientRect()
      return target.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
    }, label)
    await button(label)
  }
  await accountButton('修改密码')
  const newPassword = 'new-' + crypto.randomUUID()
  await fill('#current-password', 'incorrect')
  await fill('#change-password', newPassword)
  await fill('#change-confirm', newPassword)
  await accountButton('确认修改密码')
  await text('当前密码不正确')
  await fill('#current-password', password)
  await accountButton('确认修改密码')
  await text('密码已更新')
  await fill('#tieba-name', '书友' + handle)
  await page.setInputFiles('form:has(#tieba-name) input[type="file"]', [fileURLToPath(new URL('../public/tieba/tieba_yum.png', import.meta.url))])
  assert.ok(await page.evaluate(() => {
    const submit = document.querySelector('#tieba-name').form.querySelector('button[type="submit"]')
    submit.scrollIntoView({ block: 'end', behavior: 'instant' })
    const rect = submit.getBoundingClientRect()
    return submit.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
  }), '手机底栏遮挡了提交按钮')
  await button('提交资料')
  await text('资料已提交，等待管理员审核')
  await desktop()
  await visit('/creator')
  await fill('#author-statement', '我准备创作一本关于海边书店与夏日相遇的原创长篇小说，计划每周更新两章。')
  await click('loc=role:button[name="刷新申请结果"]')
  await wait(() => !document.querySelector('#author-statement')?.disabled && document.querySelector('#author-statement')?.value.includes('海边书店'))
  await click('loc=role:button[name="提交作者申请"]')
  await text('等待管理员审核')
  await logout()
  await login('admin', 'demo1234')
  await visit('/admin')
  await text('吧友审核')
  await click('loc=role:tab[name="吧友审核"]')
  await text('贴吧昵称：书友' + handle)
  await button('查看审核截图')
  await wait(() => document.querySelector('img[alt="待审贴吧截图"]')?.naturalWidth > 0)
  await button('通过审核')
  await text('贴吧资料审核已通过')
  await text('作者审核')
  await click('loc=role:tab[name="作者审核"]')
  await text(username)
  const approval = await page.evaluate(name => [...document.querySelectorAll('article button')]
    .filter(item => item.textContent === '通过认证')
    .findIndex(item => item.closest('article').querySelector('h3')?.textContent.includes(name)), username)
  assert.ok(approval >= 0, '未找到本次提交的作者申请')
  await click(`article button:text-is("通过认证") >> nth=${approval}`)
  await text('已通过作者认证')
  await logout()
  await login(handle, newPassword)
  await visit('/creator')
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
  await click('.notification-popover .notice-open:has-text("作者认证已通过")')
  await page.waitForSelector('[data-slot="popover-content"]', { state: 'hidden' })
  await wait(() => location.pathname === '/creator' && performance.getEntriesByType('resource').some(entry => /\/notifications\/[^/]+\/read$/.test(entry.name)))
  const notices = await page.fetch('/api/v1/notifications/inbox')
  assert.ok(notices.ok && JSON.parse(notices.body).data.items.some(item => item.title === '作者认证已通过' && item.read))
  await button('创建新作品')
  await fill('#book-title', username)
  await fill('#book-synopsis', '在一个夏日的午后，海边书店收到一封寄给未来的信，故事由此开始。')
  await button('创建作品')
  await fill('#ch-title', '第一章 海风来信')
  await fill('textarea[placeholder^="在这里写作"]', '海风掀起了书页。\n她将信封放在窗前。')
  await button('保存草稿')
  await text('草稿已保存')
  await text('已与云端同步')
  await button('阅读预览')
  await wait(() => document.querySelector('[role="dialog"] article')?.textContent.includes('她将信封放在窗前。'))
  await page.keyboard.press('Escape')
  await wait(() => !document.querySelector('[role="dialog"]'))
  await fill('textarea[placeholder^="在这里写作"]', '海风掀起了书页。\n她将信封放在窗前。\n远处传来潮声。')
  await text('已与云端同步')
  await button('历史版本')
  await wait(() => !!document.querySelector('[role="dialog"] time'))
  await click('[role="dialog"] button:has(time)')
  await wait(() => document.querySelector('[role="dialog"] article')?.textContent.includes('她将信封放在窗前。'))
  await page.keyboard.press('Escape')
  await wait(() => !document.querySelector('[role="dialog"]'))
  await button('发布章节')
  await text('章节已发布')
  const savedBookPath = await page.evaluate(() => [...document.querySelectorAll('a')].find(link => link.textContent.trim() === '查看书页')?.pathname)
  assert.ok(savedBookPath?.startsWith('/book/'))
  await visit('/creator?tab=outline&book=' + encodeURIComponent(savedBookPath.split('/').at(-1)))
  const chapterChoice = '[aria-label="选择章节 第一章 海风来信"]'
  await click(chapterChoice)
  await fill('input[list="existing-volumes"]', '第一卷 海风')
  await button('移入分卷')
  await button('确认移入分卷')
  await wait(() => !!document.querySelector('li [title="第一卷 海风"]'))
  await click(chapterChoice)
  await button('移入回收站')
  await button('确认移入回收站')
  await text('暂无已发布章节')
  await button('回收站 · 1')
  await click(chapterChoice)
  await button('恢复章节')
  await button('确认恢复章节')
  await text('回收站为空')
  await visit(savedBookPath)
  await text('第一卷 海风')
  console.log('分卷、回收与原章恢复通过')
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
  await media('no-preference')
  await visit('/shelf')
  await text(username)
  await coverReturn()
  await page.cdp('Emulation.setEmulatedMedia', { features: [] })
  await click('a:text-is("开始") >> nth=0')
  await text('她将信封放在窗前。')
  await wait(() => performance.getEntriesByType('resource').some((item) => item.name.endsWith('/view')))
  await visit('/shelf')
  await text('继续')
  await wait(() => document.querySelector('[data-cover-area="resume"]'))
  await click('[aria-label^="管理《"] >> nth=0')
  await text('书架设置')
  await page.keyboard.press('Escape')
  await wait(() => !document.querySelector('[role="dialog"]') && document.activeElement?.matches('[aria-label^="管理《"]'))
  const otherShelf = await task.newPage()
  try {
    await otherShelf.goto(base + '/shelf')
    await otherShelf.waitForSelector('[aria-label^="管理《"]')
    await otherShelf.snapshot({ scope: 'full_page' })
    await otherShelf.click('[aria-label^="管理《"] >> nth=0')
    await otherShelf.waitForSelector('[role="dialog"] input[list]')
    await otherShelf.snapshot()
    await otherShelf.fill('[role="dialog"] input[list]', '睡前阅读')
    await click('[aria-label^="管理《"] >> nth=0')
    await button('已读完')
    await click('[role="dialog"] [aria-label="新章提醒"] >> nth=0')
    await click('[role="dialog"] button[type="submit"]')
    await text('书架设置已保存')
    await otherShelf.waitForFunction(() => document.querySelector('[role="dialog"] button[aria-pressed="true"]')?.innerText === '已读完')
    assert.equal(await otherShelf.evaluate(() => document.querySelector('[role="dialog"] input[list]').value), '睡前阅读')
    await otherShelf.snapshot()
    await otherShelf.click('[role="dialog"] button[type="submit"]')
    await text('睡前阅读 · 已读完 · 已静音')
  } finally { await otherShelf.close() }
  console.log('书架弹窗焦点恢复、跨标签页修改合并通过')
  await visit('/shelf')
  await text('睡前阅读 · 已读完 · 已静音')
  await fill('input[aria-label="搜索收藏"]', '不匹配的检索条件')
  await text('没有匹配的收藏')
  await button('重置')
  await text('睡前阅读 · 已读完 · 已静音')
  await visit('/history')
  await text('第一章 海风来信')
  await checkPersonalLayout(navigation)
  await visit('/')
  await wait(() => document.querySelector('[aria-label="我的阅读"] a[href^="/read/"]'))
  await visit('/shelf')
  await text('睡前阅读 · 已读完 · 已静音')
  console.log('书架偏好、筛选、独立历史和首页续读通过')
  await click('loc=role:tab[name="历史"]')
  await button('清空阅读历史')
  await button('取消')
  await wait(() => !document.querySelector('[role="dialog"]') && document.querySelector('[data-cover-area="resume"]'))
  const unreadBefore = await page.evaluate(() => document.querySelector('[aria-label^="通知"]')?.getAttribute('aria-label'))
  const realtimeTitle = 'SSE 实时通知验证 ' + Date.now()
  assert.equal(await page.evaluate(async (title) => {
    const response = await fetch('/api/v1/notifications/test', {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-session-mode': 'cookie', 'x-session-id': localStorage.getItem('zhiyuan-session-id') },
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
  await text('把喜欢的故事放进书架')
  assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(username))
  console.log('注册、认证、通知、投稿、收藏与退出隔离通过')
  const { checkEditorial } = await import('./editorial-smoke.mjs')
  await checkEditorial({ base, page, adminPassword: 'demo1234' })
  const { checkInbox } = await import('./inbox-smoke.mjs')
  await checkInbox({ base, page, login, logout, visit, button, text, fill, click, observe, wait, mobile, desktop })
  console.log('Browser smoke passed')
}
