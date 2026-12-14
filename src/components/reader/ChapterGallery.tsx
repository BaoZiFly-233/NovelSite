import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { PhotoSlider } from 'react-photo-view'
import { useMotionMode } from '@/lib/route-motion'
import 'react-photo-view/dist/react-photo-view.css'
import './chapter-gallery.css'

interface GalleryProps {
  trigger: HTMLButtonElement
  onDismiss: () => void
  onRead?: (index: number) => void
}

export default function ChapterGallery({ trigger, onDismiss, onRead }: GalleryProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const fading = useRef(false)
  const [container, setContainer] = useState<HTMLDialogElement | null>(null)
  const [visible, setVisible] = useState(true)
  const motion = useMotionMode() === 'full'
  const [images] = useState(() => Array.from(trigger.closest('article')!.querySelectorAll<HTMLImageElement>('.reader-illustration img'), (image, index) => ({
    key: index, src: image.src, originRef: { current: image },
  })))
  const [index, setIndex] = useState(() => Math.max(0, images.findIndex(item => trigger.contains(item.originRef.current))))

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    setContainer(element)
    return () => {
      element.close()
      if (trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [trigger])

  function dismiss() {
    onRead?.(index)
    onDismiss()
  }

  function close() {
    if (!visible || fading.current) return
    const element = dialog.current
    if (!motion || !element) return dismiss()
    const origin = images[index]?.originRef.current.getBoundingClientRect()
    if (origin && origin.bottom > 0 && origin.top < window.innerHeight && origin.right > 0 && origin.left < window.innerWidth) {
      setVisible(false)
      return
    }
    fading.current = true
    const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 180, easing: 'ease-out', fill: 'forwards',
    })
    fade.onfinish = dismiss
  }

  return <dialog className="chapter-gallery" aria-label="章节图片" role="dialog" ref={dialog} onCancel={event => { event.preventDefault(); close() }}>
    {container && <PhotoSlider portalContainer={container} images={images} index={index} onIndexChange={setIndex}
      visible={visible} onClose={close} afterClose={dismiss} loop={false} bannerVisible={false}
      maskOpacity={0.94} photoClosable={false} pullClosable
      speed={phase => !motion ? 0 : phase === 1 ? 340 : phase === 2 ? 240 : phase === 3 ? 320 : 260}
      easing={phase => phase === 2 ? 'cubic-bezier(.4,0,.55,1)' : 'cubic-bezier(.2,.85,.25,1)'}
      brokenElement={<span className="text-white">图片加载失败</span>}
      overlayRender={({ scale, onScale, onIndexChange }) => <div className="gallery-controls">
        <span aria-live="polite">{index + 1} / {images.length}</span>
        <button type="button" aria-label={scale > 1 ? '还原大小' : '放大图片'} onClick={() => onScale(scale > 1 ? 1 : 2)}>
          {scale > 1 ? <ZoomOut /> : <ZoomIn />}
        </button>
        <button type="button" aria-label="关闭大图" onClick={close}><X /></button>
        {index > 0 && <button type="button" aria-label="上一张" className="gallery-prev" onClick={() => onIndexChange(index - 1)}><ChevronLeft /></button>}
        {index + 1 < images.length && <button type="button" aria-label="下一张" className="gallery-next" onClick={() => onIndexChange(index + 1)}><ChevronRight /></button>}
      </div>}
    />}
  </dialog>
}
