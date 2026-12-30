import React, { Suspense } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { ErrorBoundary, type ErrorBoundaryVariant } from './ErrorBoundary';
import { toFriendlyError } from '../lib/errors';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`tg-skeleton rounded-md ${className}`}
  />
);

export const InlineSpinner: React.FC<{ label?: string; className?: string }> = ({
  label = 'Loading',
  className = '',
}) => (
  <span role="status" aria-live="polite" className={`inline-flex items-center gap-2 ${className}`}>
    <span
      className="tg-spinner inline-block w-3.5 h-3.5 rounded-full border-2 border-[#293638] border-t-[#E99A65]"
      aria-hidden="true"
    />
    <span className="text-[11px] font-mono text-[#A3B1AC]">{label}</span>
  </span>
);

export const CardSkeleton: React.FC<{ lines?: number }> = ({ lines = 3 }) => (
  <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-3" aria-hidden="true">
    <div className="flex items-center justify-between gap-3">
      <Skeleton className="h-3 w-28" />
      <Skeleton className="h-5 w-14 rounded-full" />
    </div>
    <Skeleton className="h-6 w-2/3" />
    {Array.from({ length: Math.max(0, lines - 2) }).map((_, index) => (
      <Skeleton key={index} className="h-3 w-full" />
    ))}
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 6,
  columns = 5,
}) => (
  <div
    className="rounded-xl border border-[#293638] bg-[#11191B] overflow-hidden"
    aria-hidden="true"
  >
    <div className="flex gap-4 px-4 py-3 border-b border-[#293638] bg-[#0B1012]">
      {Array.from({ length: columns }).map((_, index) => (
        <Skeleton key={index} className="h-3 flex-1" />
      ))}
    </div>
    {Array.from({ length: rows }).map((_, row) => (
      <div key={row} className="flex gap-4 px-4 py-3.5 border-b border-[#293638]/60 last:border-b-0">
        {Array.from({ length: columns }).map((_, col) => (
          <Skeleton key={col} className={`h-3 flex-1 ${col === 0 ? 'max-w-[40%]' : ''}`} />
        ))}
      </div>
    ))}
  </div>
);

export const SectionSkeleton: React.FC<{ cards?: number }> = ({ cards = 2 }) => (
  <div role="status" aria-busy="true" aria-label="Loading section" className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <div className="space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-5 w-56" />
      </div>
      <Skeleton className="h-8 w-24 rounded-md" />
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      {Array.from({ length: cards }).map((_, index) => (
        <CardSkeleton key={index} />
      ))}
    </div>
    <TableSkeleton rows={4} />
  </div>
);

export const PageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    aria-label="Loading workspace view"
    className="space-y-5"
  >
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-6 w-64 max-w-[70vw]" />
        <Skeleton className="h-3 w-80 max-w-[80vw]" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-8 w-24 rounded-md" />
        <Skeleton className="h-8 w-28 rounded-md" />
      </div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-16" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2 space-y-4">
        <CardSkeleton lines={5} />
        <TableSkeleton rows={5} />
      </div>
      <div className="space-y-4">
        <CardSkeleton lines={4} />
        <CardSkeleton lines={4} />
      </div>
    </div>
    <span className="sr-only">Loading…</span>
  </div>
);

export const TopProgressBar: React.FC<{ active: boolean; label?: string }> = ({
  active,
  label = 'Syncing',
}) => {
  if (!active) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-0 left-0 right-0 z-[70] h-0.5 bg-[#293638]/60 overflow-hidden"
    >
      <div className="tg-progress-bar h-full w-1/3 bg-gradient-to-r from-[#E99A65] via-[#E8BF73] to-[#86C7CF]" />
      <span className="sr-only">{label}</span>
    </div>
  );
};

export interface AsyncBoundaryProps {
  children: React.ReactNode;
  name?: string;
  variant?: ErrorBoundaryVariant;
  fallback?: React.ReactNode;
  resetKeys?: unknown[];
  onReset?: () => void;
  title?: string;
  description?: string;
}

/**
 * Pairs a themed Suspense fallback with an ErrorBoundary so lazy views and
 * async sections always show a branded loading state and a recoverable error.
 */
export const AsyncBoundary: React.FC<AsyncBoundaryProps> = ({
  children,
  name,
  variant = 'page',
  fallback,
  resetKeys,
  onReset,
  title,
  description,
}) => (
  <ErrorBoundary
    name={name}
    variant={variant}
    resetKeys={resetKeys}
    onReset={onReset}
    title={title}
    description={description}
  >
    <Suspense
      fallback={
        fallback ??
        (variant === 'section' ? <SectionSkeleton /> : variant === 'inline' ? <InlineSpinner /> : <PageSkeleton />)
      }
    >
      {children}
    </Suspense>
  </ErrorBoundary>
);

export interface LoadingStateProps {
  loading: boolean;
  error?: unknown;
  onRetry?: () => void;
  skeleton?: React.ReactNode;
  children: React.ReactNode;
  /** Minimum height while loading to avoid layout jumps. */
  minHeightClass?: string;
}

/**
 * Inline loading / error / content switch for panels that fetch their own
 * data. Shows a themed error card with retry instead of a raw message.
 */
export const LoadingState: React.FC<LoadingStateProps> = ({
  loading,
  error,
  onRetry,
  skeleton,
  children,
  minHeightClass = '',
}) => {
  if (loading) {
    return (
      <div className={minHeightClass} aria-busy="true">
        {skeleton ?? <SectionSkeleton />}
      </div>
    );
  }
  if (error) {
    const friendly = toFriendlyError(error);
    return (
      <div
        role="alert"
        className="rounded-lg border border-[#F07167]/35 bg-[#F07167]/[0.06] p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 text-[#F07167] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#E9E7DF]">{friendly.title}</div>
            <div className="text-[11px] text-[#A3B1AC] leading-relaxed">{friendly.message}</div>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#293638] bg-[#0B1012] px-3 py-1.5 text-[11px] font-medium text-[#E9E7DF] hover:border-[#E99A65]/60"
          >
            <RefreshCw className="w-3 h-3" />
            Try again
          </button>
        )}
      </div>
    );
  }
  return <>{children}</>;
};
