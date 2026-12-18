import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { HistoryRow } from '@/pages/ShelfPage'
import { apiRequest } from '@/lib/api'
import { RouteLink } from '@/lib/RouteLink'
import type { LibraryBook } from '@/services/book.service'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import type { HistoryItem } from '../../shared/contracts/library'
import { seoMeta, SITE_NAME } from '../lib/seo'

export function meta() {
  return seoMeta({ title: `阅读历史 · ${SITE_NAME}`, description: '按时间查看个人阅读记录。', path: '/history', robots: 'noindex,nofollow' })
}

type Entry = Omit<HistoryItem, 'bookId'> & { book: LibraryBook }

function HistoryList() {
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<{ page: number; items?: Entry[] }>()
  const [version, reload] = useState(0)
  const items = result?.page === page ? result.items : undefined
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<Entry[]>(`me/history?page=${page}&pageSize=30`, 'GET', undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ page, items: data })
    }).catch(() => { if (!controller.signal.aborted) setResult({ page }) })
    return () => controller.abort()
  }, [page, version])
  return <>
    {items ? <div className="rounded-3xl bg-card">{items.length === 0 && <p className="p-8 text-center text-muted-foreground">{page > 1 ? '已经到底了' : '暂无阅读记录'}</p>}
      {items.map(({book, ...entry}) => <HistoryRow key={book.id} item={{...entry, bookId:book.id}} book={book} />)}
    </div> : result?.page === page ? <Button variant="outline" onClick={() => reload(value => value + 1)}>读取失败，重试</Button> : <p role="status">正在读取历史…</p>}
    <div className="flex items-center justify-center gap-4">
      {page > 1 && <Button variant="outline" onClick={() => setPage(page - 1)}>上一页</Button>}
      <span className="text-sm text-muted-foreground">第 {page} 页</span>
      {items?.length === 30 && <Button variant="outline" onClick={() => setPage(page + 1)}>下一页</Button>}
    </div>
  </>
}

export default function History() {
  const me = useCurrentUser()
  return <div className="breeze-m3 mx-auto max-w-3xl space-y-5 px-4 py-8">
    <header className="flex items-center justify-between"><h1 className="text-2xl font-bold">阅读历史</h1><Button asChild variant="outline"><RouteLink to="/shelf">我的书架</RouteLink></Button></header>
    {me ? <HistoryList key={me.id} /> : <Button onClick={() => useUIStore.getState().setAuthOpen(true)}>登录后查看</Button>}
  </div>
}
