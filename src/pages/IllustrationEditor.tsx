import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, GripVertical, ImagePlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import { assetUrl, uploadIllustration } from '@/lib/api'
import { maxCaption, maxIllustrations, minIllustrationWidth, splitParagraphs } from '../../shared/contracts/illustrations'
import type { Illustration } from '../../shared/contracts/reader'

interface Props {
  content: string
  illustrations?: Illustration[]
  disabled?: boolean
  onChange: (pictures: Illustration[]) => void
  onBusy: (busy: boolean) => void
}

const alignments = [['left', '靠左', AlignLeft], ['center', '居中', AlignCenter], ['right', '靠右', AlignRight]] as const

function AnchorField({ order, value, max, onChange }: { order: number; value: number; max: number; onChange: (anchor: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <Input type="number" aria-label={`插画 ${order} 的段落`} min={1} max={max} value={draft ?? value} className="w-20"
    onBlur={() => setDraft(null)} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    onChange={event => {
      setDraft(event.target.value)
      const next = event.target.valueAsNumber
      if (Number.isSafeInteger(next) && next >= 1 && next <= max) onChange(next - 1)
    }} />
}

export function IllustrationEditor({ content, illustrations = [], disabled, onChange, onBusy }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState<number | null>(null)
  const drag = useRef<number | null>(null)
  const lines = useMemo(() => illustrations.length ? splitParagraphs(content) : [], [content, illustrations.length])
  const latest = useRef({ onChange, illustrations, content })
  useLayoutEffect(() => { latest.current = { onChange, illustrations, content } }, [onChange, illustrations, content])
  useEffect(() => () => controller.current?.abort(), [])

  async function upload(files: File[]) {
    if (!files.length || controller.current || disabled) return
    if (illustrations.length + files.length > maxIllustrations) return toast.error(`每章最多 ${maxIllustrations} 张插画`)
    const operation = new AbortController()
    controller.current = operation
    setBusy(true)
    onBusy(true)
    const pictures: Illustration[] = []
    try {
      for (const file of files) {
        const asset = await uploadIllustration(file, operation.signal)
        pictures.push({ ...asset, anchor: 0, caption: '', sizePercent: 100, align: 'center', position: 'after' })
      }
      if (!operation.signal.aborted) {
        const current = latest.current
        const anchor = Math.max(0, splitParagraphs(current.content).length - 1)
        current.onChange([...current.illustrations, ...pictures.map(picture => ({ ...picture, anchor }))])
      }
    } catch (error) {
      if (!operation.signal.aborted) toast.error('本次未插入图片', { description: error instanceof Error ? error.message : '请检查文件和网络' })
    } finally {
      controller.current = null
      if (!operation.signal.aborted) { setBusy(false); onBusy(false) }
    }
  }

  function move(from: number, to: number) {
    if (disabled || busy || from === to || to < 0 || to >= illustrations.length) return
    const pictures = [...illustrations]
    const [item] = pictures.splice(from, 1)
    pictures.splice(to, 0, item)
    onChange(pictures)
  }

  return <fieldset disabled={busy || disabled} className="mt-4 min-w-0 space-y-3" aria-label="章节插画">
    <div className="flex flex-wrap items-center gap-3">
      <input ref={input} hidden multiple aria-label="上传章节插画" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        void upload(files)
      }} />
      <Button size="sm" variant="secondary" disabled={illustrations.length >= maxIllustrations} onClick={() => input.current?.click()}><ImagePlus />{busy ? '正在上传…' : '插入插画'}</Button>
      <span className="text-xs text-muted-foreground" role="status">{illustrations.length ? `${illustrations.length} 张 · 同一位置按列表顺序展示` : '每张最多 4 MB · 支持多选'}</span>
    </div>
    {illustrations.map((picture, index) => {
      const number = index + 1
      const edit = (patch: Partial<Illustration>) => {
        if (!disabled && !busy) onChange(illustrations.map((item, slot) => slot === index ? { ...item, ...patch } : item))
      }
      return <div key={`${index}:${picture.url}`} className={`grid min-w-0 gap-3 rounded-2xl border bg-muted/30 p-3 motion-safe:transition-colors sm:grid-cols-[8rem_1fr] ${target === index ? 'border-primary bg-primary/10' : 'border-transparent'}`}
        onDragOver={event => { if (drag.current !== null) { event.preventDefault(); setTarget(index) } }}
        onDrop={event => { if (drag.current !== null) { event.preventDefault(); move(drag.current, index); setTarget(null); drag.current = null } }}>
        <div className="flex items-center gap-2 sm:flex-col">
          <img className="size-20 rounded-xl bg-background object-contain sm:size-32" draggable={false} src={assetUrl(picture.url)} alt={picture.caption || `插画 ${number}`} loading="lazy" />
          <div className="flex items-center gap-1">
            <span draggable={!disabled && !busy} className="hidden cursor-grab p-1 text-muted-foreground sm:block" title="拖动排序"
              onDragStart={event => { drag.current = index; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(number)) }}
              onDragEnd={() => { drag.current = null; setTarget(null) }}><GripVertical className="size-4" /></span>
            <Button variant="ghost" size="icon-sm" aria-label={`上移插画 ${number}`} disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp /></Button>
            <Button variant="ghost" size="icon-sm" aria-label={`下移插画 ${number}`} disabled={number === illustrations.length} onClick={() => move(index, index + 1)}><ArrowDown /></Button>
            <Button variant="ghost" size="icon-sm" aria-label={`移除插画 ${number}`} onClick={() => onChange(illustrations.filter((_, slot) => slot !== index))}><Trash2 /></Button>
          </div>
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-1">第<AnchorField order={number} value={picture.anchor + 1} max={Math.max(1, lines.length)} onChange={anchor => edit({ anchor })} />段</label>
            <div className="flex rounded-full bg-background p-0.5">{(['before', 'after'] as const).map(position => <Button key={position} size="xs" aria-pressed={picture.position === position} variant={picture.position === position ? 'secondary' : 'ghost'} onClick={() => edit({ position })}>{position === 'before' ? '段前' : '段后'}</Button>)}</div>
          </div>
          <p className="truncate text-xs text-muted-foreground">{lines[picture.anchor] || '写下正文后，插图会定位到对应段落。'}</p>
          <div className="flex items-center gap-2">
            <div className="flex shrink-0 rounded-full bg-background p-0.5">{alignments.map(([align, name, Icon]) => <Button key={align} size="icon-sm" aria-label={`插画 ${number} ${name}`} aria-pressed={picture.align === align} variant={picture.align === align ? 'secondary' : 'ghost'} onClick={() => edit({ align })}><Icon /></Button>)}</div>
            <Slider className="min-w-0 flex-1" label={`插画 ${number} 的宽度`} min={minIllustrationWidth} max={100} value={picture.sizePercent} onValueChange={sizePercent => edit({ sizePercent })} />
            <span className="text-xs tabular-nums">{picture.sizePercent}%</span>
          </div>
          <Input placeholder="图注（选填）" aria-label={`插画 ${number} 的图注`} maxLength={maxCaption} value={picture.caption} onChange={event => edit({ caption: event.target.value })} />
        </div>
      </div>
    })}
  </fieldset>
}
