import React, { useEffect } from 'react';
import { useFocusTrap } from './FocusTrap';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  ShieldAlert,
  XCircle,
  X,
} from 'lucide-react';
import { Severity } from '../engine/types';
import { AppError } from '../lib/errors';
import { isTypingTarget } from '../lib/dom';

const FRIENDLY_CODES: Array<[RegExp, string]> = [
  [/auth\/popup-closed-by-user/, 'The sign-in window closed before sign-in finished. Try again.'],
  [/auth\/cancelled-popup-request/, 'A second sign-in request cancelled the first. Try again.'],
  [/auth\/popup-blocked/, 'Your browser blocked the sign-in popup. Allow popups for this site and try again.'],
  [/auth\/network-request-failed/, 'Sign-in could not reach Google. Check your connection and try again.'],
  [/auth\/operation-not-allowed/, 'Google sign-in is not enabled for this workspace. Contact your administrator.'],
  [/auth\/too-many-requests/, 'Too many sign-in attempts. Wait a moment and try again.'],
  [/auth\/unauthorized-continue-uri/, 'The sign-in redirect is misconfigured. Contact your administrator.'],
  [/auth\/invalid-credential/, 'Those sign-in credentials are no longer valid. Try again.'],
  [/auth\/account-exists-with-different-credential/, 'An account already exists with a different sign-in method.'],
  [/auth\/user-disabled/, 'This account is disabled. Contact your administrator.'],
  [/auth\/user-token-expired/, 'Your session expired. Sign in again.'],
  [/PERMISSION_DENIED|permission-denied/, 'You do not have permission for this workspace change. Sign in with an authorized operator or contact your administrator.'],
  [/UNAUTHENTICATED|unauthenticated/, 'Sign-in is required for this workspace change.'],
  [/UNAVAILABLE|unavailable/, 'Cloud sync is temporarily unavailable. Local workspace changes are saved on this device.'],
  [/DEADLINE_EXCEEDED/, 'Cloud sync took too long. Check your connection and try again.'],
  [/FAILED_PRECONDITION/, 'The workspace state changed while saving. Review and try again.'],
  [/RESOURCE_EXHAUSTED/, 'Cloud quota reached for this workspace. Try again shortly.'],
  [/NOT_FOUND|not-found/, 'The requested workspace record is missing. Refresh the workspace.'],
  [/ALREADY_EXISTS|already-exists/, 'That workspace record already exists.'],
  [/Failed to fetch|NetworkError|network error/i, 'Could not reach the THREADGLASS API. Check your connection and try again.'],
];

export function formatNumber(value: number, digits?: number): string {
  const options: Intl.NumberFormatOptions = digits === undefined ? {} : {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  };
  return new Intl.NumberFormat(undefined, options).format(value);
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

export function friendlyErrorMessage(err: unknown, fallback = 'This action could not be completed.'): string {
  if (err instanceof AppError) return err.friendly.message;
  let raw = '';
  if (err instanceof Error) raw = err.message;
  else if (typeof err === 'string') raw = err;
  else if (err && typeof err === 'object' && 'message' in err) raw = String((err as { message?: unknown }).message ?? '');
  else if (err) raw = String(err);
  raw = (raw || '').split('\n')[0].trim();
  // Firestore client error envelope: { error, operationType, ... } keep only the inner message.
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) raw = parsed.error.split('\n')[0].trim();
    } catch {
      // fall through with the raw first line
    }
  }
  raw = raw.replace(/^(?:Firebase(?:Error|: Error)?|Error|TypeError|RangeError|SyntaxError):\s*/i, '');
  if (!raw || raw === '[object Object]' || raw === 'undefined') return fallback;
  if (raw.length > 300) raw = `${raw.slice(0, 300)}…`;
  for (const [pattern, message] of FRIENDLY_CODES) {
    if (pattern.test(raw)) return message;
  }
  const codeMatch = raw.match(/auth\/[a-z-]+/);
  if (codeMatch) return fallback;
  if (!raw) return fallback;
  return raw;
}

export const SeverityLabel: React.FC<{ severity: Severity }> = ({ severity }) => {
  const config: Record<
    Severity,
    { label: string; color: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    critical: { label: 'Critical', color: 'text-[#F07167]', Icon: ShieldAlert },
    high: { label: 'High', color: 'text-[#E99A65]', Icon: AlertTriangle },
    medium: { label: 'Medium', color: 'text-[#E8BF73]', Icon: Info },
    low: { label: 'Low', color: 'text-[#86C7CF]', Icon: Info },
    informational: { label: 'Info', color: 'text-[#A3B1AC]', Icon: Info },
  };
  const { label, color, Icon } = config[severity];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${color} whitespace-nowrap`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

export const OutcomeLabel: React.FC<{
  outcome: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'ERROR' | 'PENDING';
}> = ({ outcome }) => {
  const styles = {
    PASS: { text: 'text-[#BCE4D3]', Icon: CheckCircle2, label: 'PASS' },
    FAIL: { text: 'text-[#F07167]', Icon: XCircle, label: 'FAIL' },
    INCONCLUSIVE: { text: 'text-[#E8BF73]', Icon: AlertTriangle, label: 'INCONCLUSIVE' },
    ERROR: { text: 'text-[#F07167]', Icon: AlertTriangle, label: 'ERROR' },
    PENDING: { text: 'text-[#A3B1AC]', Icon: Info, label: 'PENDING' },
  }[outcome];
  const Icon = styles.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold ${styles.text} whitespace-nowrap`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{styles.label}</span>
    </span>
  );
};

export const MetricCard: React.FC<{
  label: string;
  value: string | number;
  sublabel?: string;
  accent?: 'default' | 'copper' | 'coral' | 'mint' | 'mist';
  onClick?: () => void;
}> = ({ label, value, sublabel, accent = 'default', onClick }) => {
  const valueColor = {
    default: 'text-[#E9E7DF]',
    copper: 'text-[#E99A65]',
    coral: 'text-[#F07167]',
    mint: 'text-[#BCE4D3]',
    mist: 'text-[#86C7CF]',
  }[accent];

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-lg border border-[#293638] bg-[#11191B] p-4 transition-colors ${
        onClick
          ? 'hover:border-[#E99A65]/60 hover:bg-[#182326] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E99A65]'
          : ''
      }`}
    >
      <div className="text-xs text-[#A3B1AC] font-medium truncate">{label}</div>
      <div className={`mt-1.5 text-2xl font-display font-semibold tabular-nums ${valueColor}`}>
        {value}
      </div>
      {sublabel && (
        <div className="mt-1 text-xs text-[#A3B1AC] truncate">{sublabel}</div>
      )}
    </Tag>
  );
};

export const DetailDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, children }) => {
  const drawerTrapRef = useFocusTrap(open, true);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Never close mid-input: Escape while focus sits in a text control inside
      // the drawer would discard what the user is typing.
      if (event.key === 'Escape' && !isTypingTarget(event.target)) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      ref={drawerTrapRef}
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl h-full bg-[#11191B] border-l border-[#293638] flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 border-b border-[#293638]">
          <div className="min-w-0">
            <h2 className="text-base font-display font-semibold text-[#E9E7DF] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs font-mono text-[#A3B1AC] truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector drawer"
            className="p-2 rounded-md border border-[#293638] text-[#A3B1AC] hover:text-[#E9E7DF] hover:bg-[#182326] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">{children}</div>
      </div>
    </div>
  );
};

export const ShowMoreRows: React.FC<{
  total: number;
  shown: number;
  onClick: () => void;
  chunk?: number;
}> = ({ total, shown, onClick, chunk = 10 }) => {
  if (shown >= total) return null;
  const remaining = total - shown;
  const next = Math.min(chunk, remaining);
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2 w-full rounded-md border border-[#293638] bg-[#0B1012] px-3 py-1.5 text-xs text-[#86C7CF] hover:border-[#22D3EE]"
    >
      Show {next} more · {shown} of {total} shown
    </button>
  );
};

export const PostureGauge: React.FC<{
  score: number;
  grade: string;
  label: string;
  compact?: boolean;
}> = ({ score, grade, label, compact = false }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score || 0)));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const tone =
    clamped >= 85
      ? { stroke: '#34D399', text: 'text-[#34D399]' }
      : clamped >= 70
        ? { stroke: '#22D3EE', text: 'text-[#22D3EE]' }
        : clamped >= 55
          ? { stroke: '#86C7CF', text: 'text-[#86C7CF]' }
          : clamped >= 40
            ? { stroke: '#E8BF73', text: 'text-[#E8BF73]' }
            : { stroke: '#F07167', text: 'text-[#F07167]' };
  const size = compact ? 64 : 92;
  return (
    <div
      className="inline-flex items-center gap-3"
      role="img"
      aria-label={`Workspace posture score ${clamped} out of 100, grade ${grade}, ${label}`}
    >
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 84 84" className="w-full h-full -rotate-90">
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            stroke="#182326"
            strokeWidth="7"
          />
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            stroke={tone.stroke}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-display font-semibold leading-none ${tone.text} ${
              compact ? 'text-lg' : 'text-2xl'
            }`}
          >
            {clamped}
          </span>
          <span className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-[#A3B1AC]">
            Grade {grade}
          </span>
        </div>
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#A3B1AC]">
            Composite Posture
          </div>
          <div className={`text-sm font-display font-semibold ${tone.text}`}>
            {label}
          </div>
          <div className="mt-0.5 text-[11px] text-[#A3B1AC]">
            Weighted exposure, PathSpec, hygiene & telemetry
          </div>
        </div>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="rounded-lg border border-[#293638] bg-[#11191B] p-8 text-center">
    <p className="text-sm font-medium text-[#E9E7DF]">{title}</p>
    <p className="mt-1.5 text-xs text-[#A3B1AC] max-w-md mx-auto">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
