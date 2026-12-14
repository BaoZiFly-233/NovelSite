import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

const loadGallery = () => import('@/components/reader/ChapterGallery')

export function useChapterGallery(chapterId: string | undefined, illustrated: boolean) {
  const [gallery, setGallery] = useState<{
    Viewer: typeof import('@/components/reader/ChapterGallery').default
    trigger: HTMLButtonElement
    chapterId: string
  } | null>(null)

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

  const openGallery = useCallback(async (trigger: HTMLButtonElement) => {
    if (!chapterId || trigger.hasAttribute('aria-busy')) return
    trigger.setAttribute('aria-busy', 'true')
    try {
      const { default: Viewer } = await loadGallery()
      if (trigger.isConnected) setGallery({ Viewer, trigger, chapterId })
    } catch {
      toast.error('大图加载失败，请重试')
    } finally {
      trigger.removeAttribute('aria-busy')
    }
  }, [chapterId])

  return { openGallery, gallery: gallery?.chapterId === chapterId ? gallery : null, closeGallery: () => setGallery(null) }
}
