import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { friendlyErrorMessage } from './ui';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; name?: string; onReset?: () => void },
  State
> {
  constructor(props: { children: React.ReactNode; name?: string; onReset?: () => void }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = error instanceof Error ? error.message : String(error ?? '');
    if (readable.startsWith('{') && readable.includes('operationType')) {
      readable =
        'Cloud workspace synchronization encountered a permission or connectivity boundary. Local demonstration mode remains available.';
    } else {
      readable = friendlyErrorMessage(error, 'The workspace hit an unexpected error and could not continue.');
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('THREADGLASS ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B1012] text-[#E9E7DF] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl border border-[#293638] bg-[#11191B] p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#F07167]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-display font-semibold">
                Workspace Recovery Required
              </h1>
            </div>
            <p className="text-sm text-[#A3B1AC] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (this.props.onReset) {
                  this.props.onReset();
                } else {
                  window.location.href = '/?autostart=1';
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Return to Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
