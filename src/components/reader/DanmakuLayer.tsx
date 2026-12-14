import { useEffect, useMemo, useState } from 'react'

import { publicRequest } from '@/lib/api'
import type { Danmaku } from '@/types'
import { useReaderService } from '@/services/reader.service'
import type { Chapter } from '@/types'

interface Flying {
  key: string
  text: string
  lane: number
  duration: number
}

const LANES = 5

/** 飞行中的弹幕序号：保证 key 唯一（不能用时间戳，同一毫秒内会撞） */
let flySeq = 0

/** 弹幕层：固定在视口上方，pointer-events-none，不影响阅读与点击 */
export function DanmakuLayer({ chapter, enabled, opacity, page }: { chapter: Chapter; enabled: boolean; opacity: number; page?: number }) {
  const userDanmaku = useReaderService((s) => s.danmaku)
  const list = useMemo(() => userDanmaku.filter(item => item.chapterId === chapter.id && (page === undefined || item.paraIndex === page)), [chapter.id, page, userDanmaku])
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    publicRequest<Danmaku[]>(`chapters/${encodeURIComponent(chapter.id)}/danmaku`, 'GET', controller.signal)
      .then((danmaku) => { if (!controller.signal.aborted) useReaderService.setState({ danmaku }) }).catch(() => {})
    return () => controller.abort()
  }, [chapter.id, enabled])

  return enabled && list.length > 0 ? <FlyingDanmaku key={`${chapter.id}:${page}`} list={list} opacity={opacity} /> : null
}

function FlyingDanmaku({ list, opacity }: { list: Danmaku[]; opacity: number }) {
  const [items, setItems] = useState<Flying[]>([])
  useEffect(() => {
    let i = 0
    const push = () => {
      const d = list[i]
      if (!d) return
      i += 1
      setItems((prev) => [
        ...prev.slice(-22),
        { key: `${d.id}-${++flySeq}`, text: d.text, lane: Math.floor(Math.random() * LANES), duration: 9 + Math.random() * 5 },
      ])
    }
    const first = window.setTimeout(push, 0)
    const timer = window.setInterval(push, 1700)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [list])

  if (items.length === 0) return null

  return (
    <div className="danmaku-layer fixed inset-x-0 top-12 bottom-0 z-20" style={{ opacity }} aria-hidden="true">
      {items.map((d) => (
        <div
          key={d.key}
          onAnimationEnd={() => setItems(previous => previous.filter(item => item.key !== d.key))}
          className="danmaku-item rounded-full px-2 text-sm font-medium"
          style={
            {
              top: `${d.lane * 46 + 12}px`,
              '--duration': `${d.duration}s`,
              color: 'var(--reader-fg)',
              textShadow: '0 0 2px var(--reader-bg), 0 0 3px var(--reader-bg), 0 0 6px var(--reader-bg)',
            } as React.CSSProperties
          }
        >
          {d.text}
        </div>
      ))}
    </div>
  )
}
