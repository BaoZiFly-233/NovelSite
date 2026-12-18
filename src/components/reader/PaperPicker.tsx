import { Check } from 'lucide-react'
import { useReaderPaper } from '@/hooks/use-reader-paper'
import { isNightPaper, papers } from '@/lib/reader-paper'
import { useReaderService } from '@/services/reader.service'
import { useUIStore } from '@/services/ui.service'

export function PaperPicker() {
  const current = useReaderPaper()
  const setSetting = useReaderService(state => state.setSetting)
  const setTheme = useUIStore(state => state.setTheme)
  const mode = useUIStore(state => state.theme)
  return <section className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-medium">阅读纸色</h3>
      <button type="button" className="text-xs text-primary" aria-pressed={mode === 'system'}
        onClick={() => setTheme(mode === 'system' ? (isNightPaper(current) ? 'dark' : 'light') : 'system')}>
        {mode === 'system' ? '✓ 跟随系统' : '跟随系统'}
      </button>
    </div>
    <div data-reveal-list="option" className="grid grid-cols-6 gap-1.5" role="group" aria-label="阅读纸色">
      {papers.map(({ id, name }) => <button type="button" key={id} className="paper-choice" aria-label={name}
        aria-pressed={current === id} onClick={() => {
          if (isNightPaper(id)) setSetting('nightPaper', id)
          else setSetting('dayPaper', id)
          if (isNightPaper(id) !== isNightPaper(current)) setTheme(isNightPaper(id) ? 'dark' : 'light')
        }}>
        <span data-paper={id} className="paper-chip"><span aria-hidden>文</span><Check aria-hidden size={17} /></span>
        {name}
      </button>)}
    </div>
    <p className="text-xs leading-5 text-muted-foreground">白天和夜间分别记住纸色。跨模式选色会同步切换全站明暗。</p>
  </section>
}
