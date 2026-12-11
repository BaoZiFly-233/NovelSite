import { ArrowRight, Award, CalendarCheck, Check, Flame, Sparkles, Zap } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { LevelBadge } from '@/components/common/LevelBadge'
import { NumberTicker } from '@/components/magicui/NumberTicker'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn, todayKey } from '@/lib/utils'
import { DAILY_TASKS, GROWTH_TASKS, LEVELS, type LevelTask, levelProgress, taskStatus, useLevelService } from '@/services/level.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'

export default function LevelPage() {
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  const exp = useLevelService((s) => s.exp)
  const todayExp = useLevelService((s) => s.todayExp)
  const streak = useLevelService((s) => s.streak)
  const lastCheckIn = useLevelService((s) => s.lastCheckIn)
  const checkInDays = useLevelService((s) => s.checkInDays)
  const daily = useLevelService((s) => s.daily)
  const growth = useLevelService((s) => s.growth)
  const logs = useLevelService((s) => s.logs)
  const [tab, setTab] = useState('daily')

  const prog = levelProgress(exp)
  const checkedToday = lastCheckIn === todayKey()

  // 最近 14 天签到
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (13 - i))
    const key = todayKey(d)
    return { key, label: `${d.getMonth() + 1}/${d.getDate()}`, weekday: '日一二三四五六'[d.getDay()] ?? '', checked: checkInDays.includes(key), today: i === 13 }
  })

  const onCheckIn = () => {
    if (!me) {
      setAuthOpen(true)
      return
    }
    const res = useLevelService.getState().checkIn()
    if (res.ok) toast.success(`签到成功，连续 ${res.streak} 天`, { description: `经验 +${res.reward}` })
    else toast('今天已经签过到了')
  }

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold sm:text-3xl">等级中心</h1>
        <p className="mt-1 text-sm text-muted-foreground">做任务攒经验，升级解锁更多站内权益</p>
      </header>

      {/* 等级卡 */}
      <section className="relative overflow-hidden rounded-lg border border-border/70 bg-card p-5 sm:p-8">
        <div
          className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full opacity-15 blur-3xl"
          style={{ background: prog.level.color }}
        />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center">
          <div className="flex items-center gap-5">
            <LevelBadge level={prog.level.level} size="xl" />
            <div>
              <p className="text-xs text-muted-foreground">当前等级</p>
              <h2 className="text-2xl font-bold">
                LV{prog.level.level} · {prog.level.title}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">今日已获得 {todayExp} 经验</p>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-end justify-between text-xs">
              <span className="text-muted-foreground">
                经验 <b className="text-base text-foreground">{exp}</b>
                {prog.next && ` / ${prog.next.need}`}
              </span>
              {prog.next ? (
                <span className="text-muted-foreground">
                  距离 <b className="text-foreground">LV{prog.next.level}</b> 还差 <b className="text-primary">{prog.remain}</b>
                </span>
              ) : (
                <span className="text-primary">已满级</span>
              )}
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{ width: `${prog.percent}%`, background: `linear-gradient(90deg, ${prog.level.color}, ${prog.level.color2})` }}
              />
            </div>
            {prog.next && (
              <p className="mt-2 text-[11px] text-muted-foreground">下一级解锁：{prog.next.perks.join(' / ')}</p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="text-right">
              <p className="inline-flex items-center gap-1 text-xl font-bold">
                <Flame className="size-4 text-primary" />
                <NumberTicker value={streak} />
              </p>
              <p className="text-[11px] text-muted-foreground">连续签到</p>
            </div>
            <Button size="lg" onClick={onCheckIn} disabled={checkedToday && !!me} variant={checkedToday ? 'secondary' : 'default'}>
              <CalendarCheck className="size-4" />
              {checkedToday ? '今日已签' : '签到'}
            </Button>
          </div>
        </div>

        {/* 签到日历 */}
        <div className="relative mt-6 border-t border-border/60 pt-4">
          <p className="mb-2 text-xs text-muted-foreground">最近 14 天</p>
          <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-14">
            {days.map((d) => (
              <div key={d.key} className="flex flex-col items-center gap-1">
                <span
                  className={cn(
                    'flex size-7 items-center justify-center rounded-full text-[11px] transition-colors sm:size-8',
                    d.checked ? 'bg-primary text-white' : 'bg-muted text-muted-foreground',
                    d.today && !d.checked && 'ring-2 ring-primary/60',
                  )}
                >
                  {d.checked ? <Check className="size-3.5" /> : d.weekday}
                </span>
                <span className="text-[10px] text-muted-foreground">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 等级阶梯 */}
      <section className="mt-6 rounded-lg border border-border/70 bg-card p-5">
        <h2 className="text-base font-bold">等级阶梯</h2>
        <div className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1">
          {LEVELS.map((l, i) => {
            const reached = exp >= l.need
            return (
              <div key={l.level} className="flex shrink-0 items-center gap-2">
                <div
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-lg border px-4 py-3 transition-all',
                    l.level === prog.level.level ? 'border-primary bg-primary/5' : reached ? 'border-border/70' : 'border-dashed border-border opacity-60',
                  )}
                >
                  <LevelBadge level={l.level} size="lg" />
                  <span className="text-xs font-medium">{l.title}</span>
                  <span className="text-[10px] text-muted-foreground">{l.need} 经验</span>
                </div>
                {i < LEVELS.length - 1 && <ArrowRight className="size-4 shrink-0 text-muted-foreground/40" />}
              </div>
            )
          })}
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* 任务 */}
        <section>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList variant="line" className="h-9">
              <TabsTrigger value="daily" className="gap-1.5">
                <Zap className="size-3.5" />
                每日任务
              </TabsTrigger>
              <TabsTrigger value="growth" className="gap-1.5">
                <Sparkles className="size-3.5" />
                成长任务
              </TabsTrigger>
            </TabsList>
            <TabsContent value="daily" className="mt-3 space-y-2">
              {DAILY_TASKS.map((t) => (
                <TaskRow key={t.id} task={t} state={{ daily, growth }} />
              ))}
            </TabsContent>
            <TabsContent value="growth" className="mt-3 space-y-2">
              {GROWTH_TASKS.map((t) => (
                <TaskRow key={t.id} task={t} state={{ daily, growth }} />
              ))}
            </TabsContent>
          </Tabs>
        </section>

        {/* 权益 + 明细 */}
        <aside className="space-y-4">
          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="flex items-center gap-1.5 text-base font-bold">
              <Award className="size-4 text-primary" />
              等级权益
            </h3>
            <div className="mt-3 space-y-2.5">
              {LEVELS.map((l) => {
                const reached = exp >= l.need
                return (
                  <div key={l.level} className={cn('flex gap-3 rounded-lg p-2', l.level === prog.level.level && 'bg-primary/5')}>
                    <LevelBadge level={l.level} size="sm" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium">
                        {l.title}
                        {reached ? (
                          <span className="ml-1.5 text-[10px] text-primary">已解锁</span>
                        ) : (
                          <span className="ml-1.5 text-[10px] text-muted-foreground">{l.need} 经验</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{l.perks.join(' · ')}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">经验明细</h3>
            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
              {logs.map((l) => (
                <div key={l.id} className="flex items-center justify-between text-xs">
                  <span className="truncate text-muted-foreground">
                    {l.reason}
                    <span className="ml-1.5 text-[10px] opacity-70"><TimeAgo date={l.at} /></span>
                  </span>
                  <span className="shrink-0 font-medium text-primary tabular-nums">+{l.amount}</span>
                </div>
              ))}
              {logs.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">还没有经验记录</p>}
            </div>
          </div>
        </aside>
      </div>

      <p className="mt-8 text-center text-[11px] text-muted-foreground">
        等级区间参考 B 站（LV0 0 / LV1 50 / LV2 200 / LV3 1500 / LV4 4500 / LV5 10800 / LV6 28800）· 等级图标为自绘 SVG
      </p>
    </div>
  )
}

function TaskRow({ task, state }: { task: LevelTask; state: { daily: Record<string, number>; growth: Record<string, number> } }) {
  const st = taskStatus(task, state)
  const percent = Math.min(100, (st.done / st.target) * 100)
  return (
    <div className={cn('flex items-center gap-3 rounded-lg border border-border/70 bg-card p-3.5 transition-colors', st.completed && 'bg-muted/30')}>
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', st.completed ? 'bg-primary/15 text-primary' : 'bg-primary/10 text-primary')}>
        {st.completed ? <Check className="size-4" /> : <Zap className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium">{task.title}</p>
          <span className="rounded-full bg-primary/10 px-1.5 py-px text-[10px] text-primary">+{task.reward} 经验</span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{task.desc}</p>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
          </div>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
            {st.done}/{st.target}
          </span>
        </div>
      </div>
      {st.completed ? (
        <span className="shrink-0 text-xs text-primary">已完成</span>
      ) : (
        task.href && (
          <Button asChild variant="outline" size="xs" className="shrink-0">
            <Link to={task.href}>{task.cta ?? '去完成'}</Link>
          </Button>
        )
      )}
    </div>
  )
}
