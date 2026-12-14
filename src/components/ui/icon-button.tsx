import { IconButton as MaterialIconButton } from 'm3-expressive-react/IconButton'
import type { ReactNode } from 'react'

interface IconButtonProps {
  label: string
  icon: ReactNode
  disabled?: boolean
  onClick: () => void
}

export function IconButton({ label, onClick, ...props }: IconButtonProps) {
  return <MaterialIconButton {...props} className="breeze-m3 shrink-0" variant="tonal" title={label} aria-label={label}
    onClick={event => {
      const mode = document.documentElement.dataset.motion
      if (mode === 'full') {
        event.currentTarget.animate([{ scale: '0.84' }, { scale: '1.06', offset: 0.55 }, { scale: '1' }],
          { duration: 300, easing: 'ease-out' })
      }
      onClick()
    }} />
}
