import { Settings2 } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useBookService } from '@/services/book.service'
import { groupNameLimit, readingStates, type ReadingState, type ShelfItem, type ShelfPreferences } from '../../../shared/contracts/library'

export function ShelfPreferencesDialog({ item, title, groups }: { item: ShelfItem; title: string; groups: string[] }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const busy = useBookService(state => state.busy[item.bookId])
  const [draft, setDraft] = useState<Partial<ShelfPreferences>>({})
  const notify = draft.notify ?? (item.notify !== false)
  const state = draft.readingState ?? item.readingState ?? 'planned'
  const group = draft.groupName ?? item.groupName ?? ''
  const changeOpen = (value: boolean) => {
    if (busy) return
    if (value) setDraft({})
    setOpen(value)
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button size="icon-sm" variant="ghost" disabled={busy} className="rounded-full text-muted-foreground" aria-label={`管理《${title}》`} title="分组、阅读状态与新章提醒"><Settings2 /></Button></DialogTrigger>
    <DialogContent className="breeze-m3 max-h-[88dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>书架设置</DialogTitle><DialogDescription className="break-words">《{title}》</DialogDescription></DialogHeader>
      <form className="space-y-5" onSubmit={async event => {
        event.preventDefault()
        const changes = {
          ...(group.trim() !== (item.groupName ?? '') && { groupName: group.trim() }),
          ...(state !== (item.readingState ?? 'planned') && { readingState: state }),
          ...(notify !== (item.notify !== false) && { notify }),
        }
        if (!Object.keys(changes).length || await useBookService.getState().updateShelf(item.bookId, changes)) setOpen(false)
      }}>
        <div className="space-y-2">
          <label htmlFor={listId + '-group'} className="text-sm font-semibold">收藏分组</label>
          <Input id={listId + '-group'} list={listId} placeholder="选择或输入分组名，留空即取消分组" autoComplete="off" maxLength={groupNameLimit} value={group} onChange={event => setDraft({ ...draft, groupName: event.target.value })} />
          <datalist id={listId}>{groups.map(name => <option key={name} value={name} />)}</datalist>
        </div>
        <fieldset className="space-y-2"><legend className="text-sm font-semibold">阅读状态</legend>
          <div className="flex flex-wrap gap-1 rounded-3xl bg-muted p-1">{(Object.keys(readingStates) as ReadingState[]).map(key => <Button className="flex-1 rounded-full" key={key} size="sm" type="button" variant={state === key ? 'default' : 'ghost'} aria-pressed={state === key} onClick={() => setDraft({ ...draft, readingState: key })}>{readingStates[key]}</Button>)}</div>
        </fieldset>
        <label className="flex items-center justify-between gap-3 text-sm"><span><strong>新章提醒</strong><span className="mt-1 block text-xs text-muted-foreground">关闭后，关注作者也不会收到本书的新章通知。</span></span><Switch aria-label="新章提醒" checked={notify} onCheckedChange={value => setDraft({ ...draft, notify: value })} /></label>
        <div className="flex justify-end gap-2"><Button type="button" disabled={busy} variant="ghost" onClick={() => changeOpen(false)}>取消</Button><Button type="submit" disabled={busy}>{busy ? '保存中…' : '保存'}</Button></div>
      </form>
    </DialogContent>
  </Dialog>
}
