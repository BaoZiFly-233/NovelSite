import type { Illustration } from './reader.ts'

export type ReviewPolicy = 'direct' | 'double'
export type ReleaseMode = 'immediate' | 'hold' | 'schedule'
export const submissionKinds = {
  chapter: '新章节', revise: '修订章节', list: '申请上架', unlist: '申请下架',
  pause: '暂停更新', complete: '申请完结', resume: '恢复连载', outline: '卷章调整',
} as const
export type SubmissionKind = keyof typeof submissionKinds
export const submissionStates = {
  initial: '待初审', final: '待复审', returned: '已退修', withdrawn: '已撤回',
  approved: '通过待发布', scheduled: '定时待发布', published: '已发布', failed: '发布失败',
} as const
export type SubmissionState = keyof typeof submissionStates
export const reviewChecklist = ['内容与标题一致', '符合收录公约', '已核对正文、插图或申请原因'] as const
export type ReviewAction = 'claim' | 'renew' | 'release' | 'assign' | 'approve' | 'return'
export interface Submission {
  id: string
  bookId: string
  bookTitle: string
  author: string
  title: string
  kind: SubmissionKind
  status: SubmissionState
  version: number
  chapterId: string | null
  publishedChapterId: string | null
  mode: ReleaseMode
  scheduledAt: string | null
  createdAt: string
  updatedAt: string
  note: string
}
export interface ReviewTask extends Submission {
  ownerId: string | null
  ownerName: string | null
  expires: number | null
  firstReviewer: string | null
  canClaim: boolean
}
export interface RevisionContent {
  title: string
  content: string
  pages: string[]
  illustrations?: Illustration[]
}
export interface ReviewEvent {
  name: string
  action: string
  note: string
  internal: string
  checks: string[]
  createdAt: string
}
export interface ReviewDetail extends ReviewTask, RevisionContent {
  current: RevisionContent | null
  events: ReviewEvent[]
}
export interface PublicationOptions {
  policy: ReviewPolicy
}
export interface EditorialList<Item> {
  items: Item[]
  more: boolean
}
