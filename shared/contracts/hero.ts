export const heroLayouts = { classic: '左主图 · 右双卡', wide: '通栏', pair: '双主视觉', stacked: '通栏 · 下双卡' }
export const heroTemplates = { image: '纯图片', scene: '沉浸插画', book: '作品推荐', comic: '漫画推荐', collection: '主题专题', custom: '自由编排' }
export const heroBlocks = { badge: '标记', title: '标题', subtitle: '简介', cta: '按钮' }
export const heroArt = { '/hero/reading-1600.webp': '窗边阅读', '/hero/shore.jpg': '海岸', '/hero/spring-call.webp': '春日', '/hero/deep-space.webp': '深空', '/hero/white-deer.webp': '白鹿' }

export type HeroSlide = {
  id: string
  template: keyof typeof heroTemplates
  enabled: boolean
  startsAt: string
  endsAt: string
  image: string
  mobileImage: string
  focus: number
  align: 'left' | 'center' | 'right'
  badge: string
  title: string
  subtitle: string
  cta: string
  href: string
  bookIds: string[]
  blocks: (keyof typeof heroBlocks)[]
}

export type HeroSettings = {
  layout: keyof typeof heroLayouts
  interval: number
  slides: HeroSlide[]
}

export const defaultHero: HeroSettings = { layout: 'classic', interval: 5.5, slides: [] }
export const defaultSlide: HeroSlide = {
  id: '', template: 'scene', enabled: true, startsAt: '', endsAt: '', image: '', mobileImage: '', focus: 67,
  align: 'left', badge: '', title: '', subtitle: '', cta: '', href: '', bookIds: [], blocks: ['badge', 'title', 'subtitle', 'cta'],
}
