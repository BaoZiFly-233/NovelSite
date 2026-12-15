const fontLoaders: Record<string, () => Promise<unknown>> = {
  serif: () => import('@fontsource/noto-serif-sc/400.css'),
  xiaowei: () => import('@fontsource/zcool-xiaowei/400.css'),
  mashan: () => import('@fontsource/ma-shan-zheng/400.css'),
  longcang: () => import('@fontsource/long-cang/400.css'),
  huangyou: () => import('@fontsource/zcool-qingke-huangyou/400.css'),
}
const loadedFonts = new Map<string, Promise<unknown>>()

export function loadClientFont(id: string): Promise<unknown> {
  const loader = fontLoaders[id]
  if (!loader) return Promise.resolve()
  const existing = loadedFonts.get(id)
  if (existing) return existing
  const request = loader().catch((error) => { loadedFonts.delete(id); throw error })
  loadedFonts.set(id, request)
  return request
}
