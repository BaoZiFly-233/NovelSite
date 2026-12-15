import type { ReactNode } from 'react'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useReaderPaper } from '@/hooks/use-reader-paper'

interface ReaderDrawerProps {
  panel: 'toc' | 'settings' | 'discussion'
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

export function ReaderDrawer({ panel, open, onOpenChange, children }: ReaderDrawerProps) {
  const desktop = useMediaQuery('(min-width: 1024px)')
  const theme = useReaderPaper()
  const alongside = desktop && panel === 'discussion'

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      direction={panel === 'toc' ? 'left' : desktop ? 'right' : 'bottom'}
      modal={!alongside}
      noBodyStyles={alongside}
    >
      <DrawerContent
        data-reader-panel={panel}
        data-paper={theme}
        data-theme={theme}
        className="reader-root reader-drawer overflow-hidden"
        onPointerDownOutside={event => {
          const target = event.target instanceof Element ? event.target : null
          if (target?.closest('[data-reader-panel], [data-vaul-no-drag]')) event.preventDefault()
        }}
        onCloseAutoFocus={event => { if (alongside) event.preventDefault() }}
      >
        {children}
      </DrawerContent>
    </Drawer>
  )
}
