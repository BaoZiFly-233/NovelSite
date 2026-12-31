import { useEffect, useState } from 'react'
import { Eye, GitCompare, History, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { apiRequest } from '@/lib/api'
import { findFont, loadReaderFont } from '@/lib/fonts'
import { useReaderService } from '@/services/reader.service'
import { IllustratedText } from '@/components/book/IllustratedText'
import { ManuscriptComparison, type Manuscript } from '@/components/book/ManuscriptComparison'
import type { Illustration } from '../../shared/contracts/reader'

type Revision = { id: string; title: string; updatedAt: string; size: number }

export function DraftConflictComparison({ remote, local }: { remote: Manuscript; local: Manuscript }) {
  return <Dialog>
    <DialogTrigger asChild><Button size="sm" variant="secondary"><GitCompare />对照草稿</Button></DialogTrigger>
    <DialogContent className="max-h-[90svh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>草稿冲突对照</DialogTitle>
        <DialogDescription>以云端为基准，查看本机的改动。关闭后可继续编辑或选择要保留的版本。</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 overflow-auto" tabIndex={0} role="region" aria-label="两份草稿">
        <ManuscriptComparison before={remote} after={local} labels={['云端', '本机']} fullText="before" />
      </div>
      <DialogFooter>
        <DialogClose asChild><Button variant="outline">取消对照</Button></DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export function DraftTools({ path, title, content, illustrations, disabled, onRestore }: Manuscript & {
  path: string; disabled: boolean; onRestore: (title: string, content: string, illustrations: Illustration[]) => void
}) {
  const { ask, confirmation } = useConfirmation()
  const [mode, setMode] = useState<'preview' | 'versions' | null>(null)
  const [versions, setVersions] = useState<Revision[]>()
  const [selected, setSelected] = useState('')
  const [snapshot, setSnapshot] = useState<Manuscript>()
  const [readVersion, setReadVersion] = useState(false)
  const [error, setError] = useState(false)
  const settings = useReaderService(state => state.settings)
  const local = { title, content, illustrations }
  const manuscript = mode === 'preview' ? local : snapshot
  function close() {
    setMode(null)
    setSelected('')
    setVersions(undefined)
    setSnapshot(undefined)
    setReadVersion(false)
    setError(false)
  }
  useEffect(() => {
    if (mode !== 'preview' && !readVersion) return
    void loadReaderFont(settings.fontId).catch(() => {})
  }, [mode, readVersion, settings.fontId])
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
    <Dialog open={!!mode} onOpenChange={open => { if (!open) close() }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl">
        {confirmation}
        <DialogHeader><DialogTitle>{mode === 'versions' ? '历史版本' : '阅读预览'}</DialogTitle></DialogHeader>
        {error ? <p role="alert">读取失败，请关闭后重试。</p> : manuscript ? <>
          {mode === 'versions' && !readVersion
            ? <ManuscriptComparison before={local} after={manuscript} labels={['编辑区', '历史草稿']} />
            : <article className="reader-root mx-auto w-full rounded-lg px-5 py-8 [overflow-wrap:anywhere]" data-quiet="true"
            style={{ maxWidth: settings.pageWidth, fontFamily: findFont(settings.fontId).family, fontSize: settings.fontSize, lineHeight: settings.lineHeight }}>
            <h2 className="mb-8 text-center text-2xl font-bold">{manuscript.title || '未命名章节'}</h2>
            <IllustratedText {...manuscript} style={{ textIndent: settings.firstLineIndent ? '2em' : 0, marginBottom: `${settings.paraSpacing}em` }} />
          </article>}
          {mode === 'versions' && <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild><Button variant="ghost">取消</Button></DialogClose>
            <Button variant="outline" onClick={() => setReadVersion(!readVersion)}>{readVersion ? '对照编辑区' : '阅读历史稿'}</Button>
            <Button disabled={disabled} onClick={() => ask({ title: '恢复历史草稿？', description: '此版本将替换编辑区的内容，未同步的修改将丢失。', action: '恢复草稿', destructive: true }, () => {
              onRestore(manuscript.title, manuscript.content, manuscript.illustrations ?? [])
              close()
            })}><RotateCcw />恢复到编辑区</Button>
          </div>}
        </> : selected || !versions ? <p>加载中…</p> : !versions.length ? <p>暂无历史版本</p> : versions.map(version =>
          <button key={version.id} className="flex flex-wrap justify-between gap-2 border-b py-3 text-left hover:text-primary" onClick={() => setSelected(version.id)}>
            <span>{version.title || '未命名章节'} · {version.size} 字符</span><time>{new Date(version.updatedAt).toLocaleString()}</time>
          </button>)}
      </DialogContent>
    </Dialog>
  </div>
}
