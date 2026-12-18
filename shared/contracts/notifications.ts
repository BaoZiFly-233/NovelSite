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
export type NoticeBatch = { action: 'read' | 'unread' | 'delete' } & ({ ids: string[] } | { selection: NoticeSelection })
