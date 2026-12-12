import { Copy, Highlighter, MessageSquarePlus, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { copyText } from '@/lib/utils'

interface Selection {
  text: string
  x: number
  y: number
  paraIndex: number
}

interface SelectionToolbarProps {
  containerRef: React.RefObject<HTMLElement | null>
  onHighlight: (paraIndex: number, text: string, thought: string) => Promise<boolean>
  onShare: (paraIndex: number, text: string) => void
}

/** 选中文字后的浮动工具条：划线 / 写想法 / 复制 / 分享 */
export function SelectionToolbar({ containerRef, onHighlight, onShare }: SelectionToolbarProps) {
  const [sel, setSel] = useState<Selection | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [thought, setThought] = useState('')
  const [pending, setPending] = useState<Selection | null>(null)

  useEffect(() => {
    let raf = 0
    const handler = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const s = window.getSelection()
        if (!s || s.isCollapsed || s.rangeCount === 0) {
          setSel(null)
          return
        }
        const text = s.toString().trim()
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
        const rect = range.getBoundingClientRect()
        setSel({
          text,
          x: Math.min(window.innerWidth - 150, Math.max(150, rect.left + rect.width / 2)),
          y: Math.max(60, rect.top - 8),
          paraIndex: Number(para.dataset.para),
        })
      })
    }
    document.addEventListener('selectionchange', handler)
    return () => {
      document.removeEventListener('selectionchange', handler)
      cancelAnimationFrame(raf)
    }
  }, [containerRef])

  const clear = () => {
    window.getSelection()?.removeAllRanges()
    setSel(null)
  }

  const saveNote = async () => {
    if (!pending) return
    if (!await onHighlight(pending.paraIndex, pending.text, thought.trim())) return
    setThought('')
    setNoteOpen(false)
    setPending(null)
  }

  return (
    <>
      {sel &&
        createPortal(
          <div
            style={{ left: sel.x, top: sel.y }}
            onMouseDown={(e) => e.preventDefault()}
            className="fixed z-50 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg animate-in fade-in zoom-in-95 motion-reduce:animate-none"
          >
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                onHighlight(sel.paraIndex, sel.text, '')
                clear()
              }}
            >
              <Highlighter className="size-3.5" />
              划线
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                setPending(sel)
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
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="">写一条划线笔记</DialogTitle>
            <DialogDescription>笔记会保存到「我的书架 · 笔记」</DialogDescription>
          </DialogHeader>
          {pending && (
            <blockquote className="border-l-2 border-primary/60 pl-3 text-sm leading-relaxed text-muted-foreground italic">
              {pending.text}
            </blockquote>
          )}
          <Textarea
            value={thought}
            onChange={(e) => setThought(e.target.value)}
            placeholder="写下此刻的想法…"
            rows={4}
            autoFocus
            maxLength={500}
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
