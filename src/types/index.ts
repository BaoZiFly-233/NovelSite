/**
 * 全站类型定义
 * 所有业务实体都集中在这里，服务层（src/services）与组件层共用。
 */

export type CategoryId =
  | '东方玄幻'
  | '西方奇幻'
  | '都市现实'
  | '未分类'
  | '玄幻'
  | '仙侠'
  | '奇幻'
  | '科幻'
  | '悬疑'
  | '言情'
  | '历史'
  | '都市'
  | '轻小说'
  | '文学'
  | '游戏'
  | '无限流'

export type BookStatus = 'serial' | 'done'

export interface Book {
  readingGuide?: import('../../shared/contracts/guide').ReadingGuide
  id: string
  title: string
  author: string
  authorId: string
  category: CategoryId
  tags: string[]
  status: BookStatus
  /** 单位：万字 */
  wordCount: number
  format?: import('../../shared/contracts/reader').WorkFormat
  pageCount?: number
  chapters: number
  views: number
  /** 10 分制 */
  rating: number
  ratingCount: number
  /** 推荐票 */
  votes: number
  /** 赞赏（点赞） */
  likes: number
  /** 收藏 */
  followers: number
  synopsis: string
  /** 封面色相（0-360），封面由色相 + 标题排印生成 */
  hue: number
  updatedAt: string
  createdAt: string
  featured?: 'editor' | 'new' | 'promo' | null
  /** 热度（用于榜单排序） */
  hot: number
  /** 榜单名次变化，正数为上升 */
  trend: number
  /** 一句话推荐语（站内推广用） */
  tagline?: string
  /** 封面图片地址（作者或管理员上传）；没有时显示统一占位块 */
  coverUrl?: string | null
  /** 上传封面生成的 480×720 缩略图地址 */
  coverThumbUrl?: string | null
  /** 自动生成演示章节时使用的占位设定 */
  hero?: string
  place?: string
  item?: string
}

export type { ChapterContent as Chapter } from '../../shared/contracts/reader'

export type CommentTargetType = 'paragraph' | 'chapter' | 'post' | 'review'

export interface Comment {
  id: string
  targetType: CommentTargetType
  /** paragraph: `${chapterId}:${paraIndex}`；其余为对应实体 id */
  targetId: string
  authorId: string
  author?: { id: string; name: string; hue: number; avatarUrl?: string | null; level?: number }
  pinned?: boolean
  content: string
  createdAt: string
  updatedAt?: string
  likes: number
  media?: import('../../shared/contracts/comment').CommentMedia[]
  originalParagraph?: number
  replyToId?: string
  replyToUserId?: string
  bookId?: string
  chapterId?: string
  paraIndex?: number
}

export type UserRole = 'reader' | 'author' | 'admin'

export interface User {
  id: string
  name: string
  handle: string
  email?: string | null
  emailVerified?: boolean
  /** 程序化头像色相 */
  hue: number
  /** 真实头像地址；没有时使用程序化头像 */
  avatarUrl?: string
  bio: string
  role: UserRole
  badges: string[]
  tieba?: { badge?: boolean; nickname?: string; followedBars?: string; profileUrl?: string }
  followers: number
  following: number
  location?: string
  joinedAt: string
  exp: number
  profileBanner?: import('../../shared/contracts/profile').ProfileBanner
  profileBannerUrl?: string
  stats?: { books: number; posts: number; comments: number; reviews: number; booklists: number; likesReceived: number }
}

export interface Post {
  id: string
  authorId: string
  content: string
  topics: string[]
  bookId?: string
  /** 引用书中段落 */
  quote?: { chapterId: string; paraIndex: number; text: string }
  createdAt: string
  likes: number
  reposts: number
  repostOf?: string
}

export interface Review {
  id: string
  bookId: string
  authorId: string
  title: string
  content: string
  /** 1-5 星 */
  rating: number
  createdAt: string
  likes: number
}

export interface BookList {
  recommendations?: Record<string, string>
  id: string
  title: string
  description: string
  creatorId: string
  bookIds: string[]
  likes: number
  saves: number
  createdAt: string
  tags: string[]
}

export interface Topic {
  id: string
  name: string
  desc: string
  posts: number
  heat: number
}

export type NotificationType =
  | 'system'
  | 'like'
  | 'comment'
  | 'follow'
  | 'update'
  | 'level'
  | 'mention'

export interface Notification {
  id: string
  type: NotificationType
  title: string
  content: string
  actorId?: string
  link?: string
  bookId?: string
  createdAt: string
  read: boolean
}

export interface NotificationPrefs {
  like: boolean
  comment: boolean
  follow: boolean
  update: boolean
  system: boolean
  level: boolean
  mention: boolean
  /** 免打扰时段 */
  quiet: boolean
  quietStart: string
  quietEnd: string
  /** 演示用：模拟站内实时互动 */
  demoRealtime: boolean
}

export type ReaderTheme = 'white' | 'sepia' | 'green' | 'gray' | 'night' | 'ink'

export interface ReaderFont {
  id: string
  name: string
  desc: string
  /** CSS font-family */
  family: string
  sample: string
  license?: string
  /** 系统字体，无需下载 */
  system?: boolean
  /** 用户本地导入 */
  custom?: boolean
}

export interface ReaderSettings {
  fontId: string
  fontSize: number
  lineHeight: number
  paraSpacing: number
  pageWidth: number
  dayPaper: Exclude<ReaderTheme, 'night' | 'ink'>
  comicMode: 'strip' | 'single'
  comicFit: 'screen' | 'width' | 'original'
  nightPaper: Extract<ReaderTheme, 'night' | 'ink'>
  /** 段尾显示评论数 */
  showParaCount: boolean
  danmaku: boolean
  danmakuOpacity: number
  ttsRate: number
  readingMode: 'scroll' | 'page'
  pageEdge: 20 | 30 | 40
  smoothPage: boolean
  firstLineIndent: boolean
  ttsFollow: boolean
}

export interface ShelfItem {
  bookId: string
  addedAt: string
  pinned?: boolean
}

export interface HistoryItem {
  bookId: string
  chapterId?: string
  chapterIndex: number
  chapterTitle: string
  at: string
}

export interface ReadProgress {
  chapterId?: string
  paraIndex?: number | null
  paraOffset?: number | null
  chapterIndex: number
  percent: number
  at: string
}

export interface Bookmark {
  id: string
  bookId: string
  chapterId: string
  chapterIndex: number
  chapterTitle: string
  excerpt: string
  createdAt: string
}

export interface Note {
  id: string
  bookId: string
  chapterId: string
  chapterIndex: number
  chapterTitle: string
  paraIndex: number
  startOffset?: number | null
  endOffset?: number | null
  text: string
  thought: string
  createdAt: string
}

export interface Danmaku {
  id: string
  chapterId: string
  paraIndex: number
  text: string
  color?: string
  authorId: string
  createdAt: string
}

export type PromoKind = 'activity' | 'book' | 'recruit' | 'notice'

/** 站内推广位（只用于站内作品 / 活动 / 共建，不接广告） */
export interface Promo {
  id: string
  kind: PromoKind
  badge: string
  title: string
  subtitle: string
  desc?: string
  cta: string
  href: string
  /** lucide 图标名 */
  icon: string
  bookId?: string
  /** 轮播背景图地址；有则渲染为图片横幅 */
  image?: string
}

export interface PromoRequest {
  id: string
  kind: PromoKind
  title: string
  slot: string
  dateRange: string
  reason: string
  contact: string
  createdAt: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  reviewNote?: string
}
