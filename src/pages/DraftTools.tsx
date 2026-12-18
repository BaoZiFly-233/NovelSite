import { useEffect, useState } from 'react'
import { Eye, History, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiRequest } from '@/lib/api'
import { findFont, loadReaderFont } from '@/lib/fonts'
import { useReaderService } from '@/services/reader.service'
import { IllustratedText } from '@/components/book/IllustratedText'
import type { Illustration } from '../../shared/contracts/reader'

type Manuscript = { title: string; content: string; illustrations?: Illustration[] }
type Revision = { id: string; title: string; updatedAt: string; size: number }

export function DraftTools({ path, title, content, illustrations, disabled, onRestore }: Manuscript & {
  path: string; disabled: boolean; onRestore: (title: string, content: string, illustrations: Illustration[]) => void
}) {
  const { ask, confirmation } = useConfirmation()
  const [mode, setMode] = useState<'preview' | 'versions' | null>(null)
  const [versions, setVersions] = useState<Revision[]>()
  const [selected, setSelected] = useState('')
  const [snapshot, setSnapshot] = useState<Manuscript>()
  const [error, setError] = useState(false)
  const settings = useReaderService(state => state.settings)
  const manuscript = mode === 'preview' ? { title, content, illustrations } : snapshot
  useEffect(() => {
    if (!mode) return
    void loadReaderFont(settings.fontId).catch(() => {})
  }, [mode, settings.fontId])
  useEffect(() => {
    if (mode !== 'versions') return
    const controller = new AbortController()
    const request = selected
      ? apiRequest<Manuscript>(`${path}/versions/${encodeURIComponent(selected)}`, 'GET', undefined, controller.signal).then(value => { if (!controller.signal.aborted) setSnapshot(value) })
      : apiRequest<Revision[]>(`${path}/versions`, 'GET', undefined, controller.signal).then(value => { if (!controller.signal.aborted) setVersions(value) })
    void request.catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [mode, selected, path])
  return <div className="flex gap-1">
    <Button variant="ghost" size="sm" onClick={() => setMode('preview')}><Eye />阅读预览</Button>
    <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setMode('versions')}><History />历史版本</Button>
    <Dialog open={!!mode} onOpenChange={open => {
      if (!open) { setMode(null); setSelected(''); setVersions(undefined); setSnapshot(undefined); setError(false) }
    }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl">
        {confirmation}
        <DialogHeader><DialogTitle>{mode === 'versions' ? '历史版本' : '阅读预览'}</DialogTitle></DialogHeader>
        {error ? <p role="alert">读取失败，请关闭后重试。</p> : manuscript ? <>
          <article className="reader-root mx-auto w-full rounded-lg px-5 py-8 [overflow-wrap:anywhere]" data-quiet="true"
            style={{ maxWidth: settings.pageWidth, fontFamily: findFont(settings.fontId).family, fontSize: settings.fontSize, lineHeight: settings.lineHeight }}>
            <h2 className="mb-8 text-center text-2xl font-bold">{manuscript.title || '未命名章节'}</h2>
            <IllustratedText {...manuscript} style={{ textIndent: settings.firstLineIndent ? '2em' : 0, marginBottom: `${settings.paraSpacing}em` }} />
          </article>
          {mode === 'versions' && <Button disabled={disabled} onClick={() => ask({ title: '恢复历史草稿？', description: '此版本将替换编辑区的内容，未同步的修改将丢失。', action: '恢复草稿', destructive: true }, () => {
            onRestore(manuscript.title, manuscript.content, manuscript.illustrations ?? [])
            setMode(null); setSelected(''); setVersions(undefined); setSnapshot(undefined)
          })}><RotateCcw />恢复到编辑区</Button>}
        </> : selected || !versions ? <p>加载中…</p> : !versions.length ? <p>暂无历史版本</p> : versions.map(version =>
          <button key={version.id} className="flex flex-wrap justify-between gap-2 border-b py-3 text-left hover:text-primary" onClick={() => setSelected(version.id)}>
            <span>{version.title || '未命名章节'} · {version.size} 字符</span><time>{new Date(version.updatedAt).toLocaleString()}</time>
          </button>)}
      </DialogContent>
    </Dialog>
  </div>
}
