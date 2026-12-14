import { useCallback, useEffect, useRef } from 'react'
import { toast } from 'sonner'

const loadGallery = () => import('@/lib/photo-viewer')

export function useChapterGallery(chapterId: string | undefined, illustrated: boolean) {
  const viewer = useRef<import('photoswipe').default | null>(null)
  useEffect(() => () => {
    const active = viewer.current
    viewer.current = null
    active?.destroy()
  }, [chapterId])

  useEffect(() => {
    if (!illustrated) return
    const first = document.querySelector('.reader-illustration')
    if (!first || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect()
        void loadGallery().catch(() => undefined)
      }
    }, { rootMargin: '480px' })
    observer.observe(first)
    return () => observer.disconnect()
  }, [chapterId, illustrated])

  return useCallback(async (trigger: HTMLButtonElement, onRead?: (index: number) => void) => {
    const image = trigger.querySelector('img')
    if (!image || !chapterId || viewer.current || trigger.hasAttribute('aria-busy')) return
    trigger.setAttribute('aria-busy', 'true')
    try {
      const [{ createViewer }] = await Promise.all([loadGallery(), image.decode()])
      const article = trigger.closest('article')
      if (!article || !image.isConnected || viewer.current) return
      const images = [...article.querySelectorAll<HTMLImageElement>('.reader-illustration img')]
      const index = images.indexOf(image)
      if (index < 0) return
      const gallery = createViewer(images.map(item => ({
        element: item.parentElement!, src: item.currentSrc || item.src, msrc: item.currentSrc || item.src, alt: item.alt,
        width: item.naturalWidth || Number(item.getAttribute('width')) || item.width,
        height: item.naturalHeight || Number(item.getAttribute('height')) || item.height,
      })), index)
      viewer.current = gallery
      gallery.on('destroy', () => {
        if (viewer.current !== gallery) return
        viewer.current = null
        if (trigger.isConnected) onRead?.(gallery.currIndex)
      })
      gallery.init()
    } catch {
      viewer.current?.destroy()
      if (trigger.isConnected) toast.error('大图加载失败，请重试')
    } finally {
      trigger.removeAttribute('aria-busy')
    }
  }, [chapterId])

}
