import { TriangleAlert } from './icons'
import { Component, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { EmptyState } from './ui'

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

/** A part of a screen failed: the app's one empty-place shape, with the broken window and a way to try again. */
export function SectionError({ onRetry }: { onRetry: () => void }) {
  const { t } = useSettings()
  return (
    <div role="alert" data-qa="section-error">
      <EmptyState qa="section-error-state" icon={TriangleAlert} title={t.errors.title} body={t.errors.body} action={{ label: t.errors.retry, onClick: onRetry, qa: 'section-retry' }} />
    </div>
  )
}
