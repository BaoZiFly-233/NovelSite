import { useEffect, useState } from 'react'
import { useMatch } from 'react-router'
import { toast } from 'sonner'
import { Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useUIStore } from '@/services/ui.service'

const loadSettings = () => import('@/pages/SettingsPage')
const prepareSettings = () => { void loadSettings().catch(() => {}) }
export default function SettingsDialog() {
  const tab = useUIStore(state => state.settingsTab)
  const select = useUIStore(state => state.setSettingsTab)
  const standalone = useMatch('/settings')
  const [SettingsPage, setSettingsPage] = useState<Awaited<ReturnType<typeof loadSettings>>['default']>()
  const pending = !standalone && tab !== null && !SettingsPage
  useEffect(() => {
    if (!pending) return
    let cancelled = false
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', dismiss)
    void loadSettings().then(module => {
      if (!cancelled) setSettingsPage(() => module.default)
    }).catch(() => {
      if (cancelled) return
      select(null)
      toast.error('设置加载失败，请刷新页面后重试')
    })
    return () => {
      cancelled = true
      window.removeEventListener('keydown', dismiss)
    }
  }, [pending, select])
  const trigger = <Button variant="ghost" size="icon-lg" aria-label="设置" title="设置" className="breeze-tool breeze-gear"
    aria-busy={pending} onPointerEnter={prepareSettings} onFocus={prepareSettings}
    onClick={standalone ? () => select('appearance') : undefined}><Settings className="size-5" /></Button>
  if (standalone) return trigger
  return (
    <Dialog open={tab !== null && !!SettingsPage} onOpenChange={(open, details) => {
      if (!open && (details.reason === 'outside-press' || details.reason === 'escape-key') && document.querySelector('[data-panel-select]:not([hidden])')) {
        details.cancel()
        return
      }
      select(open && !pending ? 'appearance' : null)
    }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent bottomStickOnMobile className="flex h-[min(88dvh,680px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 max-sm:rounded-t-3xl sm:max-w-[880px]" closeProps={{ 'aria-label': '关闭设置' }}>
        <DialogTitle className="sr-only">设置</DialogTitle>
        <DialogDescription className="sr-only">调整外观、动效和阅读偏好</DialogDescription>
        <div className="min-h-0 flex-1">
          {SettingsPage && <SettingsPage initialTab={tab ?? 'appearance'} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

