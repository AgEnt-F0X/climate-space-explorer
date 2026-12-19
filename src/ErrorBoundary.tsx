import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** Lets the app throw away its own state when the user asks for a reset. */
  onReset?: () => void;
}

interface State {
  error: Error | null;
}

/**
 * Last line of defence: an unexpected render error shows a recovery card
 * instead of a blank white screen or a raw stack trace.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the details in the console for debugging; the UI only shows a short message.
    console.error('[explorer] unexpected error', error, info.componentStack);
  }

  private handleReset = () => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  private handleHardReset = () => {
    try {
      localStorage.clear();
    } catch {
      // Storage can be unavailable (private mode); reloading is still the right move.
    }
    location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <section
          role="alert"
          className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-coral">Something went wrong</p>
          <h1 className="mt-2 text-xl font-semibold text-ink">The explorer hit an unexpected error</h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Your data is fine. Reset the explorer to start again, or clear saved data if the problem keeps coming
            back.
          </p>
          <p className="mt-3 truncate rounded-lg bg-canvas px-3 py-2 font-mono text-xs text-muted">
            {this.state.error.message || 'Unknown error'}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={this.handleReset}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-canvas transition-colors hover:bg-accent-deep"
            >
              Reset Explorer
            </button>
            <button
              type="button"
              onClick={this.handleHardReset}
              className="rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-raised"
            >
              Clear saved data and reload
            </button>
          </div>
        </section>
      </main>
    );
  }
}
