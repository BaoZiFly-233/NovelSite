import { Select } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PanelSelectProps {
  label: string
  value: string
  items: { value: string; label: string }[]
  onChange: (value: string) => void
  disabled?: boolean
  compact?: boolean
  id?: string
}

export function PanelSelect({ label, value, items, onChange, disabled, compact, id }: PanelSelectProps) {
  return <Select.Root items={items} value={value} disabled={disabled} onValueChange={next => { if (next !== null) onChange(next) }}>
    <Select.Trigger id={id} aria-label={label} data-slot="select-trigger" className={cn(
      'group flex min-w-0 max-w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-input bg-background px-3 text-sm transition-colors outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/24 disabled:cursor-default disabled:opacity-50',
      compact ? 'h-9 rounded-full' : 'h-11 w-full',
    )}>
      <Select.Value className="truncate" />
      <Select.Icon><ChevronDown className="size-4 transition-transform group-aria-expanded:rotate-180" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Positioner data-panel-select="" className="z-[150]" sideOffset={6} alignItemWithTrigger={false} collisionPadding={10}>
        <Select.Popup data-slot="select-content" className={cn('ui-motion-pop max-h-[min(20rem,var(--available-height))] max-w-[var(--available-width)] origin-[var(--transform-origin)] overflow-y-auto overscroll-contain rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none',
          compact ? 'min-w-[var(--anchor-width)]' : 'w-[var(--anchor-width)]')}
        >
          {items.map(item => <Select.Item key={item.value} value={item.value} data-slot="select-item" className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm outline-none data-highlighted:bg-accent data-selected:text-primary">
            <Select.ItemText>{item.label}</Select.ItemText>
            <Select.ItemIndicator><Check className="size-4" /></Select.ItemIndicator>
          </Select.Item>)}
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>
}
