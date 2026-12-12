import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  label: string
  unavailable?: boolean
}

export class SectionErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed || this.props.unavailable) {
      return (
        <div className="rounded-lg border p-4 text-sm text-muted-foreground" role="alert">
          <p>{this.props.label}暂时无法加载。</p>
          <button className="mt-2 text-primary underline underline-offset-4" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      )
    }
    return this.props.children
  }
}
