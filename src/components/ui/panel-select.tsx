import { Select } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'

export function PanelSelect({ label, value, items, onChange }: {
  label: string
  value: string
  items: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return <Select.Root items={items} value={value} onValueChange={next => { if (next !== null) onChange(next) }}>
    <Select.Trigger aria-label={label} className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/24">
      <Select.Value className="truncate" />
      <Select.Icon><ChevronDown className="size-4" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Positioner data-panel-select="" className="z-[150]" sideOffset={6} alignItemWithTrigger={false}>
        <Select.Popup className="max-h-[min(20rem,var(--available-height))] w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg transition duration-150 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
          {items.map(item => <Select.Item key={item.value} value={item.value} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm outline-none data-highlighted:bg-accent data-selected:text-primary">
            <Select.ItemText>{item.label}</Select.ItemText>
            <Select.ItemIndicator><Check className="size-4" /></Select.ItemIndicator>
          </Select.Item>)}
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>
}
