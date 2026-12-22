import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const message = error?.message?.trim() || 'An unexpected rendering error occurred.';
    return {
      hasError: true,
      errorMessage: message.length > 240 ? `${message.slice(0, 240)}...` : message,
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    const label = this.props.scope ? `[ErrorBoundary:${this.props.scope}]` : '[ErrorBoundary]';
    console.error(label, error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({
      hasError: false,
      errorMessage: '',
    });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.scope
      ? `Something went wrong in ${this.props.scope}`
      : 'Something went wrong';

    return (
      <div
        role="alert"
        className="flex h-full min-h-[160px] w-full flex-col items-center justify-center gap-3 bg-slate-950/90 p-6 text-center text-slate-200"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
          <p className="max-w-md break-words font-mono text-xs text-slate-400">
            {this.state.errorMessage}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </button>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reload app
          </button>
        </div>
      </div>
    );
  }
}
