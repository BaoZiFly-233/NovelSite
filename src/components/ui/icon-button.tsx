import { IconButton as MaterialIconButton } from '@language-lit/material3-expressive'
import type { ReactNode } from 'react'

import { animateOwned } from '@/motion/session'
import { motionTokens } from '@/motion/tokens'

interface IconButtonProps {
  label: string
  icon: ReactNode
  disabled?: boolean
  onClick: () => void
}

export function IconButton({ label, onClick, icon, ...props }: IconButtonProps) {
  return <MaterialIconButton {...props} className="breeze-m3 shrink-0" variant="tonal" title={label} aria-label={label}
    onClick={event => {
      const mode = document.documentElement.dataset.motion
      if (mode === 'full') {
        animateOwned(event.currentTarget, 'press', [{ scale: '0.84' }, { scale: '1.06', offset: 0.55 }, { scale: '1' }],
          { duration: motionTokens.duration.flight * 1000, easing: 'ease-out' })
      }
      onClick()
    }}>{icon}</MaterialIconButton>
}
