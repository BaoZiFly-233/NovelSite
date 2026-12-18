export const siteIdentity = {
  name: '海风团',
  short: '海风团',
  tagline: '故事的港湾',
  desc: '海风团 · 中文小说，免费阅读原创与授权转载作品。阅读与创作，在这里相遇。',
  since: 2025,
  helper: '据点小助手',
}

export const homeThemes = {
  coast: '海风日常', spring: '春日花信', summer: '盛夏晴空', autumn: '秋日金桂', winter: '冬日初雪', festival: '新春灯火',
}

export interface SiteDisplay {
  hero?: import('./hero.ts').HeroSettings
  title: string
  subtitle: string
  theme: keyof typeof homeThemes
  showAnnouncements: boolean
  autoplay: boolean
  revision: number
}

export const defaultDisplay: SiteDisplay = {
  title: '海风吹来，故事靠岸。', subtitle: '翻开一本新书，或从上次停下的那一页继续。',
  theme: 'coast', showAnnouncements: true, autoplay: true, revision: 0,
}
