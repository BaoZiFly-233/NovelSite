import { readdir, readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import path from 'node:path'

/**
 * 逐路由冷启动预算：按构建清单统计首页、书库、详情与阅读页首屏实际会预加载的
 * JS/CSS（含静态 import 闭包），避免把未访问路由和懒加载弹窗算入同一份总量。
 */
const assetsDir = path.resolve(import.meta.dirname, '../build/client/assets')
const files = await readdir(assetsDir)
const manifestFile = files.find(file => /^manifest-.*\.js$/.test(file))
assert.ok(manifestFile, 'Missing React Router client manifest')
const manifestSource = await readFile(path.join(assetsDir, manifestFile), 'utf8')
const manifest = JSON.parse(manifestSource.slice(manifestSource.indexOf('{'), manifestSource.lastIndexOf('}') + 1))

const routes = {
  home: ['root', 'routes/shell', 'routes/home'],
  browse: ['root', 'routes/shell', 'routes/browse'],
  book: ['root', 'routes/shell', 'routes/book'],
  read: ['root', 'routes/shell', 'routes/read'],
  settings: ['root', 'routes/shell', 'routes/settings'],
  creator: ['root', 'routes/shell', 'routes/creator'],
}
const budgets = {
  home: { jsRaw: 770_000, jsGzip: 275_000, cssRaw: 470_000, cssGzip: 128_000 },
  browse: { jsRaw: 800_000, jsGzip: 285_000, cssRaw: 470_000, cssGzip: 128_000 },
  book: { jsRaw: 890_000, jsGzip: 325_000, cssRaw: 470_000, cssGzip: 128_000 },
  read: { jsRaw: 860_000, jsGzip: 305_000, cssRaw: 390_000, cssGzip: 75_000 },
  settings: { jsRaw: 820_000, jsGzip: 297_000, cssRaw: 470_000, cssGzip: 128_000 },
  creator: { jsRaw: 880_000, jsGzip: 313_000, cssRaw: 470_000, cssGzip: 128_000 },
}

const cache = new Map()
async function assetSize(asset) {
  if (cache.has(asset)) return cache.get(asset)
  const filename = asset.replace(/^\/assets\//, '')
  const buffer = await readFile(path.join(assetsDir, filename))
  const value = { raw: buffer.length, gzip: gzipSync(buffer).length }
  cache.set(asset, value)
  return value
}

async function coldStart(routeIds) {
  const seen = new Set()
  const queue = []
  for (const id of routeIds) {
    const route = manifest.routes[id]
    assert.ok(route, `Missing route in manifest: ${id}`)
    queue.push(route.module, ...(route.imports ?? []), ...(route.css ?? []))
  }
  while (queue.length) {
    const asset = queue.pop()?.split(/[?#]/, 1)[0]
    if (!asset || seen.has(asset)) continue
    seen.add(asset)
    if (!asset.endsWith('.js')) continue
    const source = await readFile(path.join(assetsDir, asset.replace(/^\/assets\//, '')), 'utf8')
    for (const match of source.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) queue.push(`/assets/${match[1]}`)
  }
  if (routeIds.includes('routes/read')) {
    const deferred = /\/(?:CommentThread|ParaCommentPanel|ReaderSettingsPanel|TocSheet|photo-viewer)-/
    assert.ok(![...seen].some(asset => deferred.test(asset)), '阅读首屏不应依赖评论、图集或侧栏')
  }
  let jsRaw = 0, jsGzip = 0, cssRaw = 0, cssGzip = 0, jsFiles = 0, cssFiles = 0
  for (const asset of seen) {
    const size = await assetSize(asset)
    if (asset.endsWith('.css')) { cssRaw += size.raw; cssGzip += size.gzip; cssFiles += 1 }
    else if (asset.endsWith('.js')) { jsRaw += size.raw; jsGzip += size.gzip; jsFiles += 1 }
  }
  return { jsFiles, cssFiles, jsRaw, jsGzip, cssRaw, cssGzip }
}

let failed = false
for (const [name, routeIds] of Object.entries(routes)) {
  const result = await coldStart(routeIds)
  const budget = budgets[name]
  assert.ok(result.jsFiles <= 60, `${name} 首屏脚本过多：${result.jsFiles}`)
  const report = { route: name, ...result, budget }
  console.log(JSON.stringify(report))
  for (const key of ['jsRaw', 'jsGzip', 'cssRaw', 'cssGzip']) {
    if (result[key] > budget[key]) {
      failed = true
      console.error(`${name} ${key} ${result[key]} exceeds budget ${budget[key]}`)
    }
  }
}
if (failed) process.exit(1)
