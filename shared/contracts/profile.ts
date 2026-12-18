export const PROFILE_BANNERS = ['coast', 'summer', 'cafe', 'books'] as const
export type ProfileBanner = typeof PROFILE_BANNERS[number]

export function isProfileBanner(value: unknown): value is ProfileBanner {
  return typeof value === 'string' && PROFILE_BANNERS.some(banner => banner === value)
}

export interface ReadingStats {
  openedChapters: number
  openedWords: number
  days: { date: string; minutes: number }[]
  total: number
  average: number
  best: number
  streak: number
}
