import { useId, useRef, useState } from 'react'
import { Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Meter, MeterIndicator, MeterTrack } from '@/components/ui/meter'

export function WritingGoal({ words, goal, onChange }: {
  words: number
  goal: number | null
  onChange: (goal: number | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(false)
  const id = useId()
  const input = useRef<HTMLInputElement>(null)

  function changeOpen(next: boolean) {
    setValue(next && goal !== null ? String(goal) : '')
    setInvalid(false)
    setOpen(next)
  }

  function apply(next: number | null) {
    onChange(next)
    changeOpen(false)
  }

  return <>
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="xs" variant="ghost"><Target />{goal === null ? '写作目标' : '修改目标'}</Button>
      </DialogTrigger>
      <DialogContent initialFocus={input}>
        <DialogHeader>
          <DialogTitle>本章写作目标</DialogTitle>
          <DialogDescription>按本章正文总字数计算，空白不计。目标仅在当前编辑页有效，刷新或离开后清除。</DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={event => {
          event.preventDefault()
          const digits = value.trim()
          if (!/^\d+$/.test(digits) || Number(digits) < 1 || Number(digits) > 999_999) {
            setInvalid(true)
            input.current?.focus()
            return
          }
          apply(Number(digits))
        }}>
          <Label htmlFor={id}>目标字数</Label>
          <Input ref={input} id={id} inputMode="numeric" autoComplete="off" placeholder="例如 3000"
            value={value} aria-invalid={invalid} aria-describedby={invalid ? id + '-error' : undefined}
            onChange={event => { setValue(event.target.value); setInvalid(false) }} />
          {invalid && <p role="alert" id={id + '-error'} className="text-sm text-destructive">请输入 1 至 999999 之间的整数</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {goal !== null && <Button type="button" size="sm" variant="ghost" onClick={() => apply(null)}>取消目标</Button>}
            <Button type="submit" size="sm">确认目标</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
    {goal !== null && <div className="grid w-full gap-1.5 tabular-nums">
      <p className="text-foreground">{words} / {goal} 字 · {words >= goal ? '已达标' : `还差 ${goal - words} 字`}</p>
      <Meter aria-label="本章写作进度" value={Math.min(words, goal)} max={goal}>
        <MeterTrack className="h-1 rounded-full"><MeterIndicator className="rounded-full transition-none" /></MeterTrack>
      </Meter>
    </div>}
  </>
}
