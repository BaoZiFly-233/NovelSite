import { Component, createRef, type ReactNode } from 'react'
import { toast } from 'sonner'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens, standardEase } from '@/motion/tokens'

interface Layer {
  id: string
  index: number
  children: ReactNode
  footer: ReactNode
}

interface Props extends Layer {
  comic: boolean
  single: boolean
  rapid: boolean
  animate: boolean
}

interface Layers {
  current: Layer
  outgoing: Layer | null
}

function paint() {
  return new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
}

async function readyImages(live: HTMLElement, single: boolean) {
  const selector = single ? 'figure:not([inert]) img' : '[data-reading-body] img'
  const images = Array.from(live.querySelectorAll<HTMLImageElement>(selector)).filter(image => {
    const rect = image.getBoundingClientRect()
    return single || (rect.top < innerHeight && rect.bottom > 0)
  })
  if (single && !images.length) throw new Error('画页不可用')
  await Promise.all(images.map(async image => {
    if (!image.hasAttribute('src')) throw new Error('画页不可用')
    image.loading = 'eager'
    if (image.complete && !image.naturalWidth) image.src = image.currentSrc || image.src
    await image.decode()
    if (!image.naturalWidth) throw new Error('画页不可用')
  }))
}

export class ReaderBuffer extends Component<Props, Layers, DOMRect | null> {
  state: Layers = { current: this.props, outgoing: null }
  private host = createRef<HTMLDivElement>()
  private playback?: Promise<void>
  private generation = 0
  private retry?: () => void
  private errorToast?: string | number
  private flight?: Animation
  private intent?: AbortSignal

  static getDerivedStateFromProps(props: Props, state: Layers): Layers {
    if (props.id === state.current.id) return { ...state, current: props }
    const previous = state.outgoing ?? state.current
    return { current: props, outgoing: previous.id === props.id ? null : previous }
  }

  getSnapshotBeforeUpdate(previous: Props) {
    if (previous.id === this.props.id) return null
    return this.host.current?.querySelector('[data-reader-outgoing], [data-reader-live]')?.getBoundingClientRect() ?? null
  }

  componentDidUpdate(previous: Props, _state: Layers, bounds: DOMRect | null) {
    if (previous.id !== this.props.id) {
      this.reset()
      const outgoing = this.host.current?.querySelector<HTMLElement>('[data-reader-outgoing]')
      if (outgoing && bounds) {
        Object.assign(outgoing.style, { left: `${bounds.left}px`, top: `${bounds.top}px`, width: `${bounds.width}px` })
      } else {
        this.host.current?.querySelector('[data-reader-live]')?.removeAttribute('style')
      }
    } else if (previous.animate && !this.props.animate) {
      this.flight?.finish()
    }
  }

  componentWillUnmount() {
    this.reset()
  }

  private reset() {
    this.generation++
    this.playback = undefined
    this.flight?.cancel()
    this.flight = undefined
    this.retry?.()
    this.retry = undefined
    if (this.errorToast !== undefined) toast.dismiss(this.errorToast)
    this.errorToast = undefined
  }

  pending() {
    return this.state.outgoing !== null
  }

  moving() {
    return this.flight ? this.playback : undefined
  }

  hold(signal: AbortSignal) {
    this.intent = signal
  }

  async settled() {
    const generation = this.generation
    await this.enter()
    while (this.generation === generation && this.intent && !this.intent.aborted) {
      await new Promise<void>(resolve => this.intent?.addEventListener('abort', () => resolve(), { once: true }))
    }
    return this.generation === generation
  }

  enter() {
    if (!this.state.outgoing) return Promise.resolve()
    this.playback ??= this.reveal(this.state.outgoing, this.generation)
    return this.playback
  }

  private async reveal(previous: Layer, generation: number) {
    const host = this.host.current
    const live = host?.querySelector<HTMLElement>('[data-reader-live]')
    if (!host || !live) return
    const current = () => this.generation === generation && live.isConnected
    const { comic, single, rapid, index } = this.props
    await paint()
    while (current()) {
      try {
        await readyImages(live, single)
        break
      } catch {
        if (!current()) return
        await new Promise<void>(resolve => {
          this.retry = resolve
          this.errorToast = toast.error('图像加载失败，已保留上一章', {
            duration: Infinity, dismissible: false,
            action: { label: '重试', onClick: () => resolve() },
          })
        })
        this.retry = undefined
      }
    }
    if (!current()) return
    if (!comic && document.fonts) await document.fonts.ready
    await paint()
    if (!current()) return
    if (this.props.animate && !document.hidden && typeof live.animate === 'function') {
      const distance = (index < previous.index ? -1 : 1) * (comic ? 18 : 12)
      const times = motionTokens.reader
      const duration = rapid ? times.rapid : comic ? times.episode : times.chapter
      const options = { duration, easing: standardEase, fill: 'both' as const }
      const viewport = single && live.querySelector<HTMLElement>('.comic-pages')
      const oldView = viewport && host.querySelector('[data-reader-outgoing] .comic-pages')
      if (viewport && oldView) animateOwned(viewport, 'reader-height', [
        { height: `${oldView.getBoundingClientRect().height}px` }, { height: `${viewport.getBoundingClientRect().height}px` },
      ], { ...options, id: 'reader-height' })
      this.flight = animateOwned(live, 'reader-turn', [
        { opacity: 0, transform: `translateX(${distance}px)` },
        { opacity: 1, transform: 'none' },
      ], { ...options, id: 'reader-turn' })
      await this.flight.finished.catch(() => undefined)
      if (viewport) stopMotion(viewport, 'reader-height')
      if (!current()) return
    }
    await new Promise<void>(resolve => this.setState({ outgoing: null }, resolve))
    stopMotion(live, 'reader-turn')
    if (current()) this.flight = undefined
  }

  render() {
    const { current, outgoing } = this.state
    return <div ref={this.host} className="reader-buffer">
      {outgoing && <div key={outgoing.id} data-reader-outgoing="" aria-hidden="true" inert data-no-reveal="">{outgoing.children}{outgoing.footer}</div>}
      <div key={current.id} data-reader-live="" data-reader-incoming={outgoing ? '' : undefined} inert={!!outgoing} aria-hidden={outgoing ? true : undefined}>
        {current.children}{!outgoing && current.footer}
      </div>
    </div>
  }
}
