import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { copyText } from '@/lib/utils'

interface QuoteShareDialogProps {
  quote: { paraIndex: number; text: string } | null
  bookTitle: string
  chapterTitle: string
  author: string
  onClose: () => void
}

function wrapText(context: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const character of paragraph) {
      if (line && context.measureText(line + character).width > width) { lines.push(line); line = '' }
      line += character
    }
    lines.push(line)
  }
  return lines
}

function quoteLink(paraIndex: number) {
  const url = new URL(window.location.pathname, window.location.origin)
  url.searchParams.set('p', String(paraIndex))
  return url.href
}

export function QuoteShareDialog({ quote, bookTitle, chapterTitle, author, onClose }: QuoteShareDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [readyFor, setReadyFor] = useState<QuoteShareDialogProps['quote']>(null)
  const [failedFor, setFailedFor] = useState<QuoteShareDialogProps['quote']>(null)
  const ready = !!quote && readyFor === quote
  const failed = !!quote && failedFor === quote

  useEffect(() => {
    if (!quote) return
    let cancelled = false
    const draw = async () => {
      const { default: QRCode } = await import('qrcode')
      const qr = await QRCode.toDataURL(quoteLink(quote.paraIndex), { width: 160, margin: 1, errorCorrectionLevel: 'M' })
      const image = new Image()
      image.src = qr
      await image.decode()
      if (cancelled) return
      const canvas = canvasRef.current
      const context = canvas?.getContext('2d')
      if (!canvas || !context) throw new Error('canvas')
      context.font = '28px serif'
      const excerpt = quote.text.length > 1200 ? quote.text.slice(0, 1200) + '…' : quote.text
      const lines = wrapText(context, excerpt, 624)
      const titleLines = wrapText(context, `《${bookTitle}》`, 440)
      const chapterLines = wrapText(context, chapterTitle, 440)
      const footerHeight = Math.max(180, 100 + (titleLines.length + chapterLines.length) * 32)
      canvas.width = 768
      canvas.height = 228 + lines.length * 48 + footerHeight
      context.fillStyle = '#faf6ef'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = '#8b6545'
      context.font = '18px sans-serif'
      context.fillText(quote.text.length > 1200 ? '字里行间 · 原文节选' : '字里行间 · 值得珍藏', 72, 72)
      context.fillStyle = '#3b332b'
      context.font = '28px serif'
      lines.forEach((line, index) => context.fillText(line, 72, 148 + index * 48))
      const footer = 188 + lines.length * 48
      context.strokeStyle = '#ded3c5'
      context.beginPath()
      context.moveTo(72, footer)
      context.lineTo(696, footer)
      context.stroke()
      context.font = '24px serif'
      titleLines.forEach((line, index) => context.fillText(line, 72, footer + 52 + index * 32))
      context.fillStyle = '#756958'
      context.font = '18px sans-serif'
      chapterLines.forEach((line, index) => context.fillText(line, 72, footer + 84 + titleLines.length * 32 + index * 28))
      context.fillText(`${author.slice(0, 22)} · 第 ${quote.paraIndex + 1} 段`, 72, canvas.height - 28)
      context.drawImage(image, 560, footer + 24, 136, 136)
      context.font = '14px sans-serif'
      context.fillText('扫码阅读原文', 582, footer + 182)
      setReadyFor(quote)
    }
    void draw().catch(() => { if (!cancelled) setFailedFor(quote) })
    return () => { cancelled = true }
  }, [quote, bookTitle, chapterTitle, author])

  const download = () => {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) { toast.error('图片生成失败，请复制原文链接'); return }
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${bookTitle}-金句.png`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  return (
    <Dialog open={!!quote} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>金句分享卡</DialogTitle>
          <DialogDescription>《{bookTitle}》 · {chapterTitle} · 含原文段落二维码</DialogDescription>
        </DialogHeader>
        <div className="max-h-[55svh] overflow-y-auto rounded-xl bg-[#faf6ef]">
          <canvas ref={canvasRef} className="h-auto w-full" aria-label={quote?.text} role="img" hidden={!ready} />
          {!ready && <p className="p-5 text-sm text-stone-600">{failed ? '暂时无法生成图片，可复制原文和链接。' : '正在排版分享卡…'}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!ready} onClick={download}>保存图片</Button>
          <Button variant="outline" onClick={async () => {
            const ok = await copyText(`${quote?.text}\n《${bookTitle}》 · ${chapterTitle}\n${quoteLink(quote?.paraIndex ?? 0)}`)
            toast[ok ? 'success' : 'error'](ok ? '已复制原文和段落链接' : '复制失败，请稍后重试')
          }}>复制原文和链接</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
