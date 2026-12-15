import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, ListTree, Minus, Plus } from 'lucide-react'
import { CollapsibleTrigger } from '@/components/ui/collapsible'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useUIStore } from '@/services/ui.service'

const modes = [
  ['keep', '连线 · 保留主评', '收起时只隐藏下方回复'],
  ['compact', '连线 · 一起收起', '收起时只保留昵称'],
  ['indent', '仅缩进', '隐藏连线，展开已加载的回复'],
] as const

export function CommentTreeMenu({ drawer }: { drawer: boolean }) {
  const mode = useUIStore(state => state.commentTree)
  const change = useUIStore(state => state.setCommentTree)
  const [open, setOpen] = useState(false)
  const height = useUIStore(state => state.commentHeight)
  const resize = useUIStore(state => state.setCommentHeight)
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger className="comment-tree-menu" aria-label="树状评论显示方式" title="树状评论显示方式"><ListTree size={17} /></PopoverTrigger>
    <PopoverContent data-reader-panel="" align="end" className="w-60 gap-1 p-1.5">
      {modes.map(([value, title, description]) => <button key={value} type="button" aria-pressed={mode === value}
        className="flex items-center justify-between rounded-md px-3 py-2 text-left hover:bg-muted aria-pressed:bg-primary/10"
        onClick={() => { change(value); setOpen(false) }}>
        <span>{title}<span className="mt-0.5 block text-xs text-muted-foreground">{description}</span></span>
        {mode === value && <Check size={16} className="text-primary" />}
      </button>)}
      {!drawer && <div className="border-t px-3 py-2">
        <div className="flex items-center justify-between">长讨论独立滚动
          <Switch aria-label="长讨论独立滚动" checked={height > 0} onCheckedChange={enabled => resize(enabled ? 480 : 0)} />
        </div>
        {height > 0 && <div className="mt-2 text-xs text-muted-foreground">最大高度 {height} 像素
          <Slider label="讨论最大高度" min={240} max={960} step={24} value={height} onValueChange={resize} />
        </div>}
      </div>}
    </PopoverContent>
  </Popover>
}

type LayoutTask = {
  measure: () => unknown | null
  paint: (layout: any) => void
}
const layoutQueue = new Set<LayoutTask>()
let layoutFrame = 0
function flushCommentLayout() {
  layoutFrame = 0
  const tasks = [...layoutQueue]
  layoutQueue.clear()
  const measured: Array<{ task: LayoutTask; layout: unknown }> = []
  for (const task of tasks) {
    try {
      const layout = task.measure()
      if (layout != null) measured.push({ task, layout })
    } catch { /* 元素已卸载或暂时不可测量 */ }
  }
  for (const { task, layout } of measured) {
    try { task.paint(layout) } catch { /* 忽略失效节点 */ }
  }
}
function scheduleCommentLayout(measure: LayoutTask['measure'], paint: LayoutTask['paint']) {
  const task = { measure, paint }
  layoutQueue.add(task)
  if (!layoutFrame) layoutFrame = window.requestAnimationFrame(flushCommentLayout)
  return () => { layoutQueue.delete(task) }
}

export function CommentGuide({ name, expanded, compact, childrenIds, hidden, onTail }: {
  name: string; expanded: boolean; compact: boolean; childrenIds: string[]; hidden: number; onTail: (id?: string) => void
}) {
  const lines = useRef<SVGPathElement>(null)
  const id = useId()
  const childKey = childrenIds.join(',')
  useLayoutEffect(() => {
    const path = lines.current
    const branch = path?.closest('.comment-branch')
    const avatar = branch?.querySelector(':scope > .comment-row .comment-avatar')
    if (!path || !branch || !avatar || compact) return
    const children = branch.querySelectorAll(':scope > .comment-children > .comment-branch')
    const face = avatar.parentElement!
    const toggles = face.querySelectorAll<HTMLButtonElement>('.comment-tail')
    const anchors = Array.from(children, child => child.querySelector('.comment-avatar')!)
    let cancelled = false
    const measure = () => {
      if (cancelled || !path.isConnected) return null
      const origin = path.ownerSVGElement!.getBoundingClientRect()
      const top = avatar.getBoundingClientRect().bottom - origin.top
      const forks: string[] = []
      let bottom = 24
      const centers: number[] = []
      if (expanded) for (const anchor of anchors) {
        const rect = anchor.getBoundingClientRect()
        const folded = !rect.width
        const target = folded ? anchor.parentElement!.getBoundingClientRect() : rect
        const reach = target.left - origin.left - (folded ? 7 : 12)
        if (reach <= 0 || !target.height) continue
        const center = target.top + target.height / 2 - origin.top
        centers.push(center)
        const radius = Math.min(12, reach, Math.max(0, center - top))
        bottom = center - radius
        forks.push(`M12 ${bottom} a${radius} ${radius} 0 0 0 ${radius} ${radius} h${reach - radius}`)
      }
      const offset = origin.top - face.getBoundingClientRect().top
      const positions: Array<string | null> = []
      toggles.forEach((_, index) => {
        const positionIndex = hidden ? centers.length - 1 : index
        const center = centers[positionIndex]
        if (center == null) { positions.push(null); return }
        const next = centers[positionIndex + 1]
        const row = anchors[positionIndex]!.closest('.comment-row')!.getBoundingClientRect()
        const position = next == null ? Math.max(center + 26, row.bottom - origin.top - 14) : (center + next) / 2
        if (next == null) bottom = position
        positions.push(`${position + offset - 12}px`)
      })
      return { top, bottom, forks, positions }
    }
    const paint = (layout: { top: number; bottom: number; forks: string[]; positions: Array<string | null> }) => {
      if (cancelled || !path.isConnected) return
      path.setAttribute('d', `M12 ${layout.top} V${layout.bottom} ${layout.forks.join(' ')}`)
      toggles.forEach((toggle, index) => {
        const position = layout.positions[index]
        if (position == null) return
        toggle.style.top = position
      })
    }
    let cancelScheduled: (() => void) | undefined
    const schedule = () => {
      cancelScheduled?.()
      cancelScheduled = scheduleCommentLayout(measure, paint)
    }
    schedule()
    const observer = new ResizeObserver(schedule)
    observer.observe(branch)
    return () => { cancelled = true; cancelScheduled?.(); observer.disconnect() }
  }, [expanded, compact, childKey, hidden])

  const label = `${expanded ? '折叠' : '展开'}${name}的回复`
  return <><CollapsibleTrigger className="comment-fold" aria-label={label} title={label}>
    {!compact && <svg className="comment-guide" width="24" height="24" aria-hidden="true">
      <path ref={lines} id={id} />
      <use href={`#${id}`} />
    </svg>}
    <span>{expanded ? <Minus /> : <Plus />}</span>
  </CollapsibleTrigger>
  {expanded && (hidden ? childrenIds.slice(-1) : childrenIds.slice(0, -1)).map(childId => {
    const title = hidden ? `展开后续 ${hidden} 条同级回复` : '收起后续同级回复'
    return <button type="button" className="comment-tail" key={childId} title={title} aria-label={title}
      aria-expanded={!hidden} onClick={() => onTail(hidden ? undefined : childId)}>
      <span>{hidden ? <Plus /> : <Minus />}</span>
    </button>
  })}</>
}
