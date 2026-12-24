import { useState } from 'react'
import { toast } from 'sonner'

import { ImageUpload } from '@/components/common/ImageUpload'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiPatchBook } from '@/lib/api'
import { useBookService } from '@/services/book.service'

export function CoverDialog({ bookId, coverUrl, open, onOpenChange }: {
  bookId: string
  coverUrl: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const save = async (url: string) => {
    if (busy) return
    setBusy(true)
    try {
      const updated = await apiPatchBook(bookId, { coverUrl: url || null })
      useBookService.getState().patchBook(bookId, {
        coverUrl: updated.coverUrl ?? (url || null),
        coverThumbUrl: updated.coverThumbUrl ?? null,
      })
      toast.success(url ? '封面已更新' : '封面已移除')
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader>
          <DialogTitle>更换封面</DialogTitle>
          <DialogDescription>所有封面统一为 2:3，建议 600×900，≤ 4MB</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center">
          <ImageUpload value={coverUrl ?? ''} onChange={(url) => void save(url)} label="" hint="PNG / JPEG / WebP，≤ 4MB" disabled={busy} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
