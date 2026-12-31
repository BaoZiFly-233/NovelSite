import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { compareParagraphs } from '@/lib/paragraph-diff'
import type { Illustration } from '../../../shared/contracts/reader'
import { IllustrationChanges } from './IllustratedText'

export interface Manuscript {
  title: string
  content: string
  illustrations?: Illustration[]
}

function FullText({ label, content }: { label: string; content: string }) {
  const [open, setOpen] = useState(false)
  return <details className="min-w-0" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-primary">查看完整{label}正文</summary>
    {open && <pre role="region" aria-label={`${label}完整正文`} tabIndex={0}
      className="mt-2 max-h-80 overflow-auto rounded-lg border p-3 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]">{content || '暂无正文'}</pre>}
  </details>
}

export function ManuscriptComparison({ before, after, labels, fullText }: {
  before: Manuscript
  after: Manuscript
  labels: [string, string]
  fullText?: 'before' | 'both'
}) {
  const diff = useMemo(() => compareParagraphs(before.content, after.content), [before.content, after.content])
  const [showAll, setShowAll] = useState(false)
  const hasContext = diff.kind === 'detailed' && diff.lines.length > diff.added + diff.removed
  return <section aria-label="稿件对照" className="min-w-0 space-y-3 text-sm [overflow-wrap:anywhere]">
    <h3 className="font-semibold">{labels[0]} → {labels[1]}</h3>
    <dl className="grid gap-2 sm:grid-cols-2">
      {[before, after].map((draft, index) => <div className="min-w-0 rounded-lg bg-muted/60 p-3" key={index}>
        <dt className="text-xs text-muted-foreground">{labels[index]}标题</dt>
        <dd className="mt-1 font-medium whitespace-pre-wrap">{draft.title.trim() ? draft.title : '未命名章节'}</dd>
      </div>)}
    </dl>
    {diff.kind === 'identical' && <p className="text-muted-foreground">正文相同</p>}
    {diff.kind === 'spacing' && <p className="text-muted-foreground">段落文字相同，仅空行或段落首尾的空白不同。</p>}
    {diff.kind === 'summary' && <>
      <p role="status" className="rounded-lg border p-3">正文较长，已简化比较。仅显示两份原稿首处差异附近的内容，未逐段标注。</p>
      <dl className="grid gap-2 sm:grid-cols-2">
        {[diff.before, diff.after].map((excerpt, index) => <div key={index} className="min-w-0 rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{labels[index]}正文节选</dt>
          <dd className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap" tabIndex={0}>{excerpt || '暂无正文'}</dd>
        </div>)}
      </dl>
    </>}
    {diff.kind === 'detailed' && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">正文 · 删除 {diff.removed} 段，新增 {diff.added} 段</h4>
        {hasContext && <Button variant="outline" size="xs" onClick={() => setShowAll(!showAll)}>
          {showAll ? '只看改动' : '显示相同段落'}
        </Button>}
      </div>
      <div role="region" aria-label="正文差异" className="max-h-80 space-y-1 overflow-auto rounded-lg" tabIndex={0}>
        {diff.lines.map(({ kind, text, number }, index) => kind === 'same'
          ? showAll && <p key={index} className="px-3 py-2 whitespace-pre-wrap text-muted-foreground">{text}</p>
          : <p key={index} className={`rounded-lg border-s-2 px-3 py-2 whitespace-pre-wrap ${kind === 'added' ? 'border-success bg-success/10' : 'border-destructive bg-destructive/10'}`}>
            <span className="mb-1 block text-xs font-medium">
              <span aria-hidden="true">{kind === 'added' ? '＋' : '−'}</span>
              <span className="sr-only">{kind === 'added' ? '新增' : '删除'}</span>
              {kind === 'added' ? labels[1] : labels[0]} · 第 {number} 段
            </span>
            {text}
          </p>)}
      </div>
    </>}
    {fullText && <div className={fullText === 'both' ? 'grid gap-2 sm:grid-cols-2' : undefined}>
      <FullText label={labels[0]} content={before.content} />
      {fullText === 'both' && <FullText label={labels[1]} content={after.content} />}
    </div>}
    <IllustrationChanges previous={before.illustrations} next={after.illustrations} labels={labels} showUnchanged pageSize={4} />
  </section>
}
