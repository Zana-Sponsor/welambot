import { Component, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { RefreshCw } from './icons'
import { buttonClass } from './ui'

interface Props {
  children: ReactNode
  /** Changing this value clears the error, for example when the route changes. */
  resetKey?: unknown
  fallback?: (reset: () => void) => ReactNode
  onReset?: () => void
}

interface State {
  error: Error | null
  resetKey: unknown
}

/** Stops a failing part from taking down the whole screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey }
    return null
  }

  reset = () => {
    this.props.onReset?.()
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return this.props.fallback ? this.props.fallback(this.reset) : <SectionError onRetry={this.reset} />
  }
}

export function SectionError({ onRetry }: { onRetry: () => void }) {
  const { t } = useSettings()
  return (
    <div role="alert" data-qa="section-error" className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-5 py-10 text-center shadow-card">
      <p className="text-title-sm text-fg">{t.errors.title}</p>
      <p className="text-label text-fg-2">{t.errors.body}</p>
      <button type="button" onClick={onRetry} className={buttonClass('secondary')}>
        <RefreshCw size={16} className="text-icon" />
        {t.errors.retry}
      </button>
    </div>
  )
}
