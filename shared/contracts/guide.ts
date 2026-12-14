export interface GuideCharacter {
  id: string
  name: string
  traits: string
  chapterId: string
  chapterIndex: number
}

export interface ReadingGuide {
  route: string
  source: string
  count: number
  pace: string
  relations: string
  cast: GuideCharacter[]
}

export interface CharacterBallot {
  selected: string | null
  votes: Record<string, number>
}

export interface CategoryCount {
  id: string
  count: number
  parent?: string
}

export const fantasyCategories = ['东方玄幻', '西方奇幻'] as const

export const guideRoutes = ['长篇后宫', '短篇后宫', '短篇单女主'] as const

export interface GuideSubmission {
  guide: ReadingGuide
  authorization: string
  status: 'pending' | 'approved' | 'rejected'
  note: string
}

export interface PendingGuide extends GuideSubmission {
  id: string
  title: string
  author: string
}
