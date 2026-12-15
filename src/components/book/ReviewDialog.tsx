import { Star } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useSocialService } from '@/services/social.service'
import type { Book } from '@/types'
import { Stars } from './ReviewCard'

export function ReviewDialog({ book, open, onOpenChange, onDone }: {
  book: Book
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}) {
  const [rating, setRating] = useState(5)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')

  const submit = async () => {
    if (!content.trim()) {
      toast.error('写点内容吧')
      return
    }
    const ok = await useSocialService.getState().addReview({ bookId: book.id, title, content, rating })
    if (ok) {
      onOpenChange(false)
      setTitle('')
      setContent('')
      onDone()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="">写书评 · 《{book.title}》</DialogTitle>
          <DialogDescription>书评会显示在作品页</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">评分</span>
            <div className="flex gap-0.5">
              {[1, 2, 3, 4, 5].map((i) => (
                <button key={i} onClick={() => setRating(i)} className="p-0.5" aria-label={`${i} 星`}>
                  <Star className={cn('size-5 transition-colors', i <= rating ? 'fill-primary text-primary' : 'text-muted-foreground/30')} />
                </button>
              ))}
            </div>
            <Stars value={rating} className="ml-auto" />
          </div>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题（选填）" maxLength={40} />
          <Textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="聊聊这本书打动你的地方…" rows={6} maxLength={2000} />
          <Button className="w-full" onClick={submit}>
            发布书评
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
