import type { ReaderFont } from '@/types'

const fontLoaders: Record<string, () => Promise<unknown>> = {
  serif: () => import('@fontsource/noto-serif-sc/400.css'),
  xiaowei: () => import('@fontsource/zcool-xiaowei/400.css'),
  mashan: () => import('@fontsource/ma-shan-zheng/400.css'),
  longcang: () => import('@fontsource/long-cang/400.css'),
  huangyou: () => import('@fontsource/zcool-qingke-huangyou/400.css'),
}
const loadedFonts = new Map<string, Promise<unknown>>()

export function loadReaderFont(id: string): Promise<unknown> {
  const loader = fontLoaders[id]
  if (!loader) return Promise.resolve()
  const existing = loadedFonts.get(id)
  if (existing) return existing
  const request = loader().catch((error) => { loadedFonts.delete(id); throw error })
  loadedFonts.set(id, request)
  return request
}

/**
 * 阅读字体注册表。
 * 全部为开源字体（SIL OFL 1.1），通过 fontsource / lxgw-wenkai-webfont 自托管，
 * UI 与默认阅读字体在 src/index.css 引入，其余字体由 loadReaderFont 按需加载。
 *
 * 新增字体：
 *   1. `pnpm add @fontsource/<font>`（或把字体文件放进 public/fonts）
 *   2. 在 fontLoaders 里登记对应的 CSS 动态导入
 *   3. 在下面加一项即可，阅读页会自动出现在字体列表里
 */
export const READER_FONTS: ReaderFont[] = [
  {
    id: 'serif',
    name: '思源宋体',
    desc: 'Noto Serif SC · 端庄耐读',
    family: '"Noto Serif SC", "Songti SC", serif',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'sans',
    name: '思源黑体',
    desc: 'Noto Sans SC · 清晰利落',
    family: '"Noto Sans SC", "PingFang SC", sans-serif',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'kai',
    name: '霞鹜文楷',
    desc: 'LXGW WenKai · 手写楷体，温润',
    family: '"LXGW WenKai", "KaiTi", serif',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'xiaowei',
    name: '站酷小薇',
    desc: 'ZCOOL XiaoWei · 文艺隽永',
    family: '"ZCOOL XiaoWei", "Noto Serif SC", serif',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'mashan',
    name: '马善政楷书',
    desc: 'Ma Shan Zheng · 毛笔楷书',
    family: '"Ma Shan Zheng", "LXGW WenKai", cursive',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'longcang',
    name: '龙藏体',
    desc: 'Long Cang · 行云流水',
    family: '"Long Cang", "LXGW WenKai", cursive',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'huangyou',
    name: '庆科黄油体',
    desc: 'ZCOOL QingKe HuangYou · 圆润醒目',
    family: '"ZCOOL QingKe HuangYou", "Noto Sans SC", sans-serif',
    sample: '山中一日世上千年',
    license: 'SIL OFL 1.1',
  },
  {
    id: 'system-kai',
    name: '系统楷体',
    desc: 'KaiTi / STKaiti · 取决于你的设备',
    family: '"KaiTi", "STKaiti", "Kaiti SC", serif',
    sample: '山中一日世上千年',
    system: true,
  },
]

export function findFont(id: string, extra: ReaderFont[] = []): ReaderFont {
  return [...READER_FONTS, ...extra].find((f) => f.id === id) ?? (READER_FONTS[0] as ReaderFont)
}

/** 导入本地字体文件（仅当前会话有效，不上传） */
export async function loadLocalFont(file: File): Promise<ReaderFont> {
  const buffer = await file.arrayBuffer()
  const family = `ZYUser${Date.now().toString(36)}`
  const face = new FontFace(family, buffer)
  await face.load()
  document.fonts.add(face)
  return {
    id: `user-${family}`,
    name: file.name.replace(/\.[^.]+$/, ''),
    desc: '本地导入 · 仅本次会话',
    family: `"${family}", "Noto Serif SC", serif`,
    sample: '山中一日世上千年',
    custom: true,
  }
}
