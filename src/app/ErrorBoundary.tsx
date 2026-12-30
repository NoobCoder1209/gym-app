import { Component, type ErrorInfo, type ReactNode } from 'react'
import { isChunkLoadError, reloadOnce } from './staleChunk'

type Props = { children: ReactNode; onReload?: () => void }

/**
 * Last line of defence: if rendering throws (for example on bad stored data), show a way out
 * instead of a blank screen. Settings is where a backup can be exported or restored.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App crashed', error, info.componentStack)
    // A lazy chunk from the previous version is gone after an update: reload into the new one.
    if (isChunkLoadError(error)) reloadOnce(this.reload)
  }

  reload = () => (this.props.onReload ?? (() => window.location.reload()))()

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="flex min-h-dvh flex-col justify-center bg-bg px-6 text-text">
        <h1 className="text-[28px] leading-tight font-extrabold tracking-[-0.03em]">Something went wrong</h1>
        <p className="mt-2 text-[15px] text-secondary">
          The app hit an error it could not recover from. Reload to try again. If it keeps happening, open Settings to
          export or restore a backup.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <button type="button" onClick={this.reload} className="min-h-12 rounded-[14px] bg-accent font-bold text-white">
            Reload
          </button>
          <a
            href="#/settings"
            onClick={(e) => {
              e.preventDefault()
              window.location.hash = '#/settings'
              this.reload()
            }}
            className="flex min-h-12 items-center justify-center rounded-[14px] bg-chip font-bold"
          >
            Open Settings
          </a>
        </div>
      </div>
    )
  }
}
