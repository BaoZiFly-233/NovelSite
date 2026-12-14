import type { ReaderSettings, ReaderTheme } from '@/types'

export const papers = [
  { id: 'white', name: '纯白' },
  { id: 'sepia', name: '羊皮纸' },
  { id: 'green', name: '护眼' },
  { id: 'gray', name: '灰调' },
  { id: 'night', name: '夜间' },
  { id: 'ink', name: '墨色' },
] as const

export function isNightPaper(paper: ReaderTheme): paper is ReaderSettings['nightPaper'] {
  return paper === 'night' || paper === 'ink'
}

export function paperPreferences(saved?: Partial<ReaderSettings> & { theme?: ReaderTheme }) {
  const day = saved?.dayPaper ?? saved?.theme
  const night = saved?.nightPaper ?? saved?.theme
  return {
    dayPaper: day === 'green' || day === 'gray' || day === 'sepia' ? day : 'white',
    nightPaper: night === 'ink' ? 'ink' : 'night',
  } as const
}
