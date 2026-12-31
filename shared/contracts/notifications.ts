export const notificationTypes = ['system','like','comment','follow','update','level','mention','review','creation','support','management'] as const
export type NoticeType = typeof notificationTypes[number]
export const noticeGroups = {
  interaction: ['like', 'comment', 'follow', 'mention'],
  service: ['system', 'management', 'level'],
} as const satisfies Record<string, readonly NoticeType[]>
export type NoticeFilter = NoticeType | keyof typeof noticeGroups | 'all'

export function noticeTypesFor(filter: string): readonly NoticeType[] | undefined {
  if (Object.hasOwn(noticeGroups, filter)) return noticeGroups[filter as keyof typeof noticeGroups]
  if (notificationTypes.includes(filter as NoticeType)) return [filter as NoticeType]
}
export const retentionDays = [0, 7, 30, 90, 180] as const
export const noticeSearchLimit = 100
export interface NoticePage<Item> {
  items: Item[]
  total: number
  counts: Record<string, number>
  through: number
  unreadVersion: number
}
export interface NoticeSelection {
  through: number
  unreadVersion?: number
  type: NoticeFilter
  unread: boolean
  except: string[]
}
type NoticeTargets<S = NoticeSelection> = { ids: string[]; selection?: never } | { selection: S; ids?: never }
export type NoticeSearchTargets = NoticeTargets<NoticeSelection & ({ unread: false } | { unreadVersion: number })>
// 旧版服务端只识别顶层 ids / selection，不能让它把搜索范围误解为全部。
export type NoticeBatch = { action: 'read' | 'unread' | 'delete' } & (
  | (NoticeTargets & { search?: never })
  | { search: NoticeSearchTargets & { q: string }; ids?: never; selection?: never }
)
