import { useRef, useState } from 'react'
import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog'

interface Confirmation {
  title: string
  description: string
  action: string
  destructive?: boolean
}

export function useConfirmation(focusAfterConfirm?: React.RefObject<HTMLElement | null>) {
  const cancel = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const pending = useRef<(() => void) | null>(null)
  const [details, setDetails] = useState<Confirmation>()
  const [open, setOpen] = useState(false)

  function ask(options: Confirmation, accept: () => void) {
    if (pending.current) return
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    pending.current = accept
    setDetails(options)
    setOpen(true)
  }

  function finish(accepted: boolean) {
    const accept = pending.current
    pending.current = null
    if (accepted && focusAfterConfirm?.current) trigger.current = focusAfterConfirm.current
    setOpen(false)
    if (accepted) accept?.()
  }

  const confirmation = details && <Dialog open={open} disablePointerDismissal onOpenChange={next => { if (!next) finish(false) }}>
    <DialogContent role="alertdialog" showCloseButton={false} initialFocus={cancel} finalFocus={trigger}>
      <DialogHeader>
        <DialogTitle>{details.title}</DialogTitle>
        <DialogDescription className="[overflow-wrap:anywhere]">{details.description}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" ref={cancel} variant="outline" onClick={() => finish(false)}>取消</Button>
        <Button type="button" variant={details.destructive ? 'destructive' : 'default'} onClick={() => finish(true)}>{details.action}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  return { ask, confirmation }
}
