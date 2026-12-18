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
export const ticketStates = { open: '待处理', processing: '处理中', waiting: '等待读者回复', resolved: '已解决', closed: '已结束' }
export const deliveryStates = { sending: '发送中', sent: '邮件服务已接收', failed: '发送失败', unknown: '投递结果待核对' }
export const supportQueues = { active: '待跟进', assigned: '我负责的', unassigned: '未分配', all: '全部' }
export interface TicketAgent { id: string; name: string }
export interface SupportInbox { items: Ticket[]; agents: TicketAgent[]; hasMore: boolean }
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
  assignee?: string | null
}
export interface TicketThread {
  image?: string
  additionalImages?: string[]
  device?: { browser: string; screen: string }
  canEmail?: boolean
  messages: { id: number; name: string; content: string; createdAt: string; delivery?: keyof typeof deliveryStates; canRetry?: boolean }[]
}
