import { Copy, Highlighter, MessageSquarePlus, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { copyText } from '@/lib/utils'
import { noteThoughtLimit } from '../../../shared/contracts/library'

interface Selection {
  text: string
  x: number
  y: number
  below: boolean
  paraIndex: number
  startOffset: number
  endOffset: number
}

interface SelectionToolbarProps {
  containerRef: React.RefObject<HTMLElement | null>
  onLogin?: () => void
  onHighlight: (paraIndex: number, text: string, thought: string, startOffset: number, endOffset: number) => Promise<boolean>
  onShare: (paraIndex: number, text: string) => void
}

/** 选中文字后的浮动工具条：划线 / 写想法 / 复制 / 分享 */
export function SelectionToolbar({ containerRef, onLogin, onHighlight, onShare }: SelectionToolbarProps) {
  const [sel, setSel] = useState<Selection | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [thought, setThought] = useState('')
  const [pending, setPending] = useState<Selection | null>(null)

  useEffect(() => {
    if (noteOpen) return
    let raf = 0
    const handler = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const s = window.getSelection()
        if (!s || s.isCollapsed || s.rangeCount === 0) {
          setSel(null)
          return
        }
        const raw = s.toString()
        const text = raw.trim()
        if (text.length < 2 || text.length > 200) {
          setSel(null)
          return
        }
        const range = s.getRangeAt(0)
        const node = range.commonAncestorContainer
        const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement | null
        const para = el?.closest('[data-para]') as HTMLElement | null
        if (!para || !containerRef.current?.contains(para)) {
          setSel(null)
          return
        }
        const count = para.querySelector('.reader-para-count')
        if (count && range.intersectsNode(count)) {
          setSel(null)
          return
        }
        const prefix = document.createRange()
        prefix.selectNodeContents(para)
        prefix.setEnd(range.startContainer, range.startOffset)
        const startOffset = prefix.toString().length + raw.length - raw.trimStart().length
        const rect = range.getBoundingClientRect()
        const viewport = window.visualViewport
        const top = (viewport?.offsetTop ?? 0) + 74
        const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 20
        const below = rect.top < top + 70
        if (rect.bottom < top || rect.top > bottom || (below && rect.bottom + 70 > bottom)) {
          setSel(null)
          return
        }
        setSel({
          text,
          x: rect.left + rect.width / 2,
          y: below ? rect.bottom + 18 : rect.top - 14,
          below,
          paraIndex: Number(para.dataset.para),
          startOffset,
          endOffset: startOffset + text.length,
        })
      })
    }
    document.addEventListener('selectionchange', handler)
    window.addEventListener('scroll', handler, { passive: true })
    window.addEventListener('resize', handler)
    window.visualViewport?.addEventListener('resize', handler)
    return () => {
      document.removeEventListener('selectionchange', handler)
      window.removeEventListener('scroll', handler)
      window.removeEventListener('resize', handler)
      window.visualViewport?.removeEventListener('resize', handler)
      cancelAnimationFrame(raf)
    }
  }, [containerRef, noteOpen])

  const clear = () => {
    window.getSelection()?.removeAllRanges()
    setSel(null)
  }

  const saveNote = async () => {
    if (!pending) return
    if (!await onHighlight(pending.paraIndex, pending.text, thought.trim(), pending.startOffset, pending.endOffset)) return
    setThought('')
    setNoteOpen(false)
    setPending(null)
  }

  return (
    <>
      {sel &&
        createPortal(
          <div
            role="group" aria-label="选中文本操作" data-below={sel.below || undefined}
            style={{ left: `clamp(var(--edge), ${sel.x}px, 100% - var(--edge))`, top: sel.y }}
            onMouseDown={(e) => e.preventDefault()}
            className="reader-selection fixed z-50 flex items-center justify-evenly rounded-3xl border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            <Button
              variant="ghost"
              size="xs"
              onClick={async () => {
                if (await onHighlight(sel.paraIndex, sel.text, '', sel.startOffset, sel.endOffset)) clear()
              }}
            >
              <Highlighter className="size-3.5" />
              划线
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                if (onLogin) {
                  clear()
                  onLogin()
                  return
                }
                setPending(sel)
                clear()
                setThought('')
                setNoteOpen(true)
              }}
            >
              <MessageSquarePlus className="size-3.5" />
              写想法
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                void copyText(sel.text).then((ok) => ok ? toast.success('已复制') : toast.error('复制失败'))
                clear()
              }}
            >
              <Copy className="size-3.5" />
              复制
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                onShare(sel.paraIndex, sel.text)
                clear()
              }}
            >
              <Share2 className="size-3.5" />
              分享
            </Button>
          </div>,
          document.body,
        )}

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto [overflow-wrap:anywhere] sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="">写一条划线笔记</DialogTitle>
            <DialogDescription>笔记会保存到「我的书架 · 笔记」</DialogDescription>
          </DialogHeader>
          {pending && (
            <blockquote className="max-h-[20dvh] overflow-y-auto border-l-2 border-primary/60 pl-3 text-sm leading-relaxed text-muted-foreground italic">
              {pending.text}
            </blockquote>
          )}
          <Textarea
            value={thought}
            onChange={(e) => setThought(e.target.value)}
            placeholder="写下此刻的想法…"
            rows={4}
            autoFocus
            maxLength={noteThoughtLimit}
            aria-label="我的想法"
            autoComplete="off"
            className="[&>textarea]:max-h-[40dvh]"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNoteOpen(false)}>
              取消
            </Button>
            <Button onClick={saveNote}>保存笔记</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
