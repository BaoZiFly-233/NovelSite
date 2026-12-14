import { useMediaQuery } from '@/hooks/use-media-query'
import { useReaderService } from '@/services/reader.service'
import { useUIStore } from '@/services/ui.service'

export function useReaderPaper() {
  const mode = useUIStore(state => state.theme)
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const dark = mode === 'system' ? systemDark : mode === 'dark'
  return useReaderService(state => dark ? state.settings.nightPaper : state.settings.dayPaper)
}
