import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { NORTHSTAR_WORKSPACE } from '../engine/seed';
import {
  BILLING_CATALOG,
  BILLING_PLAN_ORDER,
  billingStatusTone,
  computeQuote,
  evaluatePlanUsage,
  formatUsd,
  type BillingInterval,
  type BillingStatus,
  type PlanUsageEvaluation,
} from '../engine/billing';
import type { TenantPlan } from '../engine/plans';
import {
  cancelBillingSubscription,
  changeBillingPlan,
  createBillingCheckout,
  getBillingSummary,
  openBillingPortal,
  reportBillingUsage,
  resumeBillingSubscription,
  type BillingSummaryResponse,
} from '../firebase/billingApi';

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
  const { activeTenant, user, showToast, nodes, rules } = useWorkspace();
  const [summary, setSummary] = useState<BillingSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [interval, setInterval] = useState<BillingInterval>('month');
  const [busy, setBusy] = useState<string | null>(null);
  const [returnBanner, setReturnBanner] = useState<string | null>(null);

  const isLocalTenant =
    activeTenant.id === NORTHSTAR_WORKSPACE.id ||
    activeTenant.id.startsWith('local-') ||
    activeTenant.id.startsWith('wiz-');

  const loadSummary = useCallback(
    async (silent = false) => {
      if (!user || isLocalTenant) {
        setSummary(null);
        setLoading(false);
        setError(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const next = await getBillingSummary(activeTenant.id);
        setSummary(next);
        setError(null);
        if (next.billing.interval) setInterval(next.billing.interval);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load billing summary.';
        if (!silent) setError(message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeTenant.id, isLocalTenant, user],
  );

  useEffect(() => {
    void loadSummary(false);
  }, [loadSummary]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const billingParam = params.get('billing');
    if (billingParam === 'success') {
      setReturnBanner('Checkout completed. Stripe is confirming your subscription — this page will refresh automatically.');
      const timer = window.setTimeout(() => void loadSummary(true), 2000);
      return () => window.clearTimeout(timer);
    }
    if (billingParam === 'canceled') {
      setReturnBanner('Checkout was canceled. No payment was taken.');
    }
    if (billingParam === 'portal') {
      setReturnBanner('Returned from the secure Stripe billing portal.');
      const timer = window.setTimeout(() => void loadSummary(true), 800);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [loadSummary]);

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
  const billing = summary?.billing;
  const status: BillingStatus = billing?.status ?? 'none';
  const statusTone = billingStatusTone(status);
  const canManageBilling = Boolean(summary?.canManageBilling);
  const stripeConfigured = summary?.stripe.configured ?? false;
  const stripeWebhookConfigured = summary?.stripe.webhookConfigured ?? false;
  const hasActiveSubscription = Boolean(
    billing?.stripeSubscriptionId &&
      ['active', 'trialing', 'past_due'].includes(status),
  );
  const planIndex = BILLING_PLAN_ORDER.indexOf(effectivePlan);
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
          'Downgrade this workspace to Foundation? Paid features (AI Analyst, higher limits) will be removed at the end of the current period or immediately for manual plans.',
        );
      if (!confirmed) return;
      void runAction(
        'downgrade',
        async () => {
          await cancelBillingSubscription(activeTenant.id, false);
          showToast('success', 'Downgrade processed. Paid features end according to your billing period.');
          await loadSummary(true);
        },
        'Could not downgrade the workspace plan.',
      );
      return;
    }
    if (!stripeConfigured) {
      showToast(
        'info',
        'Self-serve Stripe checkout is not configured on this deployment. Contact AI AZIMARA to activate paid billing or provision a plan.',
      );
      return;
    }
    void runAction(
      `plan-${target}`,
      async () => {
        if (hasActiveSubscription && billing?.stripeSubscriptionId) {
          await changeBillingPlan({
            tenantId: activeTenant.id,
            plan: target,
            interval,
          });
          showToast('success', 'Plan change submitted to Stripe. Waiting for subscription confirmation.');
          window.setTimeout(() => void loadSummary(true), 1500);
          return;
        }
        const result = await createBillingCheckout({
          tenantId: activeTenant.id,
          plan: target,
          interval,
          email: user?.email ?? undefined,
        });
        if ('url' in result && result.url) {
          window.location.assign(result.url);
          return;
        }
        showToast('success', 'Subscription updated in Stripe. Refreshing billing state.');
        window.setTimeout(() => void loadSummary(true), 1200);
      },
      'Could not start the plan change.',
    );
  };

  const openPortal = () => {
    void runAction(
      'portal',
      async () => {
        const result = await openBillingPortal(activeTenant.id);
        window.location.assign(result.url);
      },
      'Could not open the billing portal.',
    );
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
        'Cancel this workspace subscription? For Stripe subscriptions it ends at the close of the current billing period; manual plans downgrade immediately.',
      );
    if (!confirmed) return;
    void runAction(
      'cancel',
      async () => {
        const result = await cancelBillingSubscription(activeTenant.id, false);
        showToast(
          'success',
          result.cancelAtPeriodEnd
            ? 'Subscription cancellation scheduled for period end.'
            : 'Subscription canceled.',
        );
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

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#E99A65]">
            Commercialization
          </div>
          <h1 className="text-2xl font-display font-semibold text-[#E9E7DF]">Billing &amp; Plan</h1>
          <p className="text-xs text-[#A3B1AC] leading-relaxed max-w-2xl">
            Manage your workspace plan, entitlements, usage limits, invoices and subscription lifecycle.
            Changes are enforced server-side and recorded in the billing event ledger.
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
              Sign in and select a cloud workspace to manage billing, checkout, invoices and plan changes.
              The synthetic NORTHSTAR workspace is a local demonstration and cannot be billed.
            </div>
          </div>
        </div>
      )}

      {user && isLocalTenant && (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex items-start gap-3">
          <Lock className="w-4 h-4 text-[#86C7CF] shrink-0 mt-0.5" />
          <div className="text-xs text-[#A3B1AC] leading-relaxed">
            This is the local synthetic workspace ({activeTenant.name}). Billing actions are available on cloud workspaces created from the Setup Wizard or Administration page.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#EF7B7B]/40 bg-[#EF7B7B]/10 p-4 text-xs text-[#F3A6A6] flex items-start gap-2">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {summary && !stripeConfigured && (
        <div className="rounded-xl border border-[#E99A65]/40 bg-[#E99A65]/10 p-4 text-xs text-[#F5D3B8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-[#E99A65] shrink-0 mt-0.5" />
            <span>
              Self-serve Stripe billing is not configured on this deployment yet. Plan entitlements are still
              enforced; contact AI AZIMARA to enable checkout or provision paid plans.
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

      {summary && stripeConfigured && !stripeWebhookConfigured && (
        <div className="rounded-xl border border-[#E99A65]/40 bg-[#E99A65]/10 p-4 text-xs text-[#F5D3B8] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#E99A65] shrink-0 mt-0.5" />
          <span>
            Stripe checkout is configured, but STRIPE_WEBHOOK_SECRET is missing. Subscription state will not
            update synchronously until webhook verification is configured.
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
              <span className="text-[#E9E7DF]">
                {billing?.paymentMethod
                  ? `${billing.paymentMethod.brand.toUpperCase()} ···· ${billing.paymentMethod.last4}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Billing contact</span>
              <span className="text-[#E9E7DF] truncate max-w-[190px]" title={billing?.billingEmail ?? undefined}>
                {billing?.billingEmail ?? '—'}
              </span>
            </div>
          </div>

          {billing?.cancelAtPeriodEnd && (
            <div className="rounded-lg border border-[#E99A65]/40 bg-[#E99A65]/10 p-3 text-[11px] text-[#F5D3B8] leading-relaxed">
              Cancellation is scheduled. Paid access remains active until {formatDate(billing.currentPeriodEnd)}.
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {summary && (
              <button
                type="button"
                onClick={openPortal}
                disabled={busy !== null || !canManageBilling || !billing?.stripeCustomerId || !stripeConfigured}
                title={
                  !billing?.stripeCustomerId
                    ? 'Start a paid plan or contact AI AZIMARA before opening the portal.'
                    : undefined
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40"
              >
                {busy === 'portal' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                Manage payment method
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
                {billing?.cancelAtPeriodEnd ? 'Resume subscription' : 'Cancel subscription'}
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

          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#E9E7DF] min-w-0">
              <Sparkles className={`w-4 h-4 shrink-0 ${evaluation.aiAnalystAvailable ? 'text-[#E99A65]' : 'text-[#A3B1AC]'}`} />
              <span className="truncate">AI Security Analyst</span>
            </div>
            <span
              className={`text-[10px] font-mono uppercase px-2 py-1 rounded border shrink-0 ${
                evaluation.aiAnalystAvailable ? STATUS_STYLES.success : STATUS_STYLES.neutral
              }`}
            >
              {evaluation.aiAnalystAvailable ? 'Available' : 'Professional+'}
            </span>
          </div>
        </div>
      </div>

      {/* Plan catalog */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-semibold text-[#E9E7DF]">Plans</h2>
            <p className="text-xs text-[#A3B1AC] mt-1">
              Upgrade, downgrade or switch billing interval. Paid plans include a 14-day trial at first checkout.
            </p>
          </div>
          <div className="inline-flex rounded-md border border-[#293638] bg-[#0B1012] p-1 self-start">
            {(['month', 'year'] as BillingInterval[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setInterval(option)}
                className={`px-3 py-1.5 rounded text-[11px] font-medium transition-colors ${
                  interval === option ? 'bg-[#182326] text-[#E9E7DF]' : 'text-[#A3B1AC] hover:text-[#E9E7DF]'
                }`}
              >
                {option === 'month' ? 'Monthly' : 'Annual · save 17%'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {BILLING_PLAN_ORDER.map((plan) => {
            const definition = BILLING_CATALOG[plan];
            const quote = computeQuote(plan, interval);
            const current = plan === effectivePlan;
            const higher = BILLING_PLAN_ORDER.indexOf(plan) > planIndex;
            const ctaLabel = current
              ? 'Current plan'
              : plan === 'foundation'
                ? 'Downgrade to Foundation'
                : higher
                  ? hasActiveSubscription
                    ? `Switch to ${definition.name}`
                    : `Start 14-day trial`
                  : `Switch to ${definition.name}`;
            const disabledReason = current
              ? 'Current plan'
              : !user || isLocalTenant
                ? 'Sign in with a cloud workspace to change plans'
                : !summary
                  ? 'Loading billing state'
                  : !canManageBilling
                    ? 'Owner membership required'
                    : plan !== 'foundation' && !stripeConfigured
                      ? 'Stripe checkout not configured'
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
                      {definition.paid ? formatUsd(quote.totalCents) : '$0'}
                    </span>
                    {definition.paid && (
                      <span className="text-xs text-[#A3B1AC]">/{interval === 'year' ? 'year' : 'month'}</span>
                    )}
                  </div>
                  {definition.paid && interval === 'year' && (
                    <div className="text-[11px] text-[#BCE4D3] mt-1">
                      {formatUsd(quote.monthlyEquivalentCents)}/mo equivalent · save 17%
                    </div>
                  )}
                  {definition.trialDays > 0 && (
                    <div className="text-[11px] text-[#A3B1AC] mt-1">{definition.trialDays}-day free trial</div>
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
                    onClick={() => handleSelectPlan(plan)}
                    disabled={current || disabledReason !== null || busy !== null}
                    title={disabledReason ?? undefined}
                    className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-md text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      plan === 'professional'
                        ? 'bg-[#E99A65] text-[#0B1012] hover:bg-[#e58a4d]'
                        : 'border border-[#293638] text-[#E9E7DF] hover:border-[#86C7CF]/60'
                    }`}
                  >
                    {busy === `plan-${plan}` || busy === 'downgrade' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : plan === 'foundation' && !current ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : null}
                    {ctaLabel}
                  </button>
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
                No invoices yet. Invoices appear here automatically after Stripe checkout or subscription renewal.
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
                      <th className="py-2 px-1 text-right">Document</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => (
                      <tr key={invoice.invoiceId} className="border-b border-[#293638]/60 last:border-0">
                        <td className="py-2.5 px-1 font-mono text-[#E9E7DF]">{invoice.number ?? invoice.invoiceId}</td>
                        <td className="py-2.5 px-1 text-[#A3B1AC]">{formatDate(invoice.createdAt)}</td>
                        <td className="py-2.5 px-1 text-[#E9E7DF] tabular-nums">
                          {formatUsd(invoice.amountPaid || invoice.amountDue)}
                        </td>
                        <td className="py-2.5 px-1">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase ${
                              invoice.status === 'paid'
                                ? STATUS_STYLES.success
                                : invoice.status === 'open'
                                  ? STATUS_STYLES.warning
                                  : invoice.status === 'void' || invoice.status === 'uncollectible'
                                    ? STATUS_STYLES.danger
                                    : STATUS_STYLES.neutral
                            }`}
                          >
                            {invoice.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-1 text-right whitespace-nowrap">
                          {invoice.hostedInvoiceUrl ? (
                            <a
                              href={invoice.hostedInvoiceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#86C7CF] hover:underline"
                            >
                              View <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : invoice.invoicePdf ? (
                            <a
                              href={invoice.invoicePdf}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#86C7CF] hover:underline"
                            >
                              PDF <ExternalLink className="w-3 h-3" />
                            </a>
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
                Billing events will appear as subscriptions, invoices, payments and plan changes occur.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {events.slice(0, 25).map((event) => (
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
            )}
          </div>
        </div>
      )}
    </div>
  );
};
