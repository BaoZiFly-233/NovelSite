import { useContext, type RefAttributes } from 'react'
import { Link, NavLink, useLocation, type LinkProps, type NavLinkProps } from 'react-router'

import { markCoverTransition, NativeRouteMotion } from './route-motion'
import { isPageChange } from '@/motion/navigation'

/** Keep React Router in charge of click handling, prefetch and history. */
export function RouteLink({ to, onClick, viewTransition = true, reloadDocument, ...props }: LinkProps & RefAttributes<HTMLAnchorElement>) {
  const nativeMotion = useContext(NativeRouteMotion)
  const location = useLocation()
  const useDocumentNavigation = reloadDocument || (props.download != null && props.download !== false)
  const enabled = nativeMotion && viewTransition && !useDocumentNavigation && isPageChange(location.pathname, to)

  return <Link {...props} to={to} reloadDocument={useDocumentNavigation} viewTransition={enabled} onClick={(event) => {
    onClick?.(event)
    const anchor = event.currentTarget
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if ((anchor.target && anchor.target !== '_self') || useDocumentNavigation) return

    const url = new URL(anchor.href)
    if (url.origin !== window.location.origin) return
    const bookPath = viewTransition && !url.hash && !window.location.pathname.startsWith('/book/')
      ? /^\/book\/([^/]+)\/?$/.exec(url.pathname)
      : null
    const cover = bookPath ? (anchor.closest('[data-book-card]') ?? anchor).querySelector<HTMLElement>('[data-book-id]') : null
    markCoverTransition(cover && encodeURIComponent(cover.dataset.bookId ?? '') === bookPath?.[1] ? cover : null, location.key)
  }} />
}

export function RouteNavLink({ viewTransition = true, ...props }: NavLinkProps) {
  const location = useLocation()
  const enabled = useContext(NativeRouteMotion) && viewTransition && isPageChange(location.pathname, props.to)
  return <NavLink {...props} viewTransition={enabled} />
}
