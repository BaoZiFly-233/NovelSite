import type { RefObject } from 'react'
import { Dialog, DialogContent, DialogDescription } from '@/components/ui/dialog'
import SettingsPage from '@/pages/SettingsPage'
import { useUIStore } from '@/services/ui.service'

export default function SettingsDialog({ trigger }: { trigger: RefObject<HTMLButtonElement | null> }) {
  const tab = useUIStore(state => state.settingsTab)
  const select = useUIStore(state => state.setSettingsTab)
  return <Dialog open={tab !== null} onOpenChange={(open, details) => {
    if (!open && (details.reason === 'outside-press' || details.reason === 'escape-key') && document.querySelector('[data-panel-select]:not([hidden])')) {
      details.cancel()
      return
    }
    select(open ? 'appearance' : null)
  }}>
    <DialogContent finalFocus={trigger} bottomStickOnMobile className="lit-window" showCloseButton={false}>
      <DialogDescription className="sr-only">调整外观、动效和阅读偏好</DialogDescription>
      <SettingsPage initialTab={tab ?? 'appearance'} />
    </DialogContent>
  </Dialog>
}

