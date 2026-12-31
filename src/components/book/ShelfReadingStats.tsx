import { ChartNoAxesColumn } from 'lucide-react'
import { useEffect, useReducer, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { apiRequest } from '@/lib/api'
import { cn, formatMinutes } from '@/lib/utils'
import { useReaderService } from '@/services/reader.service'
import type { ReadingStats } from '../../../shared/contracts/profile'

type ReadingDays = ReadingStats['days']

// 两个接口都补齐站点自然日，且同日分钟数只累加。按日期合并，避免迟到的响应回退日期或时长。
function mergeWeek(previous: ReadingDays, incoming: ReadingDays): ReadingDays {
  const log: Record<string, number> = {}
  for (const { date, minutes } of [...previous, ...incoming]) {
    log[date] = Math.max(log[date] ?? 0, minutes)
  }
  return Object.keys(log).sort().slice(-7).map(date => ({ date, minutes: log[date] }))
}

function dayLabel(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`
}

function ReadingChart({ days }: { days: ReadingDays }) {
  const [selectedDate, setSelectedDate] = useState<string>()
  const dateIndex = days.findIndex(day => day.date === selectedDate)
  const selected = dateIndex === -1 ? days.length - 1 : dateIndex
  const current = days[selected]
  const total = days.reduce((sum, day) => sum + day.minutes, 0)
  const peak = Math.max(60, ...days.map(day => day.minutes))
  const month = days.length === 30
  return <>
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm tabular-nums">
      <p role="status"><span className="sr-only">近{days.length}天</span>共 <strong>{formatMinutes(total)}</strong></p>
      <p className="text-xs text-primary">{selected === days.length - 1 ? '今日' : dayLabel(current.date)} {formatMinutes(current.minutes)}</p>
    </div>
    <div className="relative mt-2 rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring">
      <div aria-hidden="true" className="flex h-20 text-[11px] text-muted-foreground tabular-nums">
        {days.map(({ date, minutes }, index) => (
          <div key={date} className="relative flex min-w-0 flex-1 flex-col items-center">
            <div className={cn('flex h-14 w-3/4 max-w-7 items-end rounded-full', index === selected && 'bg-primary/10')}>
              <span className={cn('w-full rounded-full', minutes ? 'bg-primary/60' : 'bg-primary/15', index === selected && 'bg-primary')}
                style={{ height: minutes ? Math.max(7, Math.round(minutes / peak * 56)) : 3 }} />
            </div>
            {(!month || index % 7 === 0 && index < 28 || index === 29) && (
              <span className={cn('absolute bottom-0 whitespace-nowrap', month && index === 0 && 'left-0', month && index === 29 && 'right-0')}>
                {dayLabel(date)}
              </span>
            )}
          </div>
        ))}
      </div>
      <input type="range" min={0} max={days.length - 1} value={selected}
        aria-label="每日阅读时长" aria-valuetext={`${current.date} 阅读 ${current.minutes} 分钟`}
        className={cn('absolute inset-0 m-0 size-full cursor-pointer appearance-none opacity-0 [&::-webkit-slider-thumb]:appearance-none',
          month ? '[&::-webkit-slider-thumb]:w-1/30 [&::-moz-range-thumb]:w-1/30' : '[&::-webkit-slider-thumb]:w-1/7 [&::-moz-range-thumb]:w-1/7')}
        onChange={event => {
          const value = event.currentTarget.valueAsNumber
          setSelectedDate(value === days.length - 1 ? undefined : days[value].date)
        }} />
    </div>
  </>
}

function PendingStats({ range }: { range: 7 | 30 }) {
  return <p data-loading-placeholder="" role="status" className="py-9 text-center text-sm text-muted-foreground">正在加载近{range}天阅读时长…</p>
}

function MonthStats({ retry, updateWeek }: { retry: () => void; updateWeek: (days: ReadingDays) => void }) {
  const [days, setDays] = useState<ReadingDays | null>()
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<ReadingStats>('me/reading-stats?days=30', 'GET', undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        if (!Array.isArray(result.days) || result.days.length !== 30) return setDays(null)
        setDays(result.days)
        updateWeek(result.days.slice(-7))
      })
      .catch(() => { if (!controller.signal.aborted) setDays(null) })
    return () => controller.abort()
  }, [updateWeek])
  if (days === undefined) return <PendingStats range={30} />
  if (!days) return <div className="flex flex-wrap items-center justify-center gap-2 py-8">
    <p role="alert" className="text-sm text-muted-foreground">近30天阅读时长加载失败</p>
    <Button size="sm" variant="outline" onClick={retry}>重试</Button>
  </div>
  return <ReadingChart days={days} />
}

export function ShelfReadingStats({ ready }: { ready: boolean }) {
  const log = useReaderService(state => state.readingLog)
  const [week, updateWeek] = useReducer(mergeWeek, [])
  const [range, setRange] = useState<7 | 30>(7)
  const [attempt, setAttempt] = useState(0)
  const monthButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (ready) updateWeek(Object.entries(log).map(([date, minutes]) => ({ date, minutes })))
  }, [ready, log])
  return <section aria-label="我的阅读时长" className="shelf-week min-w-0 px-4 py-3 sm:px-5">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
      <h2 className="flex items-center gap-1.5 text-base font-bold"><ChartNoAxesColumn className="size-5 text-primary" aria-hidden="true" />阅读时长</h2>
      <SegmentedControl size="sm" role="group" aria-label="阅读统计范围" className="expressive-group">
        {([7, 30] as const).map(value => (
          <SegmentedControlItem key={value} ref={value === 30 ? monthButton : undefined}
            className="text-sm text-muted-foreground" aria-pressed={range === value}
            data-checked={range === value ? '' : undefined} onClick={() => setRange(value)}>
            近{value}天
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
    <div className="min-h-[108px]">
      {range === 30 ? <MonthStats key={attempt} updateWeek={updateWeek} retry={() => {
        monthButton.current?.focus()
        setAttempt(value => value + 1)
      }} /> : week.length ? <ReadingChart days={week} /> : <PendingStats range={7} />}
    </div>
  </section>
}
