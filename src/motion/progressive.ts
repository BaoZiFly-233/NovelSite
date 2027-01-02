import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { useMotionMode } from '@/lib/route-motion'
import { animateOwned, stopMotion } from './session'
import { motionTokens } from './tokens'

const { fadeMs, stepMs, maxStaggerMs } = motionTokens.loading
const options = '[data-slot="dropdown-menu-item"],[data-slot="select-item"],[data-slot="command-item"],[role="option"],.toc-rows > li,[data-reading-options] :is(.grid,.flex-wrap) > button,.settings-body > :is(.lit-setting,.lit-excerpt,.lit-adjust,.lit-banner),.lit-toggle'
const rows = '[data-comment],[data-notice-id],.chapter-list > li,.breeze-row'
const selector = `[data-reveal],[data-reveal-list] > :not(input,script,style,[hidden],[data-loading-placeholder]),[data-book-card],.reader-paragraph,${rows},${options},img[loading="lazy"],img[data-progressive]`
const protectedMedia = '.hero-slide,.comic-pages[data-mode="single"],[data-detail-cover],[data-cover-target],[data-cover-return],[data-cover-flight],[data-no-reveal]'
const groupSelector = '.breeze-books,[data-reveal-list],[data-cover-area],[data-reading-body],[role="dialog"],[role="listbox"],[role="menu"]'

function observeContent() {
  const entered = new WeakSet<HTMLElement>()
  const initial = new WeakSet<HTMLElement>()
  const waiting = new Set<HTMLElement>()
  const active = new Set<HTMLElement>()
  const decoding = new Set<HTMLImageElement>()
  let disposed = false

  function finish(item: HTMLElement) {
    if (waiting.delete(item)) {
      observer.unobserve(item)
      item.removeAttribute('data-enter-wait')
    }
    if (active.delete(item)) {
      stopMotion(item, 'reveal')
      if (item.classList.contains('book-face')) {
        item.parentElement?.removeAttribute('data-book-fade')
        item.parentElement?.style.removeProperty('--book-delay')
      }
    }
    if (item instanceof HTMLImageElement && decoding.delete(item)) item.removeAttribute('data-image-wait')
  }

  function fade(item: HTMLElement, opacity: number, delay: number) {
    const animation = animateOwned(item, 'reveal', [{ opacity }, {}], {
      id: 'hf-reveal', duration: fadeMs, delay, easing: 'ease-in-out', fill: 'backwards',
    })
    active.add(item)
    animation.onfinish = () => finish(item)
  }

  function prepare(item: HTMLElement) {
    item.dataset.enterWait = item.matches('.library-book') ? 'book' : 'soft'
  }

  const observer = new IntersectionObserver(entries => {
    if (disposed) return
    const counts = new Map<Element, number>()
    for (const entry of entries) {
      const item = entry.target as HTMLElement
      if (!waiting.has(item)) continue
      const painted = initial.delete(item)
      if (!entry.isIntersecting) {
        if (painted) prepare(item)
        continue
      }
      const book = item.dataset.enterWait === 'book'
      finish(item)
      if (painted || !item.isConnected || document.hidden || item.matches(':focus-within,[data-read-anchor],[data-focused="true"]')) continue
      if (item.querySelector('[data-cover-target],[data-cover-return],[aria-current="location"],[data-speaking="true"],[data-active="true"]')) continue
      const element = book ? item.querySelector<HTMLElement>('.book-face')
        : item.matches('.reader-paragraph') ? item.querySelector<HTMLElement>('.reader-para') : item
      if (!element) continue
      const group = item.parentElement?.closest(groupSelector) ?? item.parentElement ?? document.body
      const ordinal = counts.get(group) ?? 0
      counts.set(group, ordinal + 1)
      const delay = Math.min(maxStaggerMs, stepMs * ordinal)
      if (book) {
        item.setAttribute('data-book-fade', '')
        item.style.setProperty('--book-delay', delay + 'ms')
      }
      fade(element, book ? 0 : .58, delay)
    }
  })

  function imageReady(event: Event) {
    const image = event.target
    if (!(image instanceof HTMLImageElement) || !decoding.has(image)) return
    if (event.type === 'error' || !image.decode) { finish(image); return }
    const source = image.currentSrc
    void image.decode().then(() => {
      if (disposed || !decoding.has(image) || image.currentSrc !== source) return
      finish(image)
      if (image.isConnected && !document.hidden && image.naturalWidth && !image.closest(protectedMedia + ',[data-enter-wait="book"]')) {
        fade(image, 0, 0)
      }
    }, () => {
      if (image.currentSrc === source) finish(image)
    })
  }

  function watch(item: HTMLElement, painted: boolean) {
    if (item.closest('[data-reader-outgoing]')) return
    if (item.closest('[data-reader-live][data-reader-incoming]')) painted = true
    if (entered.has(item) || item.closest('[data-no-reveal],[contenteditable="true"],[data-loading-placeholder]')) return
    entered.add(item)
    if (item instanceof HTMLImageElement) {
      if (item.complete || item.naturalWidth || item.fetchPriority === 'high' || item.closest(protectedMedia + ',[data-reader-incoming]')) return
      decoding.add(item)
      item.setAttribute('data-image-wait', '')
      return
    }
    if (item.closest('.hero-slide') || item.matches(':focus-within,input[type=hidden]')) return
    if (painted) initial.add(item)
    else prepare(item)
    waiting.add(item)
    observer.observe(item)
  }

  function scan(root: HTMLElement, painted = false) {
    if (root.matches(selector)) watch(root, painted)
    if (root.childElementCount) for (const item of root.querySelectorAll<HTMLElement>(selector)) watch(item, painted)
  }

  function update(records: MutationRecord[], restored = false) {
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (!(node instanceof HTMLElement) || node.isConnected) continue
        finish(node)
        for (const child of node.querySelectorAll<HTMLElement>(`${selector},[data-enter-wait],[data-image-wait],.reader-para,.book-face`)) finish(child)
      }
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && node.isConnected) scan(node, restored)
      }
    }
  }

  function interact(event: Event) {
    const source = event.type === 'selectionchange' ? document.getSelection()?.focusNode : event.target
    if (!(source instanceof Node)) return
    for (let node: Element | null = source instanceof Element ? source : source.parentElement; node; node = node.parentElement) {
      if (node instanceof HTMLElement && (waiting.has(node) || active.has(node))) finish(node)
    }
  }

  const mutations = new MutationObserver(records => update(records))
  mutations.observe(document.body, { childList: true, subtree: true })
  document.addEventListener('load', imageReady, true)
  document.addEventListener('error', imageReady, true)
  document.addEventListener('focusin', interact, true)
  document.addEventListener('pointerdown', interact, true)
  document.addEventListener('selectionchange', interact)
  scan(document.body, true)
  return {
    restore() { update(mutations.takeRecords(), true) },
    destroy() {
      disposed = true
      mutations.disconnect()
      observer.disconnect()
      document.removeEventListener('load', imageReady, true)
      document.removeEventListener('error', imageReady, true)
      document.removeEventListener('focusin', interact, true)
      document.removeEventListener('pointerdown', interact, true)
      document.removeEventListener('selectionchange', interact)
      waiting.forEach(finish)
      decoding.forEach(finish)
      active.forEach(finish)
    },
  }
}

export function useProgressiveMotion() {
  const mode = useMotionMode()
  const { key, pathname, hash } = useLocation()
  const action = useNavigationType()
  const session = useRef<ReturnType<typeof observeContent> | null>(null)
  const visited = useRef(new Set<string>())
  useLayoutEffect(() => {
    if (mode !== 'full' || typeof IntersectionObserver === 'undefined' || !HTMLElement.prototype.animate) return
    const instance = observeContent()
    session.current = instance
    return () => { session.current = null; instance.destroy() }
  }, [mode])
  useLayoutEffect(() => {
    const routes = visited.current
    if (action === 'POP' || hash || routes.has(pathname)) session.current?.restore()
    routes.add(pathname)
    if (routes.size > 32) routes.delete(routes.values().next().value!)
  }, [action, key, pathname, hash])
}
