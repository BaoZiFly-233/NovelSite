import { Fragment, type CSSProperties } from 'react'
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

export function IllustrationChanges({ previous = [], next = [] }: { previous?: Illustration[]; next?: Illustration[] }) {
  if (equalArt(previous, next)) return null
  return <section className="my-3 grid gap-3 rounded-2xl bg-muted/60 p-4 sm:grid-cols-2">
    {[previous, next].map((pictures, side) => <div key={side} className="min-w-0 space-y-2 text-sm">
      <h4 className="font-semibold">{side ? '新版' : '原版'}插画 · {pictures.length} 张</h4>
      {pictures.map((picture, index) => <figure key={index} className="flex gap-3">
        <img loading="lazy" className="size-16 shrink-0 rounded-lg object-contain" alt={picture.caption || '插画'} src={assetUrl(picture.url)} />
        <figcaption className="min-w-0 break-words">第 {picture.anchor + 1} 段{picture.position === 'before' ? '前' : '后'} · {picture.sizePercent}% · {{ left: '靠左', center: '居中', right: '靠右' }[picture.align]}<br />{picture.caption}</figcaption>
      </figure>)}
    </div>)}
  </section>
}
