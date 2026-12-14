import { Chip } from 'm3-expressive-react/Chip'

interface FilterChipProps {
  label: string
  selected: boolean
  onClick: () => void
}

export function FilterChip({ label, selected, onClick }: FilterChipProps) {
  return <Chip className="breeze-m3 filter-choice" variant="filter" label={label} selected={selected} onClick={onClick} />
}
