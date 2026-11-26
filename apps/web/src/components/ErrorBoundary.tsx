import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './ui/Button';

interface State {
  failed: boolean;
}

/**
 * Last-resort boundary. Shows a plain recovery screen — never a stack trace.
 * Details go to the console only during development.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) console.error(error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
        <h1 className="text-3xl font-bold tracking-tight">Droply stopped working</h1>
        <p className="text-muted">
          Something unexpected went wrong in this tab. Reloading starts a fresh session; files that
          were mid-transfer will need to be sent again.
        </p>
        <div>
          <Button variant="primary" onClick={() => window.location.assign('/')}>
            Reload Droply
          </Button>
        </div>
      </main>
    );
  }
}
