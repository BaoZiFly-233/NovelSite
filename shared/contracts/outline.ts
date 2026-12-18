export const outlineLimit = 1000
export const outlineLabels = { volume: '移入分卷', move: '调整次序', trash: '移入回收站', restore: '恢复章节' } as const
export type OutlineAction = keyof typeof outlineLabels

export interface OutlineChapter {
  id: string
  index: number
  title: string
  volume: string
  status: 'published' | 'deleted'
  updatedAt: string
}

export interface Outline {
  version: string
  chapters: OutlineChapter[]
}

export interface OutlineChange {
  action: OutlineAction
  version: string
  ids: string[]
  volume?: string
  beforeId?: string | null
}
