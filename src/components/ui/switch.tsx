import { Switch as MaterialSwitch } from '@language-lit/material3-expressive'

interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  'aria-label'?: string
  'aria-describedby'?: string
}

export function Switch(props: SwitchProps) {
  return <MaterialSwitch {...props} className="breeze-m3 shrink-0" data-slot="switch" />
}
