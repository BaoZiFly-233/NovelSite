import { Switch as MaterialSwitch } from 'm3-expressive-react/Switch'

interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  'aria-label'?: string
}

export function Switch({ checked, onCheckedChange, ...props }: SwitchProps) {
  return <MaterialSwitch {...props} className="breeze-m3 m3-switch" data-slot="switch" selected={checked}
    onChange={(_, selected) => onCheckedChange(selected)} />
}
