import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react'

import { Dialog as CossDialog, DialogClose as CossClose, DialogContent as CossContent, DialogHeader as CossHeader, DialogFooter as CossFooter, DialogTitle as CossTitle, DialogTrigger as CossTrigger } from '@/components/coss/dialog'
import { cn } from '@/lib/utils'

export { DialogDescription, DialogOverlay, DialogPortal } from '@/components/coss/dialog'

export function Dialog(props: Omit<ComponentProps<typeof CossDialog>, 'children'> & { children?: ReactNode }) {
  return <CossDialog {...props} />
}

export function DialogTrigger({ asChild, children, ...props }: ComponentProps<typeof CossTrigger> & { asChild?: boolean }) {
  return <CossTrigger {...props} render={asChild && isValidElement(children) ? children as ReactElement : props.render}>{asChild ? undefined : children}</CossTrigger>
}

export function DialogClose({ asChild, children, ...props }: ComponentProps<typeof CossClose> & { asChild?: boolean }) {
  return <CossClose {...props} render={asChild && isValidElement(children) ? children as ReactElement : props.render}>{asChild ? undefined : children}</CossClose>
}

export function DialogContent({ className, ...props }: ComponentProps<typeof CossContent>) {
  return <CossContent bottomStickOnMobile={false} data-slot="dialog-content" className={cn('grid max-w-[calc(100vw-2rem)] gap-4 rounded-xl p-4 sm:max-w-sm', className)} {...props} />
}

export function DialogHeader({ className, ...props }: ComponentProps<typeof CossHeader>) {
  return <CossHeader className={cn('p-0', className)} {...props} />
}

export function DialogFooter({ className, showCloseButton, children, ...props }: ComponentProps<typeof CossFooter> & { showCloseButton?: boolean }) {
  return <CossFooter className={cn('-mx-4 -mb-4 p-4', className)} {...props}>{children}{showCloseButton && <DialogClose>关闭</DialogClose>}</CossFooter>
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof CossTitle>) {
  return <CossTitle className={cn('text-base font-medium', className)} {...props} />
}
