import { useState } from 'react'

import { cn } from '@/lib/utils'
import { MAX_LEVEL } from '@/services/level.service'

/**
 * 等级图标（纯展示，不带任何权限）
 * ─ 默认使用 B 站官方等级图标：public/levels/lv0.svg … lv6.svg
 * ─ 图标加载失败时回退到自绘 SVG（斜切胶囊 + 闪电 + 斜体 LV 数字）
 */
interface LevelBadgeProps {
  level: number
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}

const HEIGHTS: Record<NonNullable<LevelBadgeProps['size']>, number> = {
  xs: 16,
  sm: 18,
  md: 23,
  lg: 32,
  xl: 72,
}

const FALLBACK_COLORS = ['#C0C0C0', '#C0C0C0', '#8BD29B', '#7BCDEF', '#FEBB8B', '#EE672A', '#FF0000']

export function LevelBadge({ level, size = 'md', className }: LevelBadgeProps) {
  const lv = Math.max(0, Math.min(MAX_LEVEL, Math.round(Number(level) || 0)))
  const h = HEIGHTS[size]
  const [failed, setFailed] = useState(false)
  const src = `${import.meta.env.BASE_URL}levels/lv${lv}.svg`

  if (!failed) {
    return (
      <img
        src={src}
        alt={`LV${lv}`}
        style={{ height: h, width: Math.round(h * 1.86) }}
        onError={() => setFailed(true)}
        className={cn('inline-block w-auto shrink-0 select-none align-middle', className)}
        draggable={false}
      />
    )
  }

  return (
    <svg
      viewBox="0 0 50 20"
      width={h * 2.5}
      height={h}
      role="img"
      aria-label={`LV${lv}`}
      className={cn('inline-block shrink-0 select-none align-middle', className)}
    >
      <g transform="translate(3.4 0) skewX(-12)">
        <rect x="0.6" y="1.2" width="43" height="17.6" rx="5.2" fill={FALLBACK_COLORS[lv]} />
      </g>
      <path d="M13.4 2.6 8.4 11.1h3.5l-2.1 6.4 6.7-9.2h-3.7l1.8-5.7z" fill="#fff" />
      <text x="17.2" y="14.7" fill="#fff" fontSize="10.6" fontWeight="800" fontStyle="italic" fontFamily="'Geist Variable', 'Arial Black', Arial, sans-serif" letterSpacing="-0.3">
        LV
      </text>
      <text x="31.6" y="14.9" fill="#fff" fontSize="12" fontWeight="800" fontStyle="italic" fontFamily="'Geist Variable', 'Arial Black', Arial, sans-serif">
        {lv}
      </text>
    </svg>
  )
}
