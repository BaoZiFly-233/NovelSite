import { Fragment, useState, type CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { assetUrl } from '@/lib/api'
import { equalArt, splitParagraphs } from '../../../shared/contracts/illustrations'
import type { Illustration } from '../../../shared/contracts/reader'

export function IllustratedText({ content, illustrations, style }: { content: string; illustrations?: Illustration[]; style?: CSSProperties }) {
  const groups = new Map<string, React.ReactNode[]>()
  illustrations?.forEach((picture, index) => {
    const key = picture.anchor + picture.position
    const group = groups.get(key) ?? []
    group.push(<figure key={index} className="my-5 max-w-full" style={{ width: picture.sizePercent + '%', marginInline: picture.align === 'left' ? '0 auto' : picture.align === 'right' ? 'auto 0' : 'auto' }}>
      <img src={assetUrl(picture.url)} alt={picture.caption || '章节插画'} width={picture.width} height={picture.height} loading="lazy" className="h-auto w-full rounded-lg" />
      {picture.caption && <figcaption className="mt-2 text-center text-sm opacity-75">{picture.caption}</figcaption>}
    </figure>)
    groups.set(key, group)
  })
  return splitParagraphs(content).map((line, index) => <Fragment key={index}>
    {groups.get(index + 'before')}
    <p className={style ? 'reader-para text-justify' : undefined} style={style}>{line}</p>
    {groups.get(index + 'after')}
  </Fragment>)
}

export function IllustrationChanges({ previous = [], next = [], labels = ['原版', '新版'], showUnchanged, pageSize = Infinity }: {
  previous?: Illustration[]
  next?: Illustration[]
  labels?: [string, string]
  showUnchanged?: boolean
  pageSize?: number
}) {
  const [visible, setVisible] = useState(pageSize)
  if (equalArt(previous, next)) return showUnchanged && <p className="text-sm text-muted-foreground">
    {previous.length ? `插画未变 · ${previous.length} 张` : '两份稿件均无插画'}
  </p>
  return <section className="my-3 grid gap-3 rounded-2xl bg-muted/60 p-4 sm:grid-cols-2">
    {[previous, next].map((pictures, side) => <div key={side} className="min-w-0 space-y-2 text-sm">
      <h4 className="font-semibold">{labels[side]}插画 · {pictures.length} 张</h4>
      {pictures.slice(0, visible).map((picture, index) => <figure key={index} className="flex gap-3">
        <img loading="lazy" className="size-16 shrink-0 rounded-lg object-contain" alt={picture.caption || '插画'} src={assetUrl(picture.url)} />
        <figcaption className="min-w-0 [overflow-wrap:anywhere]">第 {picture.anchor + 1} 段{picture.position === 'before' ? '前' : '后'} · {picture.sizePercent}% · {{ left: '靠左', center: '居中', right: '靠右' }[picture.align]}<br />{picture.caption}</figcaption>
      </figure>)}
    </div>)}
    {Math.max(previous.length, next.length) > visible && <Button size="sm" variant="outline" className="sm:col-span-2"
      onClick={() => setVisible(visible + pageSize)}>显示更多插画</Button>}
  </section>
}
