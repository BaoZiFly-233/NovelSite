import { Chip } from '@language-lit/material3-expressive'

interface FilterChipProps {
  label: string
  selected: boolean
  onClick: () => void
}

export function FilterChip({ label, selected, onClick }: FilterChipProps) {
  return <Chip className="breeze-m3 filter-choice" kind="filter" shape="expressive" selected={selected} onSelectedChange={onClick}>{label}</Chip>
}
