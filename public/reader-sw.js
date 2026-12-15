const VERSION = 'novelsite-reader-v5'
const PAGE_CACHE = VERSION + '-pages'
const ASSET_CACHE = VERSION + '-assets'
const FONT_CACHE = VERSION + '-fonts'
const CHAPTER_CACHE = VERSION + '-chapters'
const LIFETIME = 24 * 60 * 60 * 1000
const PREWARM_CONCURRENCY = 3
const PREWARM_MAX = 160
const libraries = new Map()
const prewarming = new Set()
let writes = Promise.resolve()

function pruneClients(now = Date.now()) {
  for (const [id, entry] of libraries) if (now - entry.touchedAt > LIFETIME) libraries.delete(id)
}

function hasActiveLibrary() {
  for (const entry of libraries.values()) if (entry.bookIds.size > 0) return true
  return false
}

function saveDataEnabled() {
  const connection = self.navigator && self.navigator.connection
  return !!connection && connection.saveData === true
}

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('novelsite-reader-') && ![PAGE_CACHE, ASSET_CACHE, FONT_CACHE, CHAPTER_CACHE].includes(name)) await caches.delete(name)
  await self.clients.claim()
})()))

self.addEventListener('message', (event) => {
  pruneClients()
  if (event.data?.type !== 'library' || !Array.isArray(event.data.bookIds) || !event.source?.id) return
  const bookIds = event.data.bookIds.filter((id) => typeof id === 'string').slice(0, 200)
  libraries.set(event.source.id, { bookIds: new Set(bookIds), touchedAt: Date.now() })
  if (!bookIds.length || saveDataEnabled()) return
  const assets = Array.isArray(event.data.assets) ? event.data.assets.slice(0, 160) : []
  event.waitUntil(prewarmAssets(assets).catch(() => {}))
})

async function trimCache(name, maximum) {
  const task = writes.catch(() => {}).then(async () => {
    const cache = await caches.open(name)
    const keys = await cache.keys()
    for (const key of keys.slice(0, Math.max(0, keys.length - maximum))) await cache.delete(key)
  })
  writes = task
  await task
}

async function store(name, request, response, maximum, cleanup = true) {
  const headers = new Headers(response.headers)
  headers.set('x-offline-stored-at', String(Date.now()))
  // 流式转发响应体到 CacheStorage，避免大字体/脚本整段 arrayBuffer 驻留内存。
  const stored = new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  const task = writes.catch(() => {}).then(async () => {
    const cache = await caches.open(name)
    await cache.delete(request)
    await cache.put(request, stored)
    if (cleanup) {
      const keys = await cache.keys()
      for (const key of keys.slice(0, Math.max(0, keys.length - maximum))) await cache.delete(key)
    }
  })
  writes = task
  await task
}

async function prewarmAssets(assets) {
  if (saveDataEnabled()) return
  const urls = []
  const seen = new Set()
  for (const raw of assets) {
    let url
    try { url = new URL(raw, self.location.origin) } catch { continue }
    if (url.origin !== self.location.origin || !/^\/assets\/.*\.(js|css)$/.test(url.pathname)) continue
    if (seen.has(url.href) || prewarming.has(url.href)) continue
    seen.add(url.href)
    urls.push(url)
  }
  if (!urls.length) return
  for (const url of urls) prewarming.add(url.href)
  try {
    const cache = await caches.open(ASSET_CACHE)
    let cursor = 0
    let storedAny = false
    const worker = async () => {
      while (cursor < urls.length) {
        const url = urls[cursor++]
        const request = new Request(url.href)
        if (await cache.match(request)) continue
        const response = await fetch(request).catch(() => null)
        if (!response) continue
        if (!response.ok) {
          response.body?.cancel?.().catch(() => {})
          continue
        }
        try {
          await store(ASSET_CACHE, request, response, PREWARM_MAX, false)
          storedAny = true
        } catch {
          // 单个预热失败不阻塞其它资源；仍按需点击缓存兜底。
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(PREWARM_CONCURRENCY, urls.length) }, worker))
    if (storedAny) await trimCache(ASSET_CACHE, PREWARM_MAX)
  } finally {
    for (const url of urls) prewarming.delete(url.href)
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  pruneClients()
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('authorization')) return
  const client = event.clientId ? libraries.get(event.clientId) : undefined
  if (client) client.touchedAt = Date.now()
  const reader = /^\/read\/([^/]+)\/[^/]+(?:\.data)?$/.exec(url.pathname)
  const chapter = /^\/api\/v1\/chapters\/[^/]+$/.test(url.pathname) && url.searchParams.get('track') === 'false'
  const asset = /^\/assets\/.*\.(?:js|css|woff2?)$/.test(url.pathname)
  if (!reader && !chapter && !asset) return
  if (asset) {
    const font = /\.woff2?$/.test(url.pathname)
    const name = font ? FONT_CACHE : ASSET_CACHE
    event.respondWith((async () => {
      const cache = await caches.open(name)
      const cached = await cache.match(request)
      if (cached) return cached
      const response = await fetch(request)
      const cacheable = response.ok && !/no-store|private/.test(response.headers.get('cache-control') ?? '')
      if (cacheable && (!font || hasActiveLibrary())) {
        event.waitUntil(store(name, request, response.clone(), font ? 64 : PREWARM_MAX).catch(() => {}))
      }
      return response
    })())
    return
  }
  event.respondWith((async () => {
    const name = reader ? PAGE_CACHE : CHAPTER_CACHE
    try {
      const response = await fetch(request)
      const cacheable = response.ok && !/no-store|private/.test(response.headers.get('cache-control') ?? '')
      const library = client?.bookIds
      let allowed = !!library && (reader ? library.has(reader[1]) : false)
      if (chapter && cacheable) {
        const payload = await response.clone().json().catch(() => null)
        allowed = library?.has(payload?.data?.book?.id) ?? false
      }
      if (allowed && cacheable) event.waitUntil(store(name, request, response.clone(), 5).catch(() => {}))
      if (reader && allowed && response.ok && !cacheable && request.mode === 'navigate') {
        event.waitUntil((async () => {
          const anonymous = await fetch(new Request(request.url, { credentials: 'omit', headers: { accept: 'text/html' } }))
          if (anonymous.ok && !/no-store|private/.test(anonymous.headers.get('cache-control') ?? '')) await store(PAGE_CACHE, request, anonymous, 5)
        })().catch(() => {}))
      }
      return response
    } catch (error) {
      const cached = await (await caches.open(name)).match(request)
      if (cached && Date.now() - Number(cached.headers.get('x-offline-stored-at')) < LIFETIME) return cached
      throw error
    }
  })())
})
