import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface Props {
  children: ReactNode;
  /** Compact inline variant for widgets; full-page by default. */
  inline?: boolean;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Stage B: report to Sentry (without personal data). Never log client data to the console in production.
    if (import.meta.env.DEV) console.error('UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorState
        inline={this.props.inline}
        title="This section hit a problem"
        description="Your data is safe. Try again, or reload the page if it keeps happening."
        onRetry={() => this.setState({ error: null })}
      />
    );
  }
}

export function ErrorState({ title, description, onRetry, inline }: { title: string; description?: string; onRetry?: () => void; inline?: boolean }) {
  return (
    <div role="alert" className={inline ? 'flex flex-col items-center py-8 text-center' : 'mx-auto flex max-w-md flex-col items-center py-24 text-center'}>
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
        <TriangleAlert className="h-5 w-5" />
      </div>
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description && <p className="mt-1 max-w-xs text-xs text-slate-500">{description}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
          Try again
        </Button>
      )}
    </div>
  );
}
