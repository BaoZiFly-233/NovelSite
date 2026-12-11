import type { CategoryId } from '@/types'

/** 站点信息：改名、换文案只改这里 */
export const SITE = {
  name: '有男不玩ML',
  /** 导航栏 / 页脚使用的短名 */
  short: 'ML据点',
  tagline: '原创作品据点',
  desc: '以「有男不玩」为核心理念的民间团体据点。原创 ML 作品展览、同好交流、用爱发电——没有广告，没有付费章节。',
  since: 2023,
  helper: '据点小助手',
  /** localStorage 键前缀（改动后旧数据会失效） */
  storagePrefix: 'zhiyuan',
}

/** 相对当前时间偏移的 ISO 时间字符串（小时） */
export function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600_000).toISOString()
}

export function daysAgo(d: number): string {
  return new Date(Date.now() - d * 86400_000).toISOString()
}

export interface NavItem {
  label: string
  href: string
}

export const NAV: NavItem[] = [
  { label: '首页', href: '/' },
  { label: '展览', href: '/browse' },
  { label: '排行', href: '/ranking' },
  { label: '社区', href: '/community' },
  { label: '创作', href: '/creator' },
]

export interface CategoryMeta {
  id: CategoryId
  icon: string
  desc: string
}

export const CATEGORIES: CategoryMeta[] = [
  { id: '玄幻', icon: 'Sparkles', desc: '异世修行，热血成长' },
  { id: '仙侠', icon: 'Cloud', desc: '山水之间，求道长生' },
  { id: '奇幻', icon: 'WandSparkles', desc: '剑与魔法，异界漫游' },
  { id: '科幻', icon: 'Rocket', desc: '群星深处，未来回响' },
  { id: '悬疑', icon: 'Search', desc: '雾里看花，层层剥茧' },
  { id: '言情', icon: 'Heart', desc: '人间烟火，心动瞬间' },
  { id: '历史', icon: 'ScrollText', desc: '岁月长河，灯火人家' },
  { id: '都市', icon: 'Building2', desc: '街头巷尾，平凡人生' },
  { id: '轻小说', icon: 'Smile', desc: '轻松日常，脑洞大开' },
  { id: '文学', icon: 'BookOpen', desc: '字里行间，皆是生活' },
  { id: '游戏', icon: 'Gamepad2', desc: '指尖江湖，胜负一瞬' },
  { id: '无限流', icon: 'Infinity', desc: '副本轮回，绝境求生' },
]

export const CATEGORY_NAMES = CATEGORIES.map((c) => c.id)

/** 排序方式 */
export const SORT_OPTIONS = [
  { id: 'hot', label: '人气' },
  { id: 'new', label: '最新' },
  { id: 'votes', label: '推荐票' },
  { id: 'rating', label: '评分' },
  { id: 'words', label: '字数' },
] as const

export type SortId = (typeof SORT_OPTIONS)[number]['id']

/** 站内公告（顶部轮播） */
export const ANNOUNCEMENTS: { id: string; tag: string; text: string; href: string }[] = [
  { id: 'a1', tag: '活动', text: '春季原创征集「山海之间」开始征稿，不设奖金，只为让好故事被看见', href: '/promote' },
  { id: 'a2', tag: '更新', text: '阅读页上线「段评」：点击任意段落，即可看到虚线下的讨论', href: '/book/b1' },
  { id: 'a3', tag: '招募', text: '招募校对、美工、前端志愿者，一起用爱发电', href: '/promote#volunteer' },
  { id: 'a4', tag: '共读', text: '第 12 期共读《深空回信》进行中，段评区见', href: '/book/b2' },
]

export const HOT_SEARCHES = ['青崖白鹿', '深空回信', '雾岛来信', '段评', '无限流', '群像', '克苏鲁', '日常']
