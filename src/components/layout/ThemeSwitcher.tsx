import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { COLOR_THEMES, type ThemeMode, useUIStore } from '@/services/ui.service'

const MODES: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: '浅色', icon: Sun },
  { id: 'dark', label: '深色', icon: Moon },
  { id: 'system', label: '系统', icon: Monitor },
]

/** 外观切换：明暗模式 + 主题色 */
export function ThemeSwitcher({ className }: { className?: string }) {
  const theme = useUIStore((s) => s.theme)
  const colorTheme = useUIStore((s) => s.colorTheme)
  const setTheme = useUIStore((s) => s.setTheme)
  const setColorTheme = useUIStore((s) => s.setColorTheme)

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className={cn('text-muted-foreground', className)} aria-label="外观">
          <Palette className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 p-3">
        <div>
          <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">模式</p>
          <div className="grid grid-cols-3 gap-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => setTheme(m.id)}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors',
                  theme === m.id ? 'border-primary bg-primary/8 text-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                )}
              >
                <m.icon className="size-3.5" />
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">主题色</p>
          <div className="grid grid-cols-4 gap-1.5">
            {COLOR_THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setColorTheme(t.id)}
                className={cn(
                  'group flex flex-col items-center gap-1 rounded-md p-1.5 transition-colors hover:bg-muted',
                  colorTheme === t.id && 'bg-muted',
                )}
                aria-label={t.name}
              >
                <span
                  style={{ backgroundColor: t.swatch }}
                  className="flex size-5 items-center justify-center rounded-full ring-offset-2 ring-offset-popover transition-transform group-hover:scale-105 data-[active=true]:ring-2 data-[active=true]:ring-ring"
                  data-active={colorTheme === t.id}
                >
                  {colorTheme === t.id && <Check className="size-3 text-white" />}
                </span>
                <span className="text-[10px] text-muted-foreground">{t.name}</span>
              </button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
