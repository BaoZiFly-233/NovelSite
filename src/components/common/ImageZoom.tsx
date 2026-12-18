import { useEffect, useRef, type ReactNode } from 'react'
import { toast } from 'sonner'
import { preloadOnIntent } from '@/lib/preload'
import { cn } from '@/lib/utils'

const loadViewer = () => import('@/lib/photo-viewer')

export function ImageZoom({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const viewer = useRef<import('photoswipe').default | null>(null)
  useEffect(() => () => viewer.current?.destroy(), [])
  async function open(trigger: HTMLButtonElement) {
    const image = trigger.querySelector('img')
    if (!image || viewer.current || trigger.hasAttribute('aria-busy')) return
    trigger.setAttribute('aria-busy', 'true')
    try {
      const [{ createViewer }] = await Promise.all([loadViewer(), image.decode()])
      if (!image.isConnected) return
      const src = image.dataset.originalSrc || image.currentSrc || image.src
      const preview = image.currentSrc || image.src
      const gallery = createViewer([{ element: trigger, src, msrc: preview || src, thumbCropped: getComputedStyle(image).objectFit === 'cover', alt: label, width: image.naturalWidth, height: image.naturalHeight }], 0)
      viewer.current = gallery
      gallery.on('destroy', () => { viewer.current = null })
      gallery.init()
    } catch {
      viewer.current?.destroy()
      if (trigger.isConnected) toast.error('图片加载失败，请重试')
    } finally { trigger.removeAttribute('aria-busy') }
  }
  return <button type="button" aria-label={label} {...preloadOnIntent(loadViewer)} aria-haspopup="dialog" className={cn('block shrink-0 cursor-zoom-in rounded-lg focus-visible:outline-2 focus-visible:outline-ring', className)} onClick={event => void open(event.currentTarget)}>{children}</button>
}
