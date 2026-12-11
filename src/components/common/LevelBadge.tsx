import { useState } from 'react'

import { cn } from '@/lib/utils'
import { LEVELS } from '@/services/level.service'

/**
 * 等级徽章（B 站风格）
 * ─ 默认使用 B 站官方等级图标：public/levels/lv0.svg … lv6.svg
 * ─ 图标加载失败时回退到自绘 SVG（斜切胶囊 + 闪电 + 斜体 LV 数字）
 */
interface LevelBadgeProps {
  level: number
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
  /** 显示等级称号（LV6 据点传说） */
  showTitle?: boolean
}

const HEIGHTS: Record<NonNullable<LevelBadgeProps['size']>, number> = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 28,
  xl: 72,
}

export function LevelBadge({ level, size = 'md', className, showTitle }: LevelBadgeProps) {
  const meta = LEVELS[level] ?? LEVELS[0]!
  const h = HEIGHTS[size]
  const [failed, setFailed] = useState(false)
  const src = `${import.meta.env.BASE_URL}levels/lv${Math.max(0, Math.min(6, level))}.svg`

  return (
    <span className={cn('inline-flex items-center gap-1.5 align-middle', className)}>
      {!failed ? (
        <img
          src={src}
          alt={`LV${level}`}
          style={{ height: h }}
          onError={() => setFailed(true)}
          className="w-auto shrink-0 select-none"
          draggable={false}
        />
      ) : (
        <svg viewBox="0 0 50 20" width={h * 2.5} height={h} role="img" aria-label={`LV${level}`} className="shrink-0 select-none">
          <defs>
            <linearGradient id={`lv-grad-${level}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={meta.color} />
              <stop offset="1" stopColor={meta.color2} />
            </linearGradient>
          </defs>
          <g transform="translate(3.4 0) skewX(-12)">
            <rect x="0.6" y="1.2" width="43" height="17.6" rx="5.2" fill={`url(#lv-grad-${level})`} />
          </g>
          <path d="M13.4 2.6 8.4 11.1h3.5l-2.1 6.4 6.7-9.2h-3.7l1.8-5.7z" fill="#fff" />
          <text x="17.2" y="14.7" fill="#fff" fontSize="10.6" fontWeight="800" fontStyle="italic" fontFamily="'Geist Variable', 'Arial Black', Arial, sans-serif" letterSpacing="-0.3">
            LV
          </text>
          <text x="31.6" y="14.9" fill="#fff" fontSize="12" fontWeight="800" fontStyle="italic" fontFamily="'Geist Variable', 'Arial Black', Arial, sans-serif">
            {level}
          </text>
        </svg>
      )}
      {showTitle && <span className="text-sm font-medium">{meta.title}</span>}
    </span>
  )
}
