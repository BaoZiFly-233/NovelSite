import { Popover as Primitive } from '@base-ui/react/popover'
import { cn } from '@/lib/utils'

export const Popover = Primitive.Root
export const PopoverTrigger = Primitive.Trigger

type ContentProps = Omit<Primitive.Popup.Props, 'className'> & {
  className?: string
} & Pick<Primitive.Positioner.Props, 'align' | 'side' | 'sideOffset' | 'collisionPadding'>

export function PopoverContent({ className, side, align, sideOffset = 6, collisionPadding = 8, ...props }: ContentProps) {
  return <Primitive.Portal>
    <Primitive.Positioner className="z-[100]" side={side} align={align} sideOffset={sideOffset} collisionPadding={collisionPadding}>
      <Primitive.Popup data-slot="popover-content" className={cn(
        'ui-motion-pop origin-[var(--transform-origin)] rounded-2xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none',
        'flex w-72 flex-col gap-2.5 p-2.5', className,
      )} {...props} />
    </Primitive.Positioner>
  </Primitive.Portal>
}
