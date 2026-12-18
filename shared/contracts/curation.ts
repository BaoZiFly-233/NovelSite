export interface CategorySetting {
  id: string
  parent?: string
  position: number
  enabled: boolean
  count: number
}
export interface TagSetting { tag: string; count: number; groupName: string; aliases: string[] }
export interface StandardEdition { version: string; content: string; publishedAt: string }
export interface ListPick { id: string; title: string; reason: string; position: number }
export interface Curation {
  revision: number
  categories: CategorySetting[]
  tags: TagSetting[]
  editions: StandardEdition[]
  selections: ListPick[]
}
