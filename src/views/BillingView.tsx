import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShowMoreRows } from '../components/ui';
import { CardSkeleton, Skeleton, TableSkeleton } from '../components/AsyncBoundary';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  GitBranch,
  Loader2,
  Lock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { NORTHSTAR_WORKSPACE } from '../engine/seed';
import {
  BILLING_CATALOG,
  BILLING_PLAN_ORDER,
  PAYSTACK_CURRENCIES,
  billingStatusTone,
  computeQuote,
  evaluatePlanUsage,
  formatCurrencyMinor,
  formatUsd,
  type BillingInterval,
  type BillingStatus,
  type PaystackCurrency,
  type PlanUsageEvaluation,
} from '../engine/billing';
import type { TenantPlan } from '../engine/plans';
import {
  cancelBillingSubscription,
  createBillingCheckout,
  getBillingSummary,
  reportBillingUsage,
  resumeBillingSubscription,
  startBillingTrial,
  verifyBillingPayment,
  type BillingSummaryResponse,
  type PaystackCheckoutResponse,
} from '../lib/billingApi';

const STATUS_LABELS: Record<BillingStatus, string> = {
  none: 'No subscription',
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  canceled: 'Canceled',
  unpaid: 'Unpaid',
  incomplete: 'Incomplete',
  incomplete_expired: 'Expired',
  paused: 'Paused',
};

const STATUS_STYLES: Record<ReturnType<typeof billingStatusTone>, string> = {
  neutral: 'border-[#293638] bg-[#0B1012] text-[#A3B1AC]',
  success: 'border-[#BCE4D3]/40 bg-[#BCE4D3]/10 text-[#BCE4D3]',
  warning: 'border-[#E99A65]/50 bg-[#E99A65]/10 text-[#E99A65]',
  danger: 'border-[#EF7B7B]/50 bg-[#EF7B7B]/10 text-[#F3A6A6]',
};

const USAGE_BAR_STYLES: Record<'ok' | 'warning' | 'exceeded', string> = {
  ok: 'bg-[#86C7CF]',
  warning: 'bg-[#E99A65]',
  exceeded: 'bg-[#EF7B7B]',
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function daysUntil(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.ceil((ms - Date.now()) / 86400_000);
}

export const BillingView: React.FC = () => {
  const { activeTenant, user, showToast, nodes, rules, syncTenantPlan } = useWorkspace();
  const [summary, setSummary] = useState<BillingSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('month');
  const [currency, setCurrency] = useState<PaystackCurrency>('USD');
  const [busy, setBusy] = useState<string | null>(null);
  const [returnBanner, setReturnBanner] = useState<string | null>(null);
  const [billingShow, setBillingShow] = useState(25);
  const verifiedRef = useRef<string | null>(null);
  // Guards against a slow summary request from tenant A resolving after the
  // user switched to tenant B and overwriting the screen with A's data.
  const summarySeq = useRef(0);

  const isLocalTenant =
    activeTenant.id === NORTHSTAR_WORKSPACE.id ||
    activeTenant.id.startsWith('local-') ||
    activeTenant.id.startsWith('wiz-');

  const loadSummary = useCallback(
    async (silent = false) => {
      const tenantId = activeTenant.id;
      if (!user || isLocalTenant) {
        summarySeq.current += 1;
        setSummary(null);
        setLoading(false);
        setError(null);
        return;
      }
      const seq = ++summarySeq.current;
      if (!silent) setLoading(true);
      try {
        const next = await getBillingSummary(tenantId);
        if (seq !== summarySeq.current) return; // stale tenant response
        setSummary(next);
        setError(null);
        if (next.billing.interval) setBillingInterval(next.billing.interval);
        // Keep client-side feature gates aligned with the server's effective plan
        // (trials, expiry, webhook-driven changes).
        if (next.plan !== activeTenant.plan) syncTenantPlan(next.plan);
      } catch (err) {
        if (seq !== summarySeq.current) return;
        const message = err instanceof Error ? err.message : 'Unable to load billing summary.';
        if (!silent) setError(message);
      } finally {
        if (seq === summarySeq.current && !silent) setLoading(false);
      }
    },
    [activeTenant.id, activeTenant.plan, isLocalTenant, syncTenantPlan, user],
  );

  useEffect(() => {
    void loadSummary(false);
  }, [loadSummary]);

  useEffect(() => {
    if (!user || isLocalTenant) return undefined;
    if (typeof window === 'undefined') return undefined;
    let timer: number | undefined;
    let cancelled = false;
    const tenantId = activeTenant.id;
    const params = new URLSearchParams(window.location.search);
    const billingParam = params.get('billing');
    const reference = params.get('reference');

    // Remove one-time Paystack return params once handled so remounts and
    // in-app navigation cannot re-trigger verification.
    const clearReturnParams = () => {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('billing');
        url.searchParams.delete('reference');
        window.history.replaceState({}, '', url.toString());
      } catch {
        // ignore history restrictions
      }
    };

    if (billingParam === 'success' && reference) {
      const verifyKey = `${tenantId}:${reference}`;
      if (verifiedRef.current === verifyKey) return undefined;
      verifiedRef.current = verifyKey;
      setReturnBanner('Verifying your Paystack payment…');
      void verifyBillingPayment({ tenantId, reference })
        .then((result) => {
          if (cancelled) return;
          if (result.activated) {
            setReturnBanner(
              result.alreadyProcessed
                ? 'Paystack payment already confirmed. Your plan is active.'
                : `Paystack payment confirmed. Your workspace is now on ${BILLING_CATALOG[result.plan ?? activeTenant.plan].name}.`,
            );
          } else if (result.status === 'failed') {
            setReturnBanner('Paystack reported that the payment failed. No plan change was made.');
          } else if (result.status === 'abandoned') {
            setReturnBanner('The Paystack checkout was abandoned. No payment was taken.');
          } else {
            setReturnBanner('Payment is still pending with Paystack. This page will refresh shortly.');
            timer = window.setTimeout(() => void loadSummary(true), 3000);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setReturnBanner(
            err instanceof Error
              ? `Payment verification pending: ${err.message}`
              : 'Payment verification is pending.',
          );
        })
        .finally(() => {
          clearReturnParams();
          if (!cancelled) void loadSummary(true);
        });
      return () => {
        cancelled = true;
        if (timer) window.clearTimeout(timer);
      };
    }
    if (billingParam === 'success') {
      setReturnBanner('Paystack checkout completed. Confirming your subscription…');
      timer = window.setTimeout(() => void loadSummary(true), 2000);
      const cleanup = () => {
        if (timer) window.clearTimeout(timer);
      };
      // Clear the bare success flag after scheduling the summary refresh.
      window.setTimeout(clearReturnParams, 0);
      return cleanup;
    }
    if (billingParam === 'canceled') {
      setReturnBanner('Paystack checkout was canceled. No payment was taken.');
      clearReturnParams();
    }
    return undefined;
  }, [activeTenant.id, activeTenant.plan, isLocalTenant, loadSummary, user]);

  useEffect(() => {
    if (!user || isLocalTenant || !summary?.tenantId) return;
    const timer = window.setTimeout(() => {
      reportBillingUsage(activeTenant.id, {
        identities: nodes.length,
        rules: rules.length,
      })
        .then((result) => {
          setSummary((prev) =>
            prev
              ? { ...prev, usage: result.usage, evaluation: result.evaluation }
              : prev,
          );
        })
        .catch(() => undefined);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [activeTenant.id, isLocalTenant, nodes.length, rules.length, summary?.tenantId, user]);

  const localEvaluation: PlanUsageEvaluation = useMemo(
    () =>
      evaluatePlanUsage(activeTenant.plan, {
        identities: nodes.length,
        rules: rules.length,
        members: 1,
        tenants: 1,
      }),
    [activeTenant.plan, nodes.length, rules.length],
  );

  const effectivePlan: TenantPlan = summary?.plan ?? activeTenant.plan;
  const storedPlan: TenantPlan = summary?.storedPlan ?? activeTenant.plan;
  const evaluation = summary?.evaluation ?? localEvaluation;
  const planLimits = BILLING_CATALOG[effectivePlan].limits;
  const billing = summary?.billing;
  const status: BillingStatus = billing?.status ?? 'none';
  const statusTone = billingStatusTone(status);
  const canManageBilling = Boolean(summary?.canManageBilling);
  const paystackConfigured = summary?.paystack.configured ?? false;
  const paystackMode = summary?.paystack.mode ?? 'unconfigured';
  const paystackWebhookConfigured = summary?.paystack.webhookConfigured ?? false;
  const trialAvailable = Boolean(summary?.trialAvailable);
  const trialDays =
    BILLING_CATALOG[effectivePlan]?.trialDays ?? summary?.trialDays ?? BILLING_CATALOG.professional.trialDays;
  const firstPaidPlan: TenantPlan =
    BILLING_PLAN_ORDER.find((p) => BILLING_CATALOG[p].paid) ?? 'professional';
  const paidTrialDays = BILLING_CATALOG[firstPaidPlan].trialDays;
  const periodEndMs = billing?.currentPeriodEnd ? Date.parse(billing.currentPeriodEnd) : NaN;
  const activePaid =
    billing?.provider === 'paystack' &&
    ['active', 'past_due'].includes(status) &&
    Number.isFinite(periodEndMs) &&
    periodEndMs > Date.now();
  const activeTrial =
    billing?.provider === 'trial' &&
    status === 'trialing' &&
    Number.isFinite(periodEndMs) &&
    periodEndMs > Date.now();
  const hasActiveAccess = activePaid || activeTrial;
  const planIndex = BILLING_PLAN_ORDER.indexOf(effectivePlan);
  const annualToggleSavingsPct = computeQuote(effectivePlan, 'year', 0, currency).annualSavingsPercent;
  const annualToggleLabel =
    annualToggleSavingsPct > 0 ? `Annual · save ${annualToggleSavingsPct}%` : 'Annual';
  const periodDaysLeft = daysUntil(billing?.currentPeriodEnd);
  const trialDaysLeft = daysUntil(billing?.trialEndsAt);

  const runAction = async (
    label: string,
    action: () => Promise<void>,
    fallbackMessage: string,
  ) => {
    if (!user) {
      showToast('error', 'Sign in to manage workspace billing.');
      return;
    }
    if (!canManageBilling) {
      showToast('error', 'Workspace owner membership is required to manage billing.');
      return;
    }
    setBusy(label);
    try {
      await action();
    } catch (err) {
      const message = err instanceof Error ? err.message : fallbackMessage;
      showToast('error', message);
    } finally {
      setBusy(null);
    }
  };

  const beginCheckout = (target: Exclude<TenantPlan, 'foundation'>) => {
    if (!summary || !canManageBilling) {
      showToast('error', 'Sign in with a cloud workspace owner account to pay with Paystack.');
      return;
    }
    if (!paystackConfigured) {
      showToast(
        'info',
        `Paystack billing is not configured on this deployment (${paystackMode}). Set PAYSTACK_SECRET_KEY and PAYSTACK_WEBHOOK_SECRET or contact AI AZIMARA.`,
      );
      return;
    }
    void runAction(
      `pay-${target}`,
      async () => {
        const result: PaystackCheckoutResponse = await createBillingCheckout({
          tenantId: activeTenant.id,
          plan: target,
          interval: billingInterval,
          currency,
          email: user?.email ?? undefined,
        });
        if (result.url) {
          window.location.assign(result.url);
          return;
        }
        showToast('error', 'Paystack did not return a checkout URL.');
      },
      'Could not initialize Paystack checkout.',
    );
  };

  const beginTrial = (target: Exclude<TenantPlan, 'foundation'>) => {
    if (!summary || !canManageBilling) {
      showToast('error', 'Sign in with a cloud workspace owner account to start a trial.');
      return;
    }
    void runAction(
      `trial-${target}`,
      async () => {
        const result = await startBillingTrial({
          tenantId: activeTenant.id,
          plan: target,
          interval: billingInterval,
        });
        showToast(
          'success',
          `${BILLING_CATALOG[target].trialDays}-day trial started. Access ends ${formatDate(result.trialEndsAt)}.`,
        );
        await loadSummary(true);
      },
      'Could not start the trial.',
    );
  };

  const handleSelectPlan = (target: TenantPlan) => {
    if (!summary || !canManageBilling) {
      showToast('error', 'Sign in with a cloud workspace owner account to change plans.');
      return;
    }
    if (target === effectivePlan) return;
    if (target === 'foundation') {
      const confirmed =
        typeof window === 'undefined' ||
        window.confirm(
          'Downgrade this workspace to Foundation? Paid features (AI Analyst, higher limits) end at the close of the current period, or immediately if you choose an immediate cancel in support.',
        );
      if (!confirmed) return;
      void runAction(
        'downgrade',
        async () => {
          await cancelBillingSubscription(activeTenant.id, false);
          showToast('success', 'Downgrade scheduled. Paid features remain until the period ends.');
          await loadSummary(true);
        },
        'Could not downgrade the workspace plan.',
      );
      return;
    }
    beginCheckout(target);
  };

  const toggleCancelAtPeriodEnd = () => {
    if (!summary) return;
    if (billing?.cancelAtPeriodEnd) {
      void runAction(
        'resume',
        async () => {
          await resumeBillingSubscription(activeTenant.id);
          showToast('success', 'Subscription renewal resumed.');
          await loadSummary(true);
        },
        'Could not resume the subscription.',
      );
      return;
    }
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(
        'Cancel the renewal of this workspace subscription? Paid access continues until the end of the current billing period.',
      );
    if (!confirmed) return;
    void runAction(
      'cancel',
      async () => {
        await cancelBillingSubscription(activeTenant.id, false);
        showToast('success', 'Subscription cancellation scheduled for period end.');
        await loadSummary(true);
      },
      'Could not cancel the subscription.',
    );
  };

  const usageRows = [
    { key: 'identities', label: 'Identities & resources', icon: Zap },
    { key: 'rules', label: 'PathSpec invariants', icon: ShieldCheck },
    { key: 'members', label: 'Workspace members', icon: Building2 },
    { key: 'tenants', label: 'Workspaces', icon: Wallet },
  ] as const;

  const invoices = summary?.invoices ?? [];
  const events = summary?.events ?? [];
  const currencies = summary?.currencies ?? Object.values(PAYSTACK_CURRENCIES);

  // First cloud load: show a themed skeleton instead of the final-looking
  // "no subscription" empty state while the summary request is in flight.
  if (loading && !summary && !error && user && !isLocalTenant) {
    return (
      <div className="space-y-6 max-w-6xl mx-auto pb-16" aria-busy="true" aria-label="Loading billing">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-7 w-64" />
            <Skeleton className="h-3 w-96 max-w-full" />
          </div>
          <Skeleton className="h-9 w-32 rounded-md" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <CardSkeleton key={index} lines={2} />
          ))}
        </div>
        <div className="grid lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 space-y-4">
            <TableSkeleton rows={5} columns={5} />
          </div>
          <div className="lg:col-span-2">
            <CardSkeleton lines={6} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#E99A65]">
            Commercialization · Paystack
          </div>
          <h1 className="text-2xl font-display font-semibold text-[#E9E7DF]">Billing &amp; Plan</h1>
          <p className="text-xs text-[#A3B1AC] leading-relaxed max-w-2xl">
            Manage your workspace plan, Paystack payments, entitlements, usage limits, invoices and
            subscription lifecycle. Plan changes are enforced server-side and recorded in the billing event
            ledger.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary(false)}
          disabled={loading || !user || isLocalTenant}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#293638] text-xs text-[#E9E7DF] hover:border-[#86C7CF]/60 disabled:opacity-40 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh billing
        </button>
      </div>

      {returnBanner && (
        <div className="rounded-lg border border-[#86C7CF]/40 bg-[#86C7CF]/10 px-4 py-3 text-xs text-[#D7EEF2] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#86C7CF] shrink-0 mt-0.5" />
          <span>{returnBanner}</span>
        </div>
      )}

      {!user && (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Lock className="w-4 h-4 text-[#E99A65] shrink-0 mt-0.5" />
            <div className="text-xs text-[#A3B1AC] leading-relaxed">
              Sign in and select a cloud workspace to manage billing, Paystack checkout, invoices and plan
              changes. The synthetic NORTHSTAR workspace is a local demonstration and cannot be billed.
            </div>
          </div>
        </div>
      )}

      {user && isLocalTenant && (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex items-start gap-3">
          <Lock className="w-4 h-4 text-[#86C7CF] shrink-0 mt-0.5" />
          <div className="text-xs text-[#A3B1AC] leading-relaxed">
            This is the local synthetic workspace ({activeTenant.name}). Billing actions are available on cloud
            workspaces created from the Setup Wizard or Administration page.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#EF7B7B]/40 bg-[#EF7B7B]/10 p-4 text-xs text-[#F3A6A6] flex items-start gap-2">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {summary && !paystackConfigured && (
        <div className="rounded-xl border border-[#E99A65]/40 bg-[#E99A65]/10 p-4 text-xs text-[#F5D3B8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-[#E99A65] shrink-0 mt-0.5" />
            <span>
              Paystack is not configured on this deployment yet.{' '}
              {trialDays > 0
                ? `Plan entitlements and the ${trialDays}-day trial are still enforced; contact AI AZIMARA to activate live Paystack checkout.`
                : 'Plan entitlements are still enforced; contact AI AZIMARA to activate live Paystack checkout.'}
            </span>
          </div>
          <a
            href="https://aiazimara.com/contact/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#E99A65]/50 text-[#E9E7DF] hover:bg-[#E99A65]/10 shrink-0"
          >
            Contact sales <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      {summary && paystackConfigured && !paystackWebhookConfigured && (
        <div className="rounded-xl border border-[#E99A65]/40 bg-[#E99A65]/10 p-4 text-xs text-[#F5D3B8] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#E99A65] shrink-0 mt-0.5" />
          <span>
            Paystack checkout is configured, but PAYSTACK_WEBHOOK_SECRET is missing. Payment confirmation falls
            back to on-return verification; configure the webhook for reliable renewal and failure events.
          </span>
        </div>
      )}

      {summary && storedPlan !== effectivePlan && (
        <div className="rounded-xl border border-[#EF7B7B]/40 bg-[#EF7B7B]/10 p-4 text-xs text-[#F3A6A6] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Billing status ({STATUS_LABELS[status]}) is not entitled to {BILLING_CATALOG[storedPlan].name}. The
            effective plan is {BILLING_CATALOG[effectivePlan].name} until payment is resolved.
          </span>
        </div>
      )}

      {/* Current plan + usage */}
      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4 min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#A3B1AC]">
                Current workspace plan
              </div>
              <div className="text-xl font-display font-semibold text-[#E9E7DF] mt-1">
                {BILLING_CATALOG[effectivePlan].name}
              </div>
              <div className="text-[11px] text-[#A3B1AC] mt-0.5 break-words">{activeTenant.name}</div>
            </div>
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-mono uppercase shrink-0 ${STATUS_STYLES[statusTone]}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {STATUS_LABELS[status]}
            </span>
          </div>

          <div className="space-y-2 text-xs text-[#A3B1AC]">
            <div className="flex items-center justify-between gap-3">
              <span>Payment provider</span>
              <span className="text-[#E9E7DF]">
                Paystack {summary ? `(${paystackMode})` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Billing interval</span>
              <span className="text-[#E9E7DF]">
                {billing?.interval ? (billing.interval === 'year' ? 'Annual' : 'Monthly') : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>
                {billing?.cancelAtPeriodEnd ? 'Access ends' : status === 'trialing' ? 'Trial ends' : 'Period end'}
              </span>
              <span className="text-[#E9E7DF] flex items-center gap-1.5">
                <Calendar className="w-3 h-3 text-[#A3B1AC]" />
                {formatDate(status === 'trialing' ? billing?.trialEndsAt : billing?.currentPeriodEnd)}
                {periodDaysLeft !== null && status !== 'trialing' && periodDaysLeft >= 0 && (
                  <span className="text-[#A3B1AC]">({periodDaysLeft}d)</span>
                )}
                {trialDaysLeft !== null && status === 'trialing' && trialDaysLeft >= 0 && (
                  <span className="text-[#A3B1AC]">({trialDaysLeft}d left)</span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Payment method</span>
              <span className="text-[#E9E7DF] truncate max-w-[190px]" title={billing?.paymentMethod?.bank ?? undefined}>
                {billing?.paymentMethod
                  ? `${billing.paymentMethod.brand.toUpperCase()} ···· ${billing.paymentMethod.last4}${billing.paymentMethod.bank ? ` · ${billing.paymentMethod.bank}` : ''}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Billing contact</span>
              <span className="text-[#E9E7DF] truncate max-w-[190px]" title={billing?.billingEmail ?? undefined}>
                {billing?.billingEmail ?? '—'}
              </span>
            </div>
            {billing?.paystackCustomerCode && (
              <div className="flex items-center justify-between gap-3">
                <span>Paystack customer</span>
                <span className="font-mono text-[11px] text-[#E9E7DF] truncate max-w-[170px]">
                  {billing.paystackCustomerCode}
                </span>
              </div>
            )}
          </div>

          {billing?.cancelAtPeriodEnd && (
            <div className="rounded-lg border border-[#E99A65]/40 bg-[#E99A65]/10 p-3 text-[11px] text-[#F5D3B8] leading-relaxed">
              Cancellation is scheduled. Paid access remains active until {formatDate(billing.currentPeriodEnd)}.
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {summary && effectivePlan !== 'foundation' && (
              <button
                type="button"
                onClick={() => beginCheckout(effectivePlan as Exclude<TenantPlan, 'foundation'>)}
                disabled={busy !== null || !canManageBilling || !paystackConfigured}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40"
              >
                {busy?.startsWith('pay-') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                {activeTrial ? 'Convert with Paystack' : 'Renew with Paystack'}
              </button>
            )}
            {summary && effectivePlan !== 'foundation' && (
              <button
                type="button"
                onClick={toggleCancelAtPeriodEnd}
                disabled={busy !== null || !canManageBilling}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] text-xs text-[#E9E7DF] hover:border-[#86C7CF]/60 disabled:opacity-40"
              >
                {busy === 'resume' || busy === 'cancel' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : billing?.cancelAtPeriodEnd ? (
                  <RefreshCw className="w-3.5 h-3.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" />
                )}
                {billing?.cancelAtPeriodEnd ? 'Resume renewal' : 'Cancel renewal'}
              </button>
            )}
            {summary && !canManageBilling && (
              <div className="inline-flex items-center gap-1.5 text-[11px] text-[#A3B1AC]">
                <Lock className="w-3.5 h-3.5" />
                Only the workspace owner can change billing.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-3 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#A3B1AC]">
                Plan usage &amp; entitlements
              </div>
              <div className="text-sm font-semibold text-[#E9E7DF] mt-1">
                {BILLING_CATALOG[effectivePlan].name} limits
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-mono uppercase shrink-0 ${
                evaluation.overallState === 'exceeded'
                  ? STATUS_STYLES.danger
                  : evaluation.overallState === 'warning'
                    ? STATUS_STYLES.warning
                    : STATUS_STYLES.success
              }`}
            >
              {evaluation.overallState === 'exceeded'
                ? 'Limit exceeded'
                : evaluation.overallState === 'warning'
                  ? 'Near limit'
                  : 'Within limits'}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {usageRows.map((row) => {
              const check = evaluation.checks.find((c) => c.key === row.key);
              const Icon = row.icon;
              if (!check) return null;
              return (
                <div key={row.key} className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 text-[#E9E7DF] min-w-0">
                      <Icon className="w-3.5 h-3.5 text-[#86C7CF] shrink-0" />
                      <span className="truncate">{row.label}</span>
                    </span>
                    <span className="font-mono text-[11px] text-[#A3B1AC] shrink-0">
                      {check.used.toLocaleString()} / {check.limit.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 rounded bg-[#182326] overflow-hidden mt-2.5">
                    <div
                      className={`h-full ${USAGE_BAR_STYLES[check.state]} transition-all`}
                      style={{ width: `${check.percent}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[#A3B1AC] mt-1.5">
                    {check.state === 'exceeded'
                      ? 'Limit exceeded — upgrade or reduce usage.'
                      : check.state === 'warning'
                        ? 'Approaching plan limit.'
                        : `${check.percent}% of plan allowance`}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {[
              {
                key: 'aiAnalyst',
                label: 'AI Security Analyst',
                Icon: Sparkles,
                available: evaluation.aiAnalystAvailable,
              },
              {
                key: 'counterfactualLab',
                label: 'Counterfactual Exposure Lab',
                Icon: GitBranch,
                available: planLimits.counterfactualLab,
              },
              {
                key: 'remediationStudio',
                label: 'Remediation Studio',
                Icon: Wrench,
                available: planLimits.remediationStudio,
              },
              {
                key: 'evidenceVault',
                label: 'Evidence Vault',
                Icon: Lock,
                available: planLimits.evidenceVault,
              },
            ].map(({ key, label, Icon, available }) => (
              <div
                key={key}
                className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 text-xs text-[#E9E7DF] min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${available ? 'text-[#E99A65]' : 'text-[#A3B1AC]'}`} />
                  <span className="truncate">{label}</span>
                </div>
                <span
                  className={`text-[10px] font-mono uppercase px-2 py-1 rounded border shrink-0 ${
                    available ? STATUS_STYLES.success : STATUS_STYLES.neutral
                  }`}
                >
                  {available ? 'Available' : 'Professional+'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Plan catalog */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-semibold text-[#E9E7DF]">Plans</h2>
            <p className="text-xs text-[#A3B1AC] mt-1">
              Upgrade, downgrade or select billing currency. Paid plans are settled through Paystack; first-time
              workspaces can start a {paidTrialDays}-day trial.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as PaystackCurrency)}
              aria-label="Settlement currency"
              className="px-2.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[11px] text-[#E9E7DF]"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.label}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-md border border-[#293638] bg-[#0B1012] p-1">
              {(['month', 'year'] as BillingInterval[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setBillingInterval(option)}
                  className={`px-3 py-1.5 rounded text-[11px] font-medium transition-colors ${
                    billingInterval === option ? 'bg-[#182326] text-[#E9E7DF]' : 'text-[#A3B1AC] hover:text-[#E9E7DF]'
                  }`}
                >
                  {option === 'month' ? 'Monthly' : annualToggleLabel}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {BILLING_PLAN_ORDER.map((plan) => {
            const definition = BILLING_CATALOG[plan];
            const quote = computeQuote(plan, billingInterval, 0, currency);
            const current = plan === effectivePlan;
            const higher = BILLING_PLAN_ORDER.indexOf(plan) > planIndex;
            const isPaid = plan !== 'foundation';
            const canTrialThis = isPaid && trialAvailable && !current;
            const ctaLabel = current
              ? 'Current plan'
              : plan === 'foundation'
                ? 'Downgrade to Foundation'
                : canTrialThis
                  ? `Start ${definition.trialDays}-day trial`
                  : hasActiveAccess
                    ? higher || storedPlan !== plan
                      ? `Switch to ${definition.name} with Paystack`
                      : `Renew ${definition.name} with Paystack`
                    : `Pay with Paystack`;
            const disabledReason = current
              ? 'Current plan'
              : !user || isLocalTenant
                ? 'Sign in with a cloud workspace to change plans'
                : !summary
                  ? 'Loading billing state'
                  : !canManageBilling
                    ? 'Owner membership required'
                    : isPaid && !canTrialThis && !paystackConfigured
                      ? 'Paystack checkout not configured'
                      : null;
            return (
              <div
                key={plan}
                className={`rounded-xl border p-5 flex flex-col gap-4 min-w-0 ${
                  current
                    ? 'border-[#E99A65]/70 bg-[#182326]'
                    : plan === 'professional'
                      ? 'border-[#86C7CF]/40 bg-[#11191B]'
                      : 'border-[#293638] bg-[#11191B]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-display font-semibold text-[#E9E7DF]">{definition.name}</h3>
                    <div className="text-[11px] font-mono text-[#E99A65] mt-0.5">{definition.badge}</div>
                  </div>
                  {current && (
                    <span className="text-[10px] font-mono uppercase px-2 py-1 rounded border border-[#E99A65]/50 bg-[#E99A65]/10 text-[#E99A65] shrink-0">
                      Current
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-2xl font-display font-semibold text-[#E9E7DF]">
                      {definition.paid ? formatCurrencyMinor(quote.totalMinor, currency) : formatUsd(0)}
                    </span>
                    {definition.paid && (
                      <span className="text-xs text-[#A3B1AC]">/{billingInterval === 'year' ? 'year' : 'month'}</span>
                    )}
                  </div>
                  {definition.paid && billingInterval === 'year' && (
                    <div className="text-[11px] text-[#BCE4D3] mt-1">
                      {formatCurrencyMinor(Math.round(quote.totalMinor / 12), currency)}/mo equivalent
                      {quote.annualSavingsPercent > 0 ? ` · save ${quote.annualSavingsPercent}%` : ''}
                    </div>
                  )}
                  {definition.paid && (
                    <div className="text-[11px] text-[#A3B1AC] mt-1">
                      {definition.trialDays}-day trial available once per workspace
                    </div>
                  )}
                </div>

                <p className="text-xs text-[#A3B1AC] leading-relaxed">{definition.description}</p>

                <ul className="space-y-2 text-xs text-[#E9E7DF] flex-1">
                  {definition.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#BCE4D3] shrink-0 mt-0.5" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (canTrialThis) {
                        beginTrial(plan as Exclude<TenantPlan, 'foundation'>);
                        return;
                      }
                      handleSelectPlan(plan);
                    }}
                    disabled={current || disabledReason !== null || busy !== null}
                    title={disabledReason ?? undefined}
                    className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-md text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      plan === 'professional' && !canTrialThis
                        ? 'bg-[#E99A65] text-[#0B1012] hover:bg-[#e58a4d]'
                        : plan === 'professional' && canTrialThis
                          ? 'bg-[#E99A65] text-[#0B1012] hover:bg-[#e58a4d]'
                          : 'border border-[#293638] text-[#E9E7DF] hover:border-[#86C7CF]/60'
                    }`}
                  >
                    {busy === `trial-${plan}` || busy === `pay-${plan}` || busy === 'downgrade' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : plan === 'foundation' && !current ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : null}
                    {ctaLabel}
                  </button>
                  {canTrialThis && (
                    <button
                      type="button"
                      onClick={() => beginCheckout(plan as Exclude<TenantPlan, 'foundation'>)}
                      disabled={!paystackConfigured || busy !== null}
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-[#293638] text-[11px] font-medium text-[#E9E7DF] hover:border-[#86C7CF]/60 disabled:opacity-40"
                    >
                      {busy === `pay-${plan}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                      Pay with Paystack now
                    </button>
                  )}
                  {!canTrialThis && isPaid && current && hasActiveAccess && (
                    <button
                      type="button"
                      onClick={() => beginCheckout(plan as Exclude<TenantPlan, 'foundation'>)}
                      disabled={!paystackConfigured || busy !== null || !canManageBilling}
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-[#293638] text-[11px] font-medium text-[#E9E7DF] hover:border-[#86C7CF]/60 disabled:opacity-40"
                    >
                      {busy === `pay-${plan}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                      {activeTrial ? 'Convert with Paystack' : `Renew with Paystack`}
                    </button>
                  )}
                  {disabledReason && disabledReason !== 'Current plan' && (
                    <div className="text-[10px] text-[#A3B1AC] text-center">{disabledReason}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {summary && (
        <div className="grid lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
                <Receipt className="w-4 h-4 text-[#86C7CF]" />
                Invoices
              </div>
              <span className="text-[11px] font-mono text-[#A3B1AC]">{invoices.length} records</span>
            </div>
            {invoices.length === 0 ? (
              <div className="text-xs text-[#A3B1AC] rounded-lg border border-[#293638] bg-[#0B1012] p-4">
                No invoices yet. Paid invoices appear here automatically after Paystack checkout or renewal.
              </div>
            ) : (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-left text-xs min-w-[520px]">
                  <thead>
                    <tr className="text-[10px] font-mono uppercase tracking-wider text-[#A3B1AC] border-b border-[#293638]">
                      <th className="py-2 px-1">Invoice</th>
                      <th className="py-2 px-1">Date</th>
                      <th className="py-2 px-1">Amount</th>
                      <th className="py-2 px-1">Status</th>
                      <th className="py-2 px-1 text-right">Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.slice(0, 50).map((invoice) => (
                      <tr key={invoice.invoiceId} className="border-b border-[#293638]/60 last:border-0">
                        <td className="py-2.5 px-1 font-mono text-[#E9E7DF]">
                          {invoice.number ?? invoice.invoiceId}
                        </td>
                        <td className="py-2.5 px-1 text-[#A3B1AC]">{formatDate(invoice.createdAt)}</td>
                        <td className="py-2.5 px-1 text-[#E9E7DF] tabular-nums">
                          {formatCurrencyMinor(invoice.amountPaid || invoice.amountDue, invoice.currency)}
                        </td>
                        <td className="py-2.5 px-1">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase ${
                              invoice.status === 'paid'
                                ? STATUS_STYLES.success
                                : invoice.status === 'open'
                                  ? STATUS_STYLES.warning
                                  : invoice.status === 'void' || invoice.status === 'uncollectible' || invoice.status === 'failed'
                                    ? STATUS_STYLES.danger
                                    : STATUS_STYLES.neutral
                            }`}
                          >
                            {invoice.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-1 text-right whitespace-nowrap font-mono text-[10px] text-[#86C7CF]">
                          {invoice.paymentReference ? (
                            <span title={invoice.paymentReference}>{invoice.paymentReference}</span>
                          ) : (
                            <span className="text-[#A3B1AC]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {invoices.length > 50 && (
              <p className="text-[11px] text-[#A3B1AC] pt-1">
                Showing the 50 most recent invoices of {invoices.length}. Export or contact support for the full history.
              </p>
            )}
          </div>

          <div className="lg:col-span-2 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
                <ShieldCheck className="w-4 h-4 text-[#BCE4D3]" />
                Billing activity
              </div>
              <span className="text-[11px] font-mono text-[#A3B1AC]">{events.length}</span>
            </div>
            {events.length === 0 ? (
              <div className="text-xs text-[#A3B1AC] rounded-lg border border-[#293638] bg-[#0B1012] p-4">
                Billing events will appear as Paystack checkouts, invoices, payments and plan changes occur.
              </div>
            ) : (
              <>
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {events.slice(0, billingShow).map((event) => (
                  <div key={event.id} className="rounded-lg border border-[#293638] bg-[#0B1012] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-[#E99A65] break-all">{event.type}</span>
                      <span className="font-mono text-[10px] text-[#A3B1AC] shrink-0">{event.source}</span>
                    </div>
                    <div className="text-[11px] text-[#E9E7DF] mt-1 leading-relaxed">{event.summary}</div>
                    <div className="text-[10px] text-[#A3B1AC] mt-1">{formatDateTime(event.createdAt)}</div>
                  </div>
                ))}
              </div>
              <ShowMoreRows
                total={events.length}
                shown={billingShow}
                onClick={() => setBillingShow((prev) => Math.min(events.length, prev + 25))}
                chunk={25}
              />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
