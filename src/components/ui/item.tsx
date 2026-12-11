import { Slot } from 'radix-ui'
import type * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { Separator } from '@/components/ui/separator'

/**
 * Item：密集列表行（shadcn item 风格）
 * 榜单、书架、动态侧栏、更新列表都用它拼，保证全站行高与间距一致。
 */
const itemVariants = cva('group/item flex w-full items-center gap-3 rounded-md border border-transparent text-sm transition-colors', {
  variants: {
    variant: {
      default: 'bg-transparent',
      outline: 'border-border bg-card',
      muted: 'bg-muted/50',
    },
    size: {
      default: 'p-3',
      sm: 'px-2.5 py-2',
      xs: 'gap-2 px-2 py-1.5',
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
})

function Item({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof itemVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'div'
  return <Comp data-slot="item" className={cn(itemVariants({ variant, size }), className)} {...props} />
}

function ItemGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="item-group" className={cn('group/item-group flex flex-col divide-y divide-border/60', className)} {...props} />
}

function ItemSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
  return <Separator data-slot="item-separator" className={cn('my-0', className)} {...props} />
}

const itemMediaVariants = cva('flex shrink-0 items-center justify-center', {
  variants: {
    variant: {
      default: '',
      icon: 'size-8 rounded-md border border-border bg-muted text-muted-foreground [&_svg]:size-4',
      image: 'size-10 overflow-hidden rounded-md',
    },
  },
  defaultVariants: { variant: 'default' },
})

function ItemMedia({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof itemMediaVariants>) {
  return <div data-slot="item-media" className={cn(itemMediaVariants({ variant }), className)} {...props} />
}

function ItemContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="item-content" className={cn('flex min-w-0 flex-1 flex-col gap-0.5', className)} {...props} />
}

function ItemTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="item-title" className={cn('truncate leading-snug font-medium', className)} {...props} />
}

function ItemDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="item-description" className={cn('line-clamp-2 text-xs leading-relaxed text-muted-foreground', className)} {...props} />
}

function ItemActions({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="item-actions" className={cn('flex shrink-0 items-center gap-1', className)} {...props} />
}

export { Item, ItemGroup, ItemSeparator, ItemMedia, ItemContent, ItemTitle, ItemDescription, ItemActions }
