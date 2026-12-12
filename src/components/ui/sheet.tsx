import { isValidElement, type ComponentProps, type ReactElement } from 'react'

import { SheetClose as CossClose, SheetContent as CossContent, SheetHeader as CossHeader, SheetFooter as CossFooter, SheetTitle as CossTitle, SheetTrigger as CossTrigger } from '@/components/coss/sheet'
import { cn } from '@/lib/utils'

export { Sheet, SheetDescription } from '@/components/coss/sheet'

export function SheetTrigger({ asChild, children, ...props }: ComponentProps<typeof CossTrigger> & { asChild?: boolean }) {
  return <CossTrigger {...props} render={asChild && isValidElement(children) ? children as ReactElement : props.render}>{asChild ? undefined : children}</CossTrigger>
}

export function SheetClose({ asChild, children, ...props }: ComponentProps<typeof CossClose> & { asChild?: boolean }) {
  return <CossClose {...props} render={asChild && isValidElement(children) ? children as ReactElement : props.render}>{asChild ? undefined : children}</CossClose>
}

export function SheetContent({ className, ...props }: ComponentProps<typeof CossContent>) {
  return <CossContent data-slot="sheet-content" className={cn('h-full gap-4 sm:max-w-sm', className)} {...props} />
}

export function SheetHeader({ className, ...props }: ComponentProps<typeof CossHeader>) {
  return <CossHeader className={cn('gap-0.5 p-4', className)} {...props} />
}

export function SheetFooter({ className, ...props }: ComponentProps<typeof CossFooter>) {
  return <CossFooter className={cn('mt-auto p-4', className)} {...props} />
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof CossTitle>) {
  return <CossTitle className={cn('text-base font-medium', className)} {...props} />
}
