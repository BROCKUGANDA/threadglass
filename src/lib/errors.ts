/**
 * Customer-friendly error model shared by API calls, boundaries and toasts.
 *
 * Server routes answer with `{ error, code, details?, correlationId?, retryable? }`.
 * This module turns those envelopes, network failures and thrown exceptions
 * into consistent, actionable copy instead of raw provider text.
 */

export type ErrorAction = 'retry' | 'signin' | 'upgrade' | 'reload' | 'contact' | 'dismiss';

export interface FriendlyError {
  code: string;
  title: string;
  message: string;
  action: ErrorAction;
  retryable: boolean;
  correlationId?: string;
  status?: number;
  technical?: string;
}

export class AppError extends Error {
  code: string;
  status: number;
  retryable: boolean;
  correlationId?: string;
  friendly: FriendlyError;

  constructor(friendly: FriendlyError, technical?: string) {
    super(friendly.message);
    this.name = 'AppError';
    this.code = friendly.code;
    this.status = friendly.status ?? 0;
    this.retryable = friendly.retryable;
    this.correlationId = friendly.correlationId;
    this.friendly = friendly;
    if (technical) this.stack = `${this.name}: ${friendly.code} — ${technical}`;
  }
}

interface ErrorCopy {
  title: string;
  message: string;
  action: ErrorAction;
  retryable?: boolean;
}

const ERROR_COPY: Record<string, ErrorCopy> = {
  // Auth & sessions
  auth_required: {
    title: 'Sign in required',
    message: 'Sign in to your THREADGLASS account to continue.',
    action: 'signin',
  },
  auth_invalid: {
    title: 'Session expired',
    message: 'Your session has expired or is no longer valid. Sign in again to continue.',
    action: 'signin',
  },
  invalid_credentials: {
    title: 'Sign-in failed',
    message: 'That email and password combination did not match an account. Check your details and try again.',
    action: 'dismiss',
  },
  email_in_use: {
    title: 'Account already exists',
    message: 'An account already exists for this email. Sign in instead, or use a different email.',
    action: 'dismiss',
  },
  weak_password: {
    title: 'Password too short',
    message: 'Choose a password with at least 8 characters.',
    action: 'dismiss',
  },
  invalid_email: {
    title: 'Check your email address',
    message: 'Enter a valid work email address, for example you@company.com.',
    action: 'dismiss',
  },
  invalid_registration: {
    title: 'Check your details',
    message: 'Enter a valid email address and a password with at least 8 characters.',
    action: 'dismiss',
  },
  invalid_login: {
    title: 'Check your details',
    message: 'Enter the email address and password for your account.',
    action: 'dismiss',
  },
  too_many_attempts: {
    title: 'Too many attempts',
    message: 'Too many failed sign-in attempts for this account. Wait a few minutes and try again, or reset your password.',
    action: 'dismiss',
  },
  session_expired: {
    title: 'Session expired',
    message: 'Your session has ended. Sign in again to continue where you left off.',
    action: 'signin',
  },
  email_unverified: {
    title: 'Email verification required',
    message: 'Verify your email address before performing this action.',
    action: 'contact',
  },
  insufficient_privilege: {
    title: 'Permission needed',
    message: 'Your current role does not allow this action. Ask a workspace owner or administrator for access.',
    action: 'contact',
  },
  tenant_membership_required: {
    title: 'Workspace access needed',
    message: 'You are not an active member of this workspace. Ask the workspace owner to invite you.',
    action: 'contact',
  },
  tenant_admin_required: {
    title: 'Owner or CISO role required',
    message: 'Only a workspace owner or CISO can perform this action.',
    action: 'contact',
  },
  billing_admin_required: {
    title: 'Workspace owner required',
    message: 'Only the workspace owner can manage billing, invoices and subscription changes.',
    action: 'contact',
  },
  membership_unavailable: {
    title: 'Workspace check unavailable',
    message: 'We could not verify your workspace membership right now. Please try again shortly.',
    action: 'retry',
    retryable: true,
  },
  // Plans & billing
  plan_feature_unavailable: {
    title: 'Upgrade required',
    message: 'This feature is available on a higher plan. View plans to unlock it for this workspace.',
    action: 'upgrade',
  },
  plan_limit_reached: {
    title: 'Plan limit reached',
    message: 'This workspace has reached a limit on its current plan. Upgrade to raise the limit or remove unused items.',
    action: 'upgrade',
  },
  trial_already_used: {
    title: 'Trial already used',
    message: 'The free trial has already been used on this workspace. Choose a paid plan to continue.',
    action: 'upgrade',
  },
  subscription_active: {
    title: 'Subscription already active',
    message: 'A paid plan or active trial already applies to this workspace.',
    action: 'dismiss',
  },
  subscription_missing: {
    title: 'No active subscription',
    message: 'There is no active paid plan or trial to change. Choose a plan to get started.',
    action: 'upgrade',
  },
  billing_not_configured: {
    title: 'Payments unavailable',
    message: 'Online payments are not configured on this deployment yet. Contact support to activate a plan.',
    action: 'contact',
  },
  billing_email_required: {
    title: 'Billing email required',
    message: 'Add a billing email address before starting checkout.',
    action: 'dismiss',
  },
  transaction_not_found: {
    title: 'Payment not found',
    message: 'We could not find that payment for this workspace. Start checkout again or contact support.',
    action: 'contact',
  },
  paystack_unreachable: {
    title: 'Payment provider unreachable',
    message: 'The payment provider could not be reached. Check your connection and try again.',
    action: 'retry',
    retryable: true,
  },
  // Workspaces & invites
  invalid_tenant: {
    title: 'Invalid workspace',
    message: 'That workspace reference is not valid. Refresh the page and try again.',
    action: 'reload',
  },
  tenant_not_found: {
    title: 'Workspace not found',
    message: 'That workspace no longer exists or you no longer have access to it.',
    action: 'reload',
  },
  invite_not_found: {
    title: 'Invitation not found',
    message: 'This invitation link is not valid. Ask the workspace owner for a new invite.',
    action: 'contact',
  },
  invite_not_pending: {
    title: 'Invitation already handled',
    message: 'This invitation has already been accepted or revoked.',
    action: 'dismiss',
  },
  invite_expired: {
    title: 'Invitation expired',
    message: 'This invitation has expired. Ask the workspace owner to send a new one.',
    action: 'contact',
  },
  invite_email_mismatch: {
    title: 'Wrong account for this invite',
    message: 'This invitation was sent to a different email address. Sign in with that email to accept it.',
    action: 'signin',
  },
  remediation_not_found: {
    title: 'Remediation not found',
    message: 'That remediation record no longer exists. Refresh the workspace to see the latest state.',
    action: 'reload',
  },
  // Validation & requests
  invalid_payload: {
    title: 'Check your input',
    message: 'Some of the information provided is not valid. Review the form and try again.',
    action: 'dismiss',
  },
  bad_request: {
    title: 'Invalid request',
    message: 'The request could not be processed. Check your input and try again.',
    action: 'dismiss',
  },
  payload_too_large: {
    title: 'File too large',
    message: 'That request is larger than the allowed limit. Reduce its size and try again.',
    action: 'dismiss',
  },
  rate_limited: {
    title: 'Too many requests',
    message: 'You have made too many requests in a short time. Wait a moment and try again.',
    action: 'retry',
    retryable: true,
  },
  origin_not_allowed: {
    title: 'Request blocked',
    message: 'This request came from an unrecognised origin and was blocked for your security.',
    action: 'reload',
  },
  route_not_found: {
    title: 'Not available',
    message: 'That action is not available on this server version. Refresh the page and try again.',
    action: 'reload',
  },
  unauthorized: {
    title: 'Sign in required',
    message: 'Sign in to your account to continue.',
    action: 'signin',
  },
  forbidden: {
    title: 'Access denied',
    message: 'You do not have permission to perform this action.',
    action: 'contact',
  },
  not_found: {
    title: 'Not found',
    message: 'The requested item could not be found. It may have been moved or removed.',
    action: 'reload',
  },
  storage_unavailable: {
    title: 'Storage unavailable',
    message: 'Workspace storage is temporarily unavailable. Try again in a moment.',
    action: 'retry',
    retryable: true,
  },
  service_unavailable: {
    title: 'Service temporarily unavailable',
    message: 'THREADGLASS is having trouble completing that request. Try again shortly.',
    action: 'retry',
    retryable: true,
  },
  internal_error: {
    title: 'Something went wrong',
    message: 'We hit an unexpected problem while processing that request. Try again, and contact support if it continues.',
    action: 'retry',
    retryable: true,
  },
  // Client-side failures
  network_error: {
    title: 'Connection problem',
    message: 'Could not reach THREADGLASS. Check your internet connection and try again.',
    action: 'retry',
    retryable: true,
  },
  timeout: {
    title: 'Request timed out',
    message: 'The request took too long to complete. Check your connection and try again.',
    action: 'retry',
    retryable: true,
  },
  offline: {
    title: 'You are offline',
    message: 'You appear to be offline. Reconnect to sync changes with the cloud.',
    action: 'retry',
    retryable: true,
  },
  aborted: {
    title: 'Request cancelled',
    message: 'The request was cancelled before it finished.',
    action: 'retry',
  },
  chunk_load_error: {
    title: 'New version available',
    message: 'THREADGLASS was updated while this page was open. Reload to load the latest version.',
    action: 'reload',
  },
  render_error: {
    title: 'This section could not be displayed',
    message: 'Something unexpected interrupted this view. Try again, or reload the workspace if the problem continues.',
    action: 'retry',
  },
};

const FALLBACK_COPY: ErrorCopy = {
  title: 'Something went wrong',
  message: 'This action could not be completed. Please try again.',
  action: 'retry',
  retryable: true,
};

function copyForCode(code: string | undefined): ErrorCopy | null {
  if (!code) return null;
  return ERROR_COPY[code] ?? null;
}

export function isChunkLoadError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String((error as { message?: unknown })?.message ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk [\w-]+ failed|error loading dynamically imported module|ChunkLoadError/i.test(
    text,
  );
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === 'AbortError') ||
    (error as { code?: string })?.code === 'ABORT_ERR'
  );
}

export function isTimeoutError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === 'TimeoutError') ||
    (error as { code?: string })?.code === 'ETIMEDOUT' ||
    /timed? ?out/i.test(String((error as { message?: unknown })?.message ?? ''))
  );
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
  status?: unknown;
  correlationId?: unknown;
  retryable?: unknown;
  friendly?: FriendlyError;
}

/**
 * Convert anything thrown into a FriendlyError. Preserves specific copy for
 * known error codes while making sure raw stack traces / provider text never
 * reach the customer.
 */
export function toFriendlyError(error: unknown, fallbackCode = 'render_error'): FriendlyError {
  if (error instanceof AppError) return error.friendly;

  const err = (error && typeof error === 'object' ? error : {}) as ErrorLike;
  if (err.friendly && typeof err.friendly.message === 'string') return err.friendly;

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : typeof err.message === 'string'
          ? err.message
          : '';

  const correlationId =
    typeof err.correlationId === 'string' ? err.correlationId : undefined;
  const status = typeof err.status === 'number' ? err.status : undefined;
  const code = typeof err.code === 'string' ? err.code : undefined;

  if (isChunkLoadError(error)) {
    return {
      ...ERROR_COPY.chunk_load_error,
      code: 'chunk_load_error',
      retryable: false,
      correlationId,
      status,
      technical: rawMessage,
    } as FriendlyError;
  }

  const mapped = copyForCode(code) ?? copyForCode(fallbackCode) ?? FALLBACK_COPY;
  let message = mapped.message;
  // For codes whose server message adds useful specifics (plan limits, feature
  // names), prefer the server's short, already customer-facing message.
  const specificCodes = new Set([
    'plan_feature_unavailable',
    'plan_limit_reached',
    'invalid_credentials',
    'email_in_use',
    'invite_expired',
    'tenant_not_found',
    'remediation_not_found',
  ]);
  if (
    code &&
    specificCodes.has(code) &&
    rawMessage &&
    rawMessage.length <= 300 &&
    !/^\s*[{[]/.test(rawMessage) &&
    !/Firebase|Firestore|firestore|stack|Error:/i.test(rawMessage)
  ) {
    message = rawMessage;
  }

  return {
    code: code ?? fallbackCode,
    title: mapped.title,
    message,
    action: mapped.action,
    retryable: mapped.retryable === true,
    correlationId,
    status,
    technical: rawMessage || undefined,
  };
}

export function friendlyErrorMessage(err: unknown, fallback?: string): string {
  const friendly = toFriendlyError(err);
  if (friendly.code === 'render_error' && fallback) return fallback;
  return friendly.message;
}

export function errorActionLabel(action: ErrorAction): string {
  switch (action) {
    case 'retry':
      return 'Try again';
    case 'signin':
      return 'Sign in';
    case 'upgrade':
      return 'View plans';
    case 'reload':
      return 'Reload';
    case 'contact':
      return 'Contact support';
    default:
      return 'Dismiss';
  }
}
