import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { downloadWork } from '@/lib/api'
import type { Book } from '@/types'
import { Button } from '@/components/ui/button'

const choices = [ ['epub', '图文 EPUB'], ['txt', '纯文字 TXT'], ['json', '章节数据 JSON'], ['zip', '完整备份 ZIP'] ]

export function WorkExport({ book }: { book: Book }) {
  const [format, setFormat] = useState('epub')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function download() {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setMessage('')
    try {
      const file = await downloadWork(book.id, format, controller.signal)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = book.title.replace(/[<>:"/\\|?*]/g, '_') + '.' + format
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
      setMessage('文件已生成，请查看浏览器的下载记录。')
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '导出失败，请稍后重试')
    } finally { pending.current = null; setBusy(false) }
  }

  return <section className="space-y-3 border-t pt-4">
    <label className="grid gap-2 text-sm font-medium">导出作品
      <select className="h-10 rounded-xl border bg-background px-3" value={format} disabled={busy} onChange={event => { setFormat(event.target.value); setMessage('') }}>
        {choices.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>
    <p className="text-xs leading-relaxed text-muted-foreground">{format === 'zip' ? '包含未公开稿、回收站和图片原文件，请妥善保管。' : '只导出已发布章节。EPUB 内含插画，可离线阅读。'}</p>
    <Button variant="outline" disabled={busy} onClick={() => void download()}><Download />{busy ? '正在生成…' : '下载作品'}</Button>
    {message && <p role="status" className="text-xs">{message}</p>}
  </section>
}
