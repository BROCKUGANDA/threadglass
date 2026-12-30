import React from 'react';
import {
  AlertTriangle,
  Copy,
  Home,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  type FriendlyError,
  errorActionLabel,
  isChunkLoadError,
  toFriendlyError,
} from '../lib/errors';

export type ErrorBoundaryVariant = 'fullscreen' | 'page' | 'section' | 'inline';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Short label used in diagnostics and the default heading context. */
  name?: string;
  variant?: ErrorBoundaryVariant;
  /** Override the friendly error copy (e.g. plan gates). */
  title?: string;
  description?: string;
  /** Custom reset handler. When omitted the boundary simply retries rendering children. */
  onReset?: () => void;
  /** Changing any value in this array clears the error state automatically. */
  resetKeys?: unknown[];
  /** Hide the "Return home" action (e.g. when the boundary is already the root). */
  hideHome?: boolean;
  onError?: (error: Error, friendly: FriendlyError) => void;
  className?: string;
}

interface State {
  error: Error | null;
  friendly: FriendlyError | null;
  copied: boolean;
}

function keysChanged(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.some((value, index) => !Object.is(value, b[index]));
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, State> {
  private reloadAttempted = false;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null, friendly: null, copied: false };
  }

  static getDerivedStateFromError(error: Error): State {
    const friendly = toFriendlyError(error, 'render_error');
    return { error, friendly, copied: false };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.error &&
      keysChanged(prevProps.resetKeys, this.props.resetKeys)
    ) {
      this.reset();
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const friendly = toFriendlyError(error, 'render_error');
    console.error(
      `[tg-ui-error] boundary=${this.props.name ?? 'app'} code=${friendly.code}`,
      error,
      info.componentStack,
    );
    this.props.onError?.(error, friendly);
    // One-shot recovery for stale chunks after a deployment.
    if (isChunkLoadError(error) && !this.reloadAttempted) {
      this.reloadAttempted = true;
      try {
        const key = 'tg_chunk_reload_at';
        const last = Number(sessionStorage.getItem(key) ?? 0);
        if (Date.now() - last > 30_000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // sessionStorage unavailable — leave the manual reload action visible.
      }
    }
  }

  private reset = (): void => {
    this.setState({ error: null, friendly: null, copied: false });
    this.props.onReset?.();
  };

  private copyDiagnostics = async (): Promise<void> => {
    const { friendly, error } = this.state;
    if (!friendly) return;
    const payload = [
      `THREADGLASS diagnostic`,
      `boundary: ${this.props.name ?? 'app'}`,
      `code: ${friendly.code}`,
      `message: ${friendly.message}`,
      friendly.correlationId ? `correlationId: ${friendly.correlationId}` : '',
      friendly.status ? `status: ${friendly.status}` : '',
      error?.message ? `technical: ${error.message.slice(0, 400)}` : '',
      `time: ${new Date().toISOString()}`,
      `url: ${typeof window !== 'undefined' ? window.location.pathname : ''}`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(payload);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // Clipboard unavailable; the details block remains available for copy.
    }
  };

  private primaryAction = (): void => {
    const friendly = this.state.friendly;
    if (!friendly) return;
    if (friendly.action === 'signin') {
      window.location.assign('/?signin=1');
      return;
    }
    if (friendly.action === 'upgrade') {
      window.location.assign('/app/billing');
      return;
    }
    if (friendly.action === 'reload') {
      window.location.reload();
      return;
    }
    this.reset();
  };

  render() {
    const { friendly, error, copied } = this.state;
    if (!friendly) return this.props.children;

    const variant = this.props.variant ?? 'page';
    const title = this.props.title ?? friendly.title;
    const description = this.props.description ?? friendly.message;
    const actionLabel =
      friendly.action === 'retry' || friendly.action === 'dismiss'
        ? errorActionLabel('retry')
        : errorActionLabel(friendly.action);
    const showHome = !this.props.hideHome && variant !== 'inline';
    const isFullscreen = variant === 'fullscreen';

    const card = (
      <div
        role="alert"
        aria-live="assertive"
        className={
          variant === 'inline'
            ? 'rounded-lg border border-[#F07167]/35 bg-[#F07167]/[0.06] p-4 space-y-3'
            : `w-full rounded-xl border border-[#293638] bg-[#11191B] shadow-[0_20px_50px_rgba(0,0,0,0.45)] ${
                variant === 'section' ? 'max-w-lg p-5 space-y-4' : 'max-w-md p-6 space-y-4'
              }`
        }
      >
        <div className="flex items-start gap-3">
          <span
            className={`inline-flex items-center justify-center rounded-lg border border-[#F07167]/35 bg-[#F07167]/10 text-[#F07167] shrink-0 ${
              variant === 'inline' ? 'w-8 h-8' : 'w-10 h-10'
            }`}
          >
            {friendly.code === 'chunk_load_error' ? (
              <RefreshCw className="w-4 h-4" />
            ) : friendly.code === 'insufficient_privilege' || friendly.code === 'forbidden' ? (
              <ShieldAlert className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#A3B1AC]">
              {this.props.name ? `Error · ${this.props.name}` : 'Workspace safety net'}
            </div>
            <h2
              className={`font-display font-semibold text-[#E9E7DF] ${
                isFullscreen ? 'text-xl' : variant === 'inline' ? 'text-sm' : 'text-base'
              }`}
            >
              {title}
            </h2>
          </div>
        </div>

        <p
          className={`text-[#A3B1AC] leading-relaxed ${
            variant === 'inline' ? 'text-xs' : 'text-sm'
          }`}
        >
          {description}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={this.primaryAction}
            className="inline-flex items-center gap-2 rounded-md bg-[#E99A65] px-3.5 py-2 text-xs font-semibold text-[#0B1012] hover:bg-[#e58a4d] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E99A65]/60"
          >
            {friendly.action === 'reload' ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            {actionLabel}
          </button>
          {variant !== 'inline' && friendly.action !== 'reload' && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-md border border-[#293638] bg-[#0B1012] px-3.5 py-2 text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload page
            </button>
          )}
          {showHome && (
            <button
              type="button"
              onClick={() => {
                window.location.assign('/');
              }}
              className="inline-flex items-center gap-2 rounded-md border border-[#293638] bg-[#0B1012] px-3.5 py-2 text-xs font-medium text-[#A3B1AC] hover:text-[#E9E7DF] hover:border-[#86C7CF] transition-colors"
            >
              <Home className="w-3.5 h-3.5" />
              Home
            </button>
          )}
          <button
            type="button"
            onClick={() => void this.copyDiagnostics()}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[11px] font-mono text-[#A3B1AC] hover:text-[#E9E7DF] transition-colors"
            aria-label="Copy error diagnostics"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? 'Copied' : 'Copy details'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-[#A3B1AC]/80">
          <span className="rounded bg-[#0B1012] border border-[#293638] px-1.5 py-0.5 text-[#86C7CF]">
            {friendly.code}
          </span>
          {friendly.correlationId && <span>ref {friendly.correlationId}</span>}
        </div>

        {import.meta.env.DEV && error?.message && (
          <details className="rounded-md border border-[#293638] bg-[#0B1012] p-3 text-[11px] text-[#A3B1AC]">
            <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-[#E8BF73]">
              Developer details
            </summary>
            <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed">
              {error.message}
              {error.stack ? `\n\n${error.stack}` : ''}
            </pre>
          </details>
        )}
      </div>
    );

    if (variant === 'inline') return card;

    if (variant === 'section') {
      return <div className="flex items-center justify-center py-8 px-2">{card}</div>;
    }

    return (
      <div
        className={`${
          isFullscreen ? 'min-h-screen' : 'min-h-[60vh]'
        } tg-contour-bg bg-[#0B1012] text-[#E9E7DF] flex items-center justify-center p-6`}
      >
        {card}
      </div>
    );
  }
}
