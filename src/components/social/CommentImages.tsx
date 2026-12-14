import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { LoaderCircle } from 'lucide-react'
import { assetUrl, saveSticker } from '@/lib/api'
import { cn } from '@/lib/utils'
import { tiebaFaces, type CommentMedia } from '../../../shared/contracts/comment'

export function CommentImages({ items, commentId, canSave }: { items: CommentMedia[]; commentId: string; canSave: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  const viewer = useRef<import('photoswipe').default | null>(null)
  useEffect(() => () => { viewer.current?.destroy() }, [])
  const slides = items.map((item, index) => ({ src: assetUrl(item.url), alt: tiebaFaces.get(item.url) ?? (item.kind === 'sticker' ? '评论表情' : `评论图片 ${index + 1}`), sticker: item.kind === 'sticker' }))
  function save(index: number) {
    saveSticker(items[index]!.url, true, commentId).then(() => toast.success('已收藏表情')).catch(error => toast.error(error.message))
  }
  async function open(index: number) {
    if (viewer.current || loading || !container.current) return
    setLoading(true)
    try {
      const thumbnails = [...container.current.querySelectorAll('img')]
      const [{ default: PhotoSwipe }] = await Promise.all([import('photoswipe'), import('photoswipe/style.css'), ...thumbnails.map(image => image.decode().catch(() => undefined))])
      if (!container.current) return
      const animate = document.documentElement.dataset.motion !== 'off'
      const gallery = new PhotoSwipe({
        index, dataSource: thumbnails.map((image, position) => ({ ...slides[position], element: image.parentElement!, msrc: image.src, width: image.naturalWidth || 320, height: image.naturalHeight || 320 })),
        loop: false, wheelToZoom: true, showHideAnimationType: animate ? 'zoom' : 'none',
        showAnimationDuration: animate ? 300 : 0, hideAnimationDuration: animate ? 240 : 0, zoomAnimationDuration: animate ? 250 : 0,
        initialZoomLevel: 'fit', secondaryZoomLevel: zoom => zoom.fit * 2, maxZoomLevel: zoom => zoom.fit * 4,
        easing: 'cubic-bezier(.2,.8,.2,1)', bgOpacity: .92, closeTitle: '关闭大图', arrowPrevTitle: '上一张', arrowNextTitle: '下一张', zoomTitle: '切换缩放', errorMsg: '图片加载失败',
      })
      viewer.current = gallery
      gallery.on('destroy', () => { viewer.current = null })
      gallery.on('afterInit', () => {
        if (gallery.element) {
          gallery.element.style.pointerEvents = 'auto'
          gallery.element.dataset.readerPanel = ''
          gallery.element.dataset.vaulNoDrag = ''
        }
      })
      if (canSave) gallery.on('uiRegister', () => gallery.ui?.registerElement({
        name: 'save-face', order: 8, isButton: true, title: '收藏表情', html: '收藏表情', onClick: () => save(gallery.currIndex),
        onInit: element => {
          element.style.cssText = 'width:auto;color:white;font-size:14px'
          gallery.on('change', () => {
            const item = items[gallery.currIndex]
            element.style.display = item?.kind === 'sticker' && !tiebaFaces.has(item.url) ? 'block' : 'none'
          })
        },
      }))
      gallery.init()
    } catch {
      viewer.current?.destroy()
      toast.error('大图加载失败，请重试')
    } finally { setLoading(false) }
  }
  return <div ref={container} className="mt-2 flex flex-wrap gap-1.5">
    {slides.map((slide, index) => <button type="button" key={index} onClick={() => open(index)}
      className={cn('cursor-zoom-in overflow-hidden rounded-md transition-opacity hover:opacity-85', slide.sticker ? 'size-16' : items.length === 1 ? 'max-w-full' : 'w-[30%]')}>
      <img src={slide.src} className={cn('object-contain', slide.sticker ? 'size-full' : 'max-h-52')} alt={slide.alt} loading="lazy" decoding="async" />
    </button>)}
    {loading && <LoaderCircle aria-label="加载大图" className="animate-spin" />}
  </div>
}
