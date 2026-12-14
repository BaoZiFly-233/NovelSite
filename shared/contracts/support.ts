export const siteCategories = {
  interface: '界面错位 / 配色',
  performance: '加载失败 / 缓慢',
  reading: '阅读 / 翻页',
  account: '登录 / 账号',
  suggestion: '功能建议',
  copyright: '版权投诉',
  appeal: '版权申诉',
  other: '其他问题',
}
export const ticketCategories = { ...siteCategories, site: '网站问题', chapter: '章节问题' }
export const screenshotLimit = 3 * 1024 * 1024
export const screenshotCount = 3
export const screenshotTypes = ['image/png', 'image/jpeg', 'image/webp']
export const subjectLimit = 80

export function feedbackPath(value: unknown) {
  if (typeof value !== 'string') return ''
  const path = value.trim().split(/[?#]/, 1)[0]
  return /^\/[\w/-]{0,300}$/.test(path) && !path.includes('//') ? path : ''
}
export const ticketStates = { open: '待处理', processing: '处理中', resolved: '已解决' }
export interface Ticket {
  id: string
  category: keyof typeof ticketCategories
  status: keyof typeof ticketStates
  updatedAt: string
  origin: string
  hasScreenshot: boolean
  canManage: boolean
  title: string | null
  subject: string | null
  chapterTitle: string | null
  summary: string
}
export interface TicketThread {
  image?: string
  additionalImages?: string[]
  device?: { browser: string; screen: string }
  messages: { id: number; name: string; content: string; createdAt: string }[]
}
