import PhotoSwipe, { type SlideData } from 'photoswipe'
import 'photoswipe/style.css'

export function createViewer(dataSource: SlideData[], index: number) {
  const motion = document.documentElement.dataset.motion !== 'off'
  const gallery = new PhotoSwipe({
    index, dataSource, loop: false, wheelToZoom: true, bgOpacity: .92,
    showAnimationDuration: motion ? 340 : 0, hideAnimationDuration: motion ? 270 : 0,
    initialZoomLevel: 'fit', secondaryZoomLevel: zoom => zoom.fit * 2, maxZoomLevel: zoom => zoom.fit * 4,
    easing: 'cubic-bezier(.2,.8,.2,1)', closeTitle: '关闭大图', arrowPrevTitle: '上一张', arrowNextTitle: '下一张',
    zoomTitle: '切换缩放', errorMsg: '图片加载失败',
  })
  gallery.options.showHideAnimationType = motion ? 'zoom' : 'none'
  gallery.options.zoomAnimationDuration = motion ? 280 : 0
  gallery.on('afterInit', () => {
    if (!gallery.element) return
    gallery.element.style.pointerEvents = 'auto'
    gallery.element.dataset.readerPanel = ''
    gallery.element.dataset.vaulNoDrag = ''
  })
  return gallery
}
