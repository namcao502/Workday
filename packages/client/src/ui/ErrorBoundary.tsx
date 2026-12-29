import { Component, type ReactNode } from 'react'
import { CrashScreen } from './CrashScreen.js'

interface ErrorBoundaryProps {
  readonly children: ReactNode
  // A changed key clears a caught error, so navigating to another page recovers the boundary on its own.
  readonly resetKey?: string
}

interface ErrorBoundaryState {
  readonly error: Error | null
}

// Catches a render-time throw so one broken screen shows a retry instead of blanking the whole app.
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  override componentDidCatch(error: Error): void {
    console.error('A component failed to render', error)
  }

  override componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (this.state.error !== null && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  private readonly retry = (): void => {
    this.setState({ error: null })
  }

  override render(): ReactNode {
    if (this.state.error === null) {
      return this.props.children
    }
    return <CrashScreen error={this.state.error} onRetry={this.retry} />
  }
}
