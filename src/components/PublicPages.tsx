import React from 'react';
import { ArrowLeft, FileText, Lock, ShieldCheck } from 'lucide-react';
import { ThreadglassLogo } from './ThreadglassLogo';
import { PLAN_ORDER, getPlanEntitlements, formatPlanUsd } from '../engine/plans';

const Shell: React.FC<{ title: string; eyebrow: string; children: React.ReactNode }> = ({
  title,
  eyebrow,
  children,
}) => (
  <div className="min-h-screen bg-[#0B1012] text-[#E9E7DF] tg-contour-bg">
    <header className="border-b border-[#293638] bg-[#0B1012]/95">
      <div className="max-w-5xl mx-auto px-5 min-h-16 py-2 flex items-center justify-between gap-4">
        <a href="/" className="inline-flex items-center gap-2 text-[#E9E7DF] shrink-0" aria-label="THREADGLASS home">
          <ThreadglassLogo size="sm" />
        </a>
        <nav className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-[#A3B1AC]">
          <a href="/security" className="inline-flex items-center min-h-[44px] px-2 py-2 hover:text-[#E9E7DF]">Security</a>
          <a href="/pricing" className="inline-flex items-center min-h-[44px] px-2 py-2 hover:text-[#E9E7DF]">Pricing</a>
          <a href="/privacy" className="inline-flex items-center min-h-[44px] px-2 py-2 hover:text-[#E9E7DF]">Privacy</a>
          <a href="/terms" className="inline-flex items-center min-h-[44px] px-2 py-2 hover:text-[#E9E7DF]">Terms</a>
          <a
            href="/app/overview"
            className="inline-flex items-center rounded-md bg-[#E99A65] px-4 py-2.5 font-semibold text-[#0B1012] hover:bg-[#e58a4d] whitespace-nowrap min-h-[44px]"
          >
            Open workspace
          </a>
        </nav>
      </div>
    </header>
    <main className="max-w-3xl mx-auto px-5 py-12 space-y-8">
      <div className="space-y-3">
        <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E99A65]">{eyebrow}</div>
        <h1 className="text-3xl font-display font-semibold text-[#E9E7DF]">{title}</h1>
      </div>
      <div className="space-y-6 text-sm leading-relaxed text-[#A3B1AC]">{children}</div>
      <a
        href="/"
        className="inline-flex items-center gap-2 text-xs font-medium text-[#86C7CF] hover:text-[#E9E7DF]"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to home
      </a>
    </main>
    <footer className="border-t border-[#293638] py-6 text-center text-[11px] text-[#A3B1AC]">
      © {new Date().getFullYear()} AI AZIMARA · THREADGLASS
    </footer>
  </div>
);

export const SecurityPage: React.FC = () => (
  <Shell eyebrow="Trust" title="Security at THREADGLASS">
    <section className="space-y-3">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF] flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-[#BCE4D3]" /> How we protect your workspace
      </h2>
      <p>
        THREADGLASS is built around least privilege and evidence-first analysis. Workspace data is stored on
        the application server in a private SQLite database that is never exposed directly to browsers — every
        read and write is authorised through the THREADGLASS API.
      </p>
    </section>
    <section className="space-y-3">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF] flex items-center gap-2">
        <Lock className="w-4 h-4 text-[#86C7CF]" /> Account &amp; session security
      </h2>
      <ul className="list-disc pl-5 space-y-1.5">
        <li>Passwords are salted and hashed with scrypt; plaintext passwords are never stored.</li>
        <li>Sessions use opaque, HttpOnly, SameSite=Lax cookies with a 30-day expiry and server-side revocation.</li>
        <li>State-changing API calls enforce same-origin checks, and API traffic is rate limited per IP and account.</li>
        <li>Security headers include a strict Content-Security-Policy, HSTS, frame denial and MIME sniffing protection.</li>
      </ul>
    </section>
    <section className="space-y-3">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">Data &amp; audit integrity</h2>
      <p>
        Evidence and audit records are hash-chained so tampering is detectable. Remediation workflows enforce
        separation of duties between proposer and approver, and all live remediations execute only against
        isolated counterfactual snapshots — never your production IAM.
      </p>
    </section>
  </Shell>
);

export const PrivacyPage: React.FC = () => (
  <Shell eyebrow="Legal" title="Privacy Policy">
    <p>
      This policy explains what THREADGLASS stores when you use the platform. It is written to be readable, not
      to hide behind legal jargon.
    </p>
    <section className="space-y-2">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">What we store</h2>
      <ul className="list-disc pl-5 space-y-1.5">
        <li>Account details: your email address, display name and a salted password hash.</li>
        <li>Workspace data you create: workspaces, memberships, PathSpec rules, simulations, remediation records, evidence and audit logs.</li>
        <li>Billing records: plan, subscription status, invoices and payment references processed through Paystack.</li>
      </ul>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">What we do not do</h2>
      <p>
        We do not sell your data, and we do not send your workspace contents to third-party analytics or
        advertising services. Demo data is synthetic and clearly labelled.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">Your choices</h2>
      <p>
        You can clear locally cached workspace state from Administration → Reset local workspace, and request
        account or workspace deletion by contacting AI AZIMARA support.
      </p>
    </section>
  </Shell>
);

export const TermsPage: React.FC = () => (
  <Shell eyebrow="Legal" title="Terms of Service">
    <section className="space-y-2">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">Using THREADGLASS</h2>
      <p>
        THREADGLASS provides identity attack-path analysis, counterfactual simulation, PathSpec assurance and
        remediation planning. You are responsible for the accuracy of data you import and for having the right
        to analyse the identities and resources in your workspaces.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">Plans &amp; billing</h2>
      <p>
        Paid plans renew automatically through Paystack until cancelled. You can cancel at any time from Billing
        &amp; Plan; access continues until the end of the paid period. Trials are limited to one per workspace.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-display font-semibold text-[#E9E7DF]">No production mutation</h2>
      <p>
        Remediations in THREADGLASS are simulated against counterfactual snapshots. You remain responsible for
        applying and verifying changes in your source identity systems.
      </p>
    </section>
  </Shell>
);

export const PricingPage: React.FC = () => (
  <Shell eyebrow="Pricing" title="Simple plans that scale with your identity estate">
    <div className="grid gap-4 sm:grid-cols-3">
      {PLAN_ORDER.map((planId) => {
        const plan = getPlanEntitlements(planId);
        return (
          <div key={planId} className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#E99A65]">{plan.badge}</div>
            <h2 className="text-lg font-display font-semibold text-[#E9E7DF]">{plan.label}</h2>
            <div className="text-2xl font-display font-semibold text-[#E9E7DF]">
              {formatPlanUsd(plan.priceMonthlyCents)}
              <span className="text-xs font-normal text-[#A3B1AC]"> / month</span>
            </div>
            <p className="text-xs text-[#A3B1AC] leading-relaxed">{plan.description}</p>
            <ul className="text-xs text-[#A3B1AC] space-y-1.5">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2">
                  <span className="text-[#BCE4D3]">✓</span>
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <a
              href="/app/billing"
              className="inline-flex w-full items-center justify-center rounded-md bg-[#E99A65] px-3 py-2 text-xs font-semibold text-[#0B1012] hover:bg-[#e58a4d]"
            >
              {plan.priceMonthlyCents === 0 ? 'Start free' : `Choose ${plan.label}`}
            </a>
          </div>
        );
      })}
    </div>
    <p className="text-xs">
      Prices in USD. Paystack checkout also supports NGN, GHS, KES and ZAR. Professional and Enterprise include a
      14-day free trial. Limits are enforced consistently in the UI, API and workspace storage.
    </p>
  </Shell>
);

export const NotFoundPage: React.FC<{ path?: string }> = ({ path }) => (
  <Shell eyebrow="404" title="This page could not be found">
    <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex items-start gap-3">
      <FileText className="w-4 h-4 text-[#E8BF73] shrink-0 mt-0.5" />
      <div className="space-y-2 text-xs">
        <p>
          We could not find <code className="font-mono text-[#86C7CF]">{path || 'that address'}</code>. The link
          may be outdated, or the page may have moved.
        </p>
        <p>Try the landing page, or open your workspace directly.</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a href="/" className="rounded-md bg-[#E99A65] px-3 py-1.5 text-xs font-semibold text-[#0B1012]">
            Go to home
          </a>
          <a
            href="/app/overview"
            className="rounded-md border border-[#293638] bg-[#0B1012] px-3 py-1.5 text-xs text-[#E9E7DF]"
          >
            Open workspace
          </a>
        </div>
      </div>
    </div>
  </Shell>
);
