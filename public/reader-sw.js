const VERSION = 'novelsite-reader-v4'
const PAGE_CACHE = VERSION + '-pages'
const ASSET_CACHE = VERSION + '-assets'
const FONT_CACHE = VERSION + '-fonts'
const CHAPTER_CACHE = VERSION + '-chapters'
const LIFETIME = 24 * 60 * 60 * 1000
const libraries = new Map()
let writes = Promise.resolve()

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('novelsite-reader-') && ![PAGE_CACHE, ASSET_CACHE, FONT_CACHE, CHAPTER_CACHE].includes(name)) await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'library' || !Array.isArray(event.data.bookIds) || !event.source?.id) return
  libraries.set(event.source.id, new Set(event.data.bookIds.filter((id) => typeof id === 'string').slice(0, 200)))
  const assets = Array.isArray(event.data.assets) ? event.data.assets.slice(0, 160) : []
  event.waitUntil((async () => {
    for (const raw of assets) {
      let url
      try { url = new URL(raw) } catch { continue }
      if (url.origin !== self.location.origin || !/^\/assets\/.*\.(js|css|woff2?)$/.test(url.pathname)) continue
      const name = /\.woff2?$/.test(url.pathname) ? FONT_CACHE : ASSET_CACHE
      if (await (await caches.open(name)).match(url.href)) continue
      const response = await fetch(url.href).catch(() => null)
      if (response?.ok) await store(name, new Request(url.href), response, name === FONT_CACHE ? 128 : 160)
    }
  })().catch(() => {}))
})

async function store(name, request, response, maximum) {
  const headers = new Headers(response.headers)
  headers.set('x-offline-stored-at', String(Date.now()))
  const stored = new Response(await response.arrayBuffer(), { status: response.status, statusText: response.statusText, headers })
  writes = writes.catch(() => {}).then(async () => {
    const cache = await caches.open(name)
    await cache.delete(request)
    await cache.put(request, stored)
    const keys = await cache.keys()
    for (const key of keys.slice(0, Math.max(0, keys.length - maximum))) await cache.delete(key)
  })
  await writes
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('authorization')) return
  const reader = /^\/read\/([^/]+)\/[^/]+(?:\.data)?$/.exec(url.pathname)
  const chapter = /^\/api\/v1\/chapters\/[^/]+$/.test(url.pathname) && url.searchParams.get('track') === 'false'
  const asset = /^\/assets\/.*\.(?:js|css|woff2?)$/.test(url.pathname)
  if (!reader && !chapter && !asset) return
  event.respondWith((async () => {
    const name = asset ? /\.woff2?$/.test(url.pathname) ? FONT_CACHE : ASSET_CACHE : reader ? PAGE_CACHE : CHAPTER_CACHE
    try {
      const response = await fetch(request)
      const cacheable = response.ok && !/no-store|private/.test(response.headers.get('cache-control') ?? '')
      let allowed = asset || (reader && libraries.get(event.clientId)?.has(reader[1]))
      if (chapter && cacheable) {
        const payload = await response.clone().json().catch(() => null)
        allowed = libraries.get(event.clientId)?.has(payload?.data?.book?.id)
      }
      if (allowed && cacheable) event.waitUntil(store(name, request, response.clone(), asset ? name === FONT_CACHE ? 128 : 160 : 5).catch(() => {}))
      if (reader && allowed && response.ok && !cacheable && request.mode === 'navigate') {
        event.waitUntil((async () => {
          const anonymous = await fetch(new Request(request.url, { credentials: 'omit', headers: { accept: 'text/html' } }))
          if (anonymous.ok && !/no-store|private/.test(anonymous.headers.get('cache-control') ?? '')) await store(PAGE_CACHE, request, anonymous, 5)
        })().catch(() => {}))
      }
      return response
    } catch (error) {
      const cached = await (await caches.open(name)).match(request)
      if (cached && (asset || Date.now() - Number(cached.headers.get('x-offline-stored-at')) < LIFETIME)) return cached
      throw error
    }
  })())
})
