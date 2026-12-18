import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { LoaderCircle } from 'lucide-react'
import { assetUrl, saveSticker } from '@/lib/api'
import { cn } from '@/lib/utils'
import { tiebaFaces, type CommentMedia } from '../../../shared/contracts/comment'

function imageDimensions(image: HTMLImageElement) {
  return image.naturalWidth > 0 && image.naturalHeight > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null
}

function decodeImage(image: HTMLImageElement, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  return new Promise(resolve => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      resolve(ok)
    }
    const onAbort = () => finish(false)
    signal.addEventListener('abort', onAbort, { once: true })
    try { image.decode().then(() => finish(true), () => finish(false)) } catch { finish(false) }
  })
}

export function CommentImages({ items, commentId, canSave }: { items: CommentMedia[]; commentId: string; canSave: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  const viewer = useRef<import('photoswipe').default | null>(null)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => {
    controller.current?.abort()
    controller.current = null
    viewer.current?.destroy()
  }, [])
  const slides = items.map((item, index) => ({ src: assetUrl(item.url), alt: tiebaFaces.get(item.url) ?? (item.kind === 'sticker' ? '评论表情' : `评论图片 ${index + 1}`), sticker: item.kind === 'sticker' }))
  function save(index: number) {
    saveSticker(items[index]!.url, true, commentId).then(() => toast.success('已收藏表情')).catch(error => toast.error(error.message))
  }
  async function open(index: number) {
    if (viewer.current || loading || !container.current) return
    const abort = new AbortController()
    controller.current = abort
    setLoading(true)
    try {
      const thumbnails = [...container.current.querySelectorAll<HTMLImageElement>('img')]
      const clicked = thumbnails[index]
      if (!clicked) throw new Error('image unavailable')
      // 只等待 PhotoSwipe 与当前点击图片，避免其它缩略图未下载时阻塞首张大图动画。
      const [{ createViewer }] = await Promise.all([import('@/lib/photo-viewer'), decodeImage(clicked, abort.signal)])
      if (abort.signal.aborted || !container.current) return
      const currentDimensions = imageDimensions(clicked)
      if (!currentDimensions) throw new Error('image unavailable')
      const data = thumbnails.map((image, position) => {
        const dims = imageDimensions(image)
        return { ...slides[position], element: image.parentElement!, msrc: image.src, ...(dims ?? {}) }
      })
      data[index] = { ...data[index]!, ...currentDimensions }
      const gallery = createViewer(data, index)
      viewer.current = gallery
      gallery.on('destroy', () => {
        if (viewer.current === gallery) viewer.current = null
        abort.abort()
        if (controller.current === abort) controller.current = null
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
      // 其余 slide 的真实尺寸在后台补齐；只刷新非当前 slide 的尺寸，保留当前滑动定位与缩放。
      void Promise.all(thumbnails.map(async (image, position) => {
        if (position === index || imageDimensions(image)) return
        const decoded = await decodeImage(image, abort.signal)
        if (!decoded || abort.signal.aborted || viewer.current !== gallery || gallery.isDestroying) return
        const dims = imageDimensions(image)
        if (!dims) return
        const target = data[position]!
        if (target.width === dims.width && target.height === dims.height) return
        target.width = dims.width
        target.height = dims.height
        if (abort.signal.aborted || viewer.current !== gallery || gallery.isDestroying) return
        gallery.refreshSlideContent(position)
      })).catch(() => {})
    } catch {
      viewer.current?.destroy()
      abort.abort()
      if (controller.current === abort) controller.current = null
      toast.error('大图加载失败，请重试')
    } finally { setLoading(false) }
  }
  return <div ref={container} className="mt-2 flex flex-wrap gap-1.5">
    {slides.map((slide, index) => <button type="button" key={`${index}:${slide.src}`} onClick={() => open(index)}
      className={cn('cursor-zoom-in overflow-hidden rounded-md transition-opacity hover:opacity-85', slide.sticker ? 'size-16' : items.length === 1 ? 'aspect-[4/3] w-[min(100%,17rem)] bg-muted/50' : 'aspect-square w-[30%] bg-muted/50')}>
      <img src={slide.src} className="size-full object-contain" alt={slide.alt} loading="lazy" decoding="async" />
    </button>)}
    {loading && <span data-loading-placeholder="" className="self-center"><LoaderCircle aria-label="加载大图" className="size-4 animate-spin" /></span>}
  </div>
}
