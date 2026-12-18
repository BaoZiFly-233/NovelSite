import { OverlayScrollbars } from 'overlayscrollbars'
import 'overlayscrollbars/overlayscrollbars.css'

export function mountScrollbars() {
  return OverlayScrollbars({ target: document.body, cancel: { body: null } }, {
    scrollbars: { theme: 'os-haifeng', clickScroll: 'instant', dragScroll: true },
  })
}
