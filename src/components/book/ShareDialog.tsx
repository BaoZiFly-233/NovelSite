import { Copy, Share2 } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'

import { BookCover } from '@/components/common/BookCover'
import { Logo } from '@/components/common/Logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { copyText } from '@/lib/utils'
import type { Book } from '@/types'

interface ShareDialogProps {
  book: Book
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ShareDialog({ book, open, onOpenChange }: ShareDialogProps) {
  const [qr, setQr] = useState('')
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  )
  const link = `${origin}/book/${book.id}`

  useEffect(() => {
    if (!open || !origin) return
    let cancelled = false
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(link, { width: 168, margin: 1, color: { dark: '#18181b', light: '#ffffff' } }))
      .then((value) => { if (!cancelled) setQr(value) })
      .catch(() => { if (!cancelled) setQr('') })
    return () => { cancelled = true }
  }, [open, link, origin])

  const copy = async (recommend = false) => {
    const text = recommend ? `推荐《${book.title}》 · ${book.author}\n${book.tagline || book.synopsis.slice(0, 80)}\n${link}` : link
    if (await copyText(text)) toast.success(recommend ? '推荐语和链接已复制，可粘贴到贴吧' : '链接已复制')
    else toast.error('复制失败，请手动复制链接')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>分享这部作品</DialogTitle>
          <DialogDescription>站内推广不收费，让好故事被更多人看见</DialogDescription>
        </DialogHeader>

        {/* 分享卡片 */}
        <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-lg border border-border">
          <div className="flex gap-3 bg-muted/50 p-4">
            <BookCover book={book} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-base font-semibold">{book.title}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {book.author} · {book.category}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {book.tags.filter(tag => !tag.startsWith('提示·')).slice(0, 3).map((t) => (
                  <Badge key={t} variant="secondary" className="h-4 px-1.5 text-[10px]">
                    {t}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <div className="bg-card p-4">
            <p className="text-xs leading-relaxed">「{book.tagline ?? book.synopsis.slice(0, 36)}」</p>
            <div className="mt-4 flex items-end justify-between border-t border-border pt-3">
              <div>
                <Logo tagline={false} />
                <p className="mt-1 text-[10px] text-muted-foreground">扫码阅读 · 用爱发电</p>
              </div>
              {qr && <img src={qr} alt="二维码" className="size-14 rounded border border-border" />}
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <Input readOnly value={link} className="text-xs" />
          <Button variant="outline" onClick={() => void copy()}>
            <Copy className="size-3.5" />
            复制
          </Button>
        </div>
        <Button onClick={() => void copy(true)}>
          <Share2 className="size-4" />
          复制贴吧推荐语
        </Button>
      </DialogContent>
    </Dialog>
  )
}
