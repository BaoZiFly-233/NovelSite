import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, apiRequest, getApiToken } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { RouteLink as Link } from '@/lib/RouteLink'
import type { Chapter } from '@/types'

interface ChapterOption extends Chapter { updatedAt: string }
interface Manuscript { id: string; title: string; content: string; updatedAt: string }
interface Revision { id: string; title: string; updatedAt: string; size: number }
type Change = { kind: 'same' | 'added' | 'removed'; text: string }

function paragraphDiff(beforeText: string, afterText: string): Change[] {
  const before = beforeText.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const after = afterText.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const rows = before.length + 1
  const cols = after.length + 1
  if (rows * cols > 1_000_000) return [...before.map(text => ({ kind: 'removed' as const, text })), ...after.map(text => ({ kind: 'added' as const, text }))]
  const table = Array.from({ length: rows }, () => new Uint16Array(cols))
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) {
    table[i]![j] = before[i] === after[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  }
  const changes: Change[] = []
  let i = 0
  let j = 0
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      changes.push({ kind: 'same', text: before[i]! })
      i++
      j++
    }
    else if (i < before.length && (j === after.length || table[i + 1]![j]! >= table[i]![j + 1]!)) changes.push({ kind: 'removed', text: before[i++]! })
    else changes.push({ kind: 'added', text: after[j++]! })
  }
  return changes
}

export function ChapterHistory({ bookId }: { bookId: string }) {
  const { ask, confirmation } = useConfirmation()
  const [chapters, setChapters] = useState<ChapterOption[]>([])
  const [chapterId, setChapterId] = useState('')
  const [current, setCurrent] = useState<Manuscript | null>(null)
  const [versions, setVersions] = useState<Revision[]>([])
  const [selected, setSelected] = useState<Manuscript | null>(null)
  const [edit, setEdit] = useState<{ title: string; content: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [session] = useState(getApiToken)
  const diff = useMemo(() => current && selected ? paragraphDiff(selected.content, current.content) : [], [current, selected])

  async function refresh(targetId: string) {
    if (!targetId || session !== getApiToken()) return
    setBusy(true)
    setError('')
    try {
      const [manuscript, history] = await Promise.all([
        apiRequest<Manuscript>(`creator/chapters/${targetId}`),
        apiRequest<Revision[]>(`creator/chapters/${targetId}/versions`),
      ])
      if (session === getApiToken()) { setCurrent(manuscript); setVersions(history); setSelected(null); setEdit(null) }
    } catch (err) { if (session === getApiToken()) setError(err instanceof Error ? err.message : '读取章节修订失败') }
    finally { setBusy(false) }
  }

  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<ChapterOption[]>(`books/${encodeURIComponent(bookId)}/chapters?order=desc&page=1&pageSize=100`, 'GET', undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted || session !== getApiToken()) return
        setChapters(result)
        setChapterId(result[0]?.id ?? '')
        if (result[0]) void refresh(result[0].id)
      })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '读取章节目录失败') })
    return () => controller.abort()
  }, [bookId, session])

  async function compare(version: Revision) {
    setBusy(true)
    setError('')
    try {
      const snapshot = await apiRequest<Manuscript>(`creator/chapters/${chapterId}/versions/${version.id}`)
      if (session === getApiToken()) setSelected({ ...snapshot, id: version.id })
    } catch (err) { setError(err instanceof Error ? err.message : '读取修订版本失败') }
    finally { setBusy(false) }
  }

  function restore() {
    if (!selected) return
    ask({ title: '恢复章节修订？', description: `将恢复「${selected.title}」，当前版本会先保存为一条新修订。`, action: '恢复修订' }, restoreSelected)
  }

  async function restoreSelected() {
    if (!current || !selected || busy || session !== getApiToken()) return
    setBusy(true)
    setError('')
    try {
      const restored = await apiRequest<Manuscript>(`creator/chapters/${chapterId}/versions/${selected.id}/restore`, 'POST', { baseVersion: current.updatedAt })
      if (session !== getApiToken()) return
      setCurrent(restored)
      setSelected(null)
      setVersions(await apiRequest<Revision[]>(`creator/chapters/${chapterId}/versions`))
      toast.success('已恢复修订；恢复前版本已保留')
    } catch (err) {
      if (session === getApiToken()) setError(err instanceof ApiError && err.code === 'CHAPTER_CONFLICT' ? '章节刚被其他操作修改，请刷新后重新对比。' : err instanceof Error ? err.message : '恢复失败')
    } finally { setBusy(false) }
  }

  async function saveEdit() {
    if (!edit || !current || busy || session !== getApiToken()) return
    setBusy(true)
    try {
      await apiRequest(`chapters/${chapterId}`, 'PATCH', { ...edit, baseVersion: current.updatedAt })
      await refresh(chapterId)
      toast.success('章节已修改，原版本已留档')
    } catch (err) { setError(err instanceof Error ? err.message : '保存失败，请核对当前版本') }
    finally { setBusy(false) }
  }

  function leaveEdit(action: string, proceed: () => void) {
    if (!edit) return proceed()
    ask({ title: '放弃未保存的修改？', description: `${action}后，当前编辑的内容将丢失。`, action, destructive: true }, proceed)
  }

  return <section className="rounded-lg border border-border/70 bg-card p-4">
    {confirmation}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">已发布章节修订</h3>
      {chapterId && <Link className="text-sm text-primary" to={`/read/${bookId}/${chapterId}`}>查看章节</Link>}
    </div>
    <p className="mt-1 text-xs text-muted-foreground">保留每章最近 20 次修订。恢复时检查当前版本，避免覆盖并发修改。</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <select disabled={busy} aria-label="选择已发布章节" className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" value={chapterId} onChange={event => {
        const nextId = event.target.value
        leaveEdit('切换章节', () => {
          setChapterId(nextId)
          void refresh(nextId)
        })
      }}>
        {!chapters.length && <option value="">暂无已发布章节</option>}
        {chapters.map(chapter => <option key={chapter.id} value={chapter.id}>第 {chapter.index + 1} 章 · {chapter.title}</option>)}
      </select>
      <Button size="sm" variant="outline" disabled={busy || !chapterId} onClick={() => leaveEdit('刷新章节', () => void refresh(chapterId))}>刷新</Button>
    </div>
    {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
    {busy && <p className="mt-2 text-sm text-muted-foreground" role="status">读取修订中…</p>}
    {!!current && <p className="mt-2 text-xs text-muted-foreground">当前：{current.title} · {new Date(current.updatedAt).toLocaleString()}</p>}
    {current && !edit && <Button size="sm" className="mt-2" variant="outline" disabled={busy} onClick={() => setEdit({ title: current.title, content: current.content })}>编辑已发布章节</Button>}
    {edit && <div className="mt-3 space-y-2">
      <Input aria-label="修改章节标题" value={edit.title} maxLength={80} disabled={busy} onChange={event => setEdit({ ...edit, title: event.target.value })} />
      <Textarea aria-label="修改章节正文" rows={12} value={edit.content} disabled={busy} onChange={event => setEdit({ ...edit, content: event.target.value })} />
      <Button size="sm" disabled={busy || !edit.title.trim() || !edit.content.trim()} onClick={() => void saveEdit()}>保存修订</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => leaveEdit('放弃修改', () => setEdit(null))}>取消编辑</Button>
    </div>}
    {versions.length ? <div className="mt-2 space-y-1">{versions.map(version => <div key={version.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm">
      <span className="min-w-0 truncate">{version.title} · {version.size} 字符 · {new Date(version.updatedAt).toLocaleString()}</span>
      <Button size="xs" variant={selected?.updatedAt === version.updatedAt ? 'secondary' : 'ghost'} disabled={busy} onClick={() => void compare(version)}>对比</Button>
    </div>)}</div> : current && <p className="mt-2 text-sm text-muted-foreground">暂无历史修订；后续编辑时会自动留档。</p>}
    {selected && current && <div className="mt-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">修订对比：{selected.title} → {current.title}</p>
        <Button size="xs" disabled={busy || !!edit} onClick={() => void restore()}>恢复此版本</Button></div>
      <div className="mt-2 max-h-80 space-y-1 overflow-auto">
        {diff.map((change, index) => <p key={`${index}-${change.kind}`} className={`rounded px-2 py-1 text-sm whitespace-pre-wrap ${change.kind === 'added' ? 'bg-green-500/10 text-green-800 dark:text-green-300' : change.kind === 'removed' ? 'bg-red-500/10 text-red-800 line-through dark:text-red-300' : 'text-muted-foreground'}`}>
          <span className="mr-2 font-mono">{change.kind === 'added' ? '+' : change.kind === 'removed' ? '−' : ' '}</span>{change.text}
        </p>)}
      </div>
    </div>}
  </section>
}
import { useConfirmation } from '@/components/ui/use-confirmation'
