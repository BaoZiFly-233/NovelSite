import type { Promo } from '@/types'

/**
 * 站内自我推广位。
 * 站点不接广告、不盈利，所以「推广位」全部用于站内作品、活动与共建招募。
 */
export const HERO_SLIDES: Promo[] = [
  {
    id: 'h1',
    kind: 'activity',
    badge: '站内活动',
    title: '山海之间',
    subtitle: '春季原创征集 · 征稿开启',
    desc: '不限题材，不设奖金。入选作品将获得首页推荐位、编辑专访与读者共读。',
    cta: '我要投稿',
    href: '/promote',
    icon: 'Sparkles',
    image: '/hero/spring-call.webp',
  },
  {
    id: 'h2',
    kind: 'book',
    badge: '海风推荐',
    title: '青崖白鹿',
    subtitle: '山水之间，一只铜铃吞下了十年前的月亮。',
    desc: '古典仙侠 · 少年成长 · 群像',
    cta: '开始阅读',
    href: '/book/b1',
    icon: 'BookOpen',
    bookId: 'b1',
  },
  {
    id: 'h3',
    kind: 'activity',
    badge: '共读计划',
    title: '一本书，一群人',
    subtitle: '第 12 期共读《深空回信》',
    desc: '每天一章，段评区见。读完写书评，优秀书评将登上首页。',
    cta: '加入共读',
    href: '/book/b2',
    icon: 'Users',
    bookId: 'b2',
  },
  {
    id: 'h4',
    kind: 'recruit',
    badge: '用爱发电',
    title: '缺你不可',
    subtitle: '志愿者招募：校对 · 美工 · 前端',
    desc: '没有工资，有署名，有一群愿意为故事鼓掌的人。',
    cta: '了解详情',
    href: '/promote#volunteer',
    icon: 'Heart',
  },
]

export const PROMOS: Promo[] = [
  {
    id: 'pr1',
    kind: 'activity',
    badge: '征稿',
    title: '山海之间 · 春季征集',
    subtitle: '不设奖金，只为让好故事被看见',
    cta: '去投稿',
    href: '/promote',
    icon: 'Sparkles',
  },
  {
    id: 'pr2',
    kind: 'recruit',
    badge: '招募',
    title: '志愿者招募中',
    subtitle: '校对 / 美工 / 前端，一起用爱发电',
    cta: '加入我们',
    href: '/promote#volunteer',
    icon: 'Heart',
  },
  {
    id: 'pr3',
    kind: 'notice',
    badge: '推广位',
    title: '把好故事送上首页',
    subtitle: '站内推广位免费申请，作品 / 活动 / 书单均可',
    cta: '申请推广位',
    href: '/promote#apply',
    icon: 'Megaphone',
  },
  {
    id: 'pr4',
    kind: 'activity',
    badge: '共读',
    title: '第 12 期共读进行中',
    subtitle: '《深空回信》· 每天一章，段评区见',
    cta: '参与共读',
    href: '/book/b2',
    icon: 'Users',
  },
  {
    id: 'pr5',
    kind: 'book',
    badge: '新书速递',
    title: '我在天劫里煮茶',
    subtitle: '连天劫都馋的那口茶',
    cta: '去看看',
    href: '/book/b5',
    icon: 'BookOpen',
    bookId: 'b5',
  },
  {
    id: 'pr6',
    kind: 'notice',
    badge: '共建',
    title: '共建者名单',
    subtitle: '每一分贡献都会被记住',
    cta: '查看名单',
    href: '/promote#credits',
    icon: 'Award',
  },
]

/** 推广位位置说明（推广页表格） */
export const PROMO_SLOTS = [
  { id: 'home-hero', name: '首页轮播', position: '首页首屏', duration: '3 天', quota: '每周 4 个' },
  { id: 'home-editor', name: '海风推荐', position: '首页 · 强推区', duration: '7 天', quota: '每周 6 本' },
  { id: 'home-new', name: '新书速递', position: '首页 · 新书区', duration: '7 天', quota: '每周 6 本' },
  { id: 'sidebar', name: '侧栏推广位', position: '作品详情侧栏', duration: '14 天', quota: '滚动展示' },
  { id: 'marquee', name: '顶部公告', position: '全站顶部公告条', duration: '3 天', quota: '每日 2 条' },
]

/** 共建者鸣谢 */
export const CREDITS = [
  { name: '校对组·南山', role: '校对', note: '累计捉虫 1,204 处' },
  { name: '选书人·闻笛', role: '荐书', note: '发掘新书 37 本' },
  { name: '凌晨四点的猫', role: '段评', note: '段评获赞 8,600+' },
  { name: '慢读患者', role: '书单', note: '书单被收藏 2.1 万次' },
  { name: '青崖散人', role: '作者', note: '连载 142 章不断更' },
  { name: '轨道上的猫', role: '作者', note: '完本保障 · 2 本' },
]
