import { Copy, Share2 } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import QRCode from 'qrcode'
import { toast } from 'sonner'

import { BookCover } from '@/components/common/BookCover'
import { Logo } from '@/components/common/Logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { copyText } from '@/lib/utils'
import { rewardDaily } from '@/services/level.service'
import { useSocialService } from '@/services/social.service'
import type { Book } from '@/types'

interface ShareDialogProps {
  book: Book
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** 站内推广：生成带二维码的分享卡片 + 复制链接 + 分享到社区 */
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
    QRCode.toDataURL(link, { width: 168, margin: 1, color: { dark: '#18181b', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''))
  }, [open, link, origin])

  const copy = async () => {
    await copyText(link)
    const got = rewardDaily('share', '分享作品')
    toast.success(`链接已复制${got ? `，经验 +${got}` : ''}`)
  }

  const shareToCommunity = () => {
    const post = useSocialService.getState().createPost({
      content: `推荐《${book.title}》：${book.tagline ?? book.synopsis.slice(0, 40)}`,
      topics: ['新书推荐'],
      bookId: book.id,
    })
    if (post) {
      rewardDaily('share', '分享作品')
      onOpenChange(false)
    }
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
          <div
            style={{ '--cover-h': book.hue } as React.CSSProperties}
            className="flex gap-3 bg-[hsl(var(--cover-h)_58%_93%)] p-4 dark:bg-[hsl(var(--cover-h)_30%_21%)]"
          >
            <BookCover book={book} size="sm" showAuthor={false} />
            <div className="min-w-0">
              <p className="truncate text-base font-semibold">{book.title}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {book.author} · {book.category}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {book.tags.slice(0, 3).map((t) => (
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
        <Button onClick={shareToCommunity}>
          <Share2 className="size-4" />
          分享到社区
        </Button>
      </DialogContent>
    </Dialog>
  )
}
