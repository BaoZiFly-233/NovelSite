import { useEffect, useRef, type ReactNode } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

export function ImageZoom({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const viewer = useRef<import('photoswipe').default | null>(null)
  useEffect(() => () => viewer.current?.destroy(), [])
  async function open(trigger: HTMLButtonElement) {
    const image = trigger.querySelector('img')
    if (!image || viewer.current || trigger.hasAttribute('aria-busy')) return
    trigger.setAttribute('aria-busy', 'true')
    try {
      const [{ default: PhotoSwipe }] = await Promise.all([import('photoswipe'), import('photoswipe/style.css'), image.decode()])
      if (!image.isConnected) return
      const motion = document.documentElement.dataset.motion !== 'off'
      const gallery = new PhotoSwipe({
        dataSource: [{ element: trigger, src: image.currentSrc || image.src, alt: label, width: image.naturalWidth, height: image.naturalHeight }],
        wheelToZoom: true, loop: false, bgOpacity: .92, showHideAnimationType: motion ? 'zoom' : 'none',
        showAnimationDuration: motion ? 300 : 0, hideAnimationDuration: motion ? 240 : 0, zoomAnimationDuration: motion ? 250 : 0,
        initialZoomLevel: 'fit', secondaryZoomLevel: zoom => zoom.fit * 2, maxZoomLevel: zoom => zoom.fit * 4,
        easing: 'cubic-bezier(.2,.8,.2,1)', closeTitle: '关闭大图', zoomTitle: '切换缩放', errorMsg: '图片加载失败',
      })
      viewer.current = gallery
      gallery.on('destroy', () => { viewer.current = null })
      gallery.init()
    } catch {
      viewer.current?.destroy()
      if (trigger.isConnected) toast.error('图片加载失败，请重试')
    } finally { trigger.removeAttribute('aria-busy') }
  }
  return <button type="button" aria-label={label} aria-haspopup="dialog" className={cn('block shrink-0 cursor-zoom-in rounded-lg focus-visible:outline-2 focus-visible:outline-ring', className)} onClick={event => void open(event.currentTarget)}>{children}</button>
}
