import { Menu as Primitive } from '@base-ui/react/menu'
import { cn } from '@/lib/utils'

export const DropdownMenu = Primitive.Root
export const DropdownMenuTrigger = Primitive.Trigger

type ContentProps = Omit<Primitive.Popup.Props, 'className'> & {
  className?: string
} & Pick<Primitive.Positioner.Props, 'align' | 'side' | 'sideOffset' | 'collisionPadding'>

export function DropdownMenuContent({ className, side, align, sideOffset = 6, collisionPadding = 8, ...props }: ContentProps) {
  return <Primitive.Portal>
    <Primitive.Positioner className="z-[100]" side={side} align={align} sideOffset={sideOffset} collisionPadding={collisionPadding}>
      <Primitive.Popup data-slot="dropdown-menu-content" className={cn(
        'ui-motion-pop origin-[var(--transform-origin)] rounded-2xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none',
        'max-h-[var(--available-height)] min-w-36 overflow-y-auto overscroll-contain p-1.5', className,
      )} {...props} />
    </Primitive.Positioner>
  </Primitive.Portal>
}

const itemStyle = 'flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent [&_svg]:size-4'

export function DropdownMenuItem({ variant, ...props }: Primitive.Item.Props & { variant?: 'destructive' }) {
  return <Primitive.Item data-slot="dropdown-menu-item" data-variant={variant} className={cn(itemStyle,
    variant === 'destructive' && 'text-destructive data-highlighted:bg-destructive/10')} {...props} />
}

export function DropdownMenuLink(props: Primitive.LinkItem.Props) {
  return <Primitive.LinkItem closeOnClick data-slot="dropdown-menu-item" className={itemStyle} {...props} />
}

export function DropdownMenuSeparator() {
  return <Primitive.Separator className="my-1 h-px bg-border" />
}
