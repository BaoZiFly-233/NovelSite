import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

/**
 * 全局原生页面转场（View Transitions API）。
 * 浏览器支持时，内部链接自动走 document.startViewTransition；
 * 点书籍封面进入详情页时，把封面标记为共享元素 book-cover。
 * 不支持的浏览器保持普通 SPA 导航，由 PageTransition 兜底。
 */
export function ViewTransitions() {
  const navigate = useNavigate()

  useEffect(() => {
    if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target as Element | null
      const anchor = target?.closest('a')
      if (!anchor) return
      if (anchor.target && anchor.target !== '_self') return
      if (anchor.hasAttribute('download') || anchor.dataset.reloadDocument === 'true') return
      if (anchor.getAttribute('rel')?.split(/\s+/).includes('external')) return
      const href = anchor.getAttribute('href')
      if (!href || !href.startsWith('/') || href.startsWith('//')) return
      if (href.startsWith('/api/') || href.startsWith('/uploads/') || href.startsWith('/og/')) return
      if (href.startsWith('/levels/') || href.startsWith('/hero/') || href.startsWith('/assets/')) return
      if (/\.(svg|png|jpe?g|webp|gif|ico|css|js|json|xml|txt)$/i.test(href.split('?')[0] ?? '')) return
      // 锚点交给浏览器 / React Router 处理，避免破坏页内跳转
      if (href.includes('#')) return

      event.preventDefault()
      const cover = href.startsWith('/book/')
        ? anchor.querySelector<HTMLElement>('[data-book-id]')
        : null
      if (cover) cover.style.viewTransitionName = 'book-cover'

      navigate(href, { viewTransition: true, flushSync: true })

      if (cover) {
        window.setTimeout(() => {
          cover.style.viewTransitionName = ''
        }, 1200)
      }
    }

    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [navigate])

  return null
}
