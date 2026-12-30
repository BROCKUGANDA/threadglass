# THREADGLASS Security Specification

THREADGLASS no longer uses Firebase Authentication or Cloud Firestore. Accounts,
sessions, workspaces, billing, audit and evidence records live in a server-owned
SQLite database (`server/store.ts`, `server/auth.ts`). This document describes
the authorization and protection model that replaces the former Firestore rules.

## 1. Trust boundary

- The browser **never** talks to the database. Every read/write goes through an
  authenticated `/api/v1/*` endpoint.
- The SQLite file (`THREADGLASS_DB_PATH`, default `./data/threadglass.sqlite`)
  is server-local and must not be served statically or exposed by the web server.
- Client-side feature gates (plan limits, role-based buttons) are UX aids only;
  the server re-checks every entitlement, role and ownership rule.

## 2. Accounts & sessions

- Email/password accounts. Passwords are salted and hashed with `scrypt`
  (`N=16384` defaults via Node `scryptSync`, 64-byte key) and compared with
  `timingSafeEqual`. Plaintext passwords are never stored or logged.
- Sessions are opaque 256-bit random tokens. Only `SHA-256(token)` is stored in
  `auth_sessions`, with a 30-day expiry.
- The session cookie is `__Host-tg_session` — `HttpOnly`, `SameSite=Lax`,
  `Path=/`, `Secure`, host-only — whenever the connection is secure
  (production, HTTPS or forwarded HTTPS), falling back to the legacy
  `tg_session` name in insecure local development. API/CLI clients may instead
  send `Authorization: Bearer <token>`.
- Sign-out revokes the current session; password change revokes all sessions
  for that account and issues a fresh one.
- Platform admin privilege comes from `THREADGLASS_PLATFORM_ADMINS`
  (comma-separated emails). If that variable is empty, the first registered
  account bootstraps as platform admin so a fresh deployment can be managed.

## 3. Authorization model

| Capability | Required caller |
| --- | --- |
| Read workspace (hydrate), billing summary | Active tenant member or platform admin |
| Save PathSpec rule | Owner, CISO, Analyst, Engineer or platform admin |
| Save simulation / remediation, transition remediation | Owner, CISO, Analyst, Engineer or platform admin **and** plan feature (`counterfactualLab` / `remediationStudio`) |
| Append audit/evidence | Active tenant member or platform admin (role derived server-side) |
| Invite teammates / list / revoke invites | Owner, CISO or platform admin (co-owner invites need Owner) |
| Change workspace settings (name, retention, AI toggle) | Owner, CISO or platform admin; retention capped by plan, AI requires `aiAnalyst` |
| Manage billing (checkout, trial, change, cancel, resume, invoices, events) | Workspace owner or platform admin |
| Change tenant plan | Platform admin only |
| Platform admin routes (`/api/v1/admin/*`) | Platform admin / `admin` privilege |

Role checks always read the caller's membership from the store; no client-supplied
role or tenant prefix is trusted.

## 4. Plan entitlements (enforced server-side)

Source of truth: `src/engine/plans.ts`. Enforced on:

- **Workspaces** (`maxTenants`) — `POST /api/v1/tenants` counts owned workspaces.
- **Members** (`maxMembers`) — invite creation counts active members + pending
  invites; invite acceptance re-counts active members inside a transaction.
- **PathSpec invariants** (`maxPathSpecRules`) — `POST /api/v1/pathspec/rules`.
- **Identities** (`maxIdentities`) — `POST /api/v1/integrations/import` checks
  stored usage plus imported identities.
- **Feature flags** — `aiAnalyst` on `/api/v1/ai/analyst` and AI settings,
  `counterfactualLab` on simulation saves, `remediationStudio` on remediation
  saves/transitions, `evidenceVault` on evidence/audit hydration.
- **Retention** (`maxRetentionDays`) — settings updates reject values above the
  plan cap; hydration filters evidence/audit records to the effective
  plan-capped retention window.

Effective plan is computed from the stored tenant plan plus billing/trial state
(`getEffectivePlan`); expired trials/subscriptions revert to Foundation and the
tenant record is updated so UI gates and server checks agree.

## 5. HTTP hardening

- Security headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
  `X-DNS-Prefetch-Control`, `X-Permitted-Cross-Domain-Policies`.
- Production adds HSTS and a strict CSP (`default-src 'self'`, no third-party
  script/connect origins; inline JSON-LD is allowed by SHA-256 hash).
- State-changing `/api` requests must be same-origin (`APP_URL` authoritative
  when configured; loopback HTTP allowed for local development).
- Fixed-window rate limits per IP/UID, store-backed across instances with a
  bounded in-memory fallback; `RateLimit-*` and `Retry-After` headers.
- API responses use `Cache-Control: no-store`. Request bodies are capped at
  512 KB. Errors return `{ error, code, correlationId }` without provider or
  stack details.

## 6. Billing integrity

- Paystack webhooks are verified with HMAC-SHA512 over the raw body and require
  `PAYSTACK_WEBHOOK_SECRET` (no implicit fallback to the secret key).
- Paystack events are recorded by event id for idempotency.
- Fulfillment checks the stored transaction's expected amount and currency
  before activating a plan; mismatches are recorded as
  `checkout.verification_failed` and never change the plan.
- Trials are single-use per workspace; plan changes are server-mediated.

## 7. Audit & evidence

- Audit and evidence records are hash-chained per tenant via
  `chainHeads/{auditLogs|evidence}` inside a store transaction so concurrent
  appends cannot fork the chain.
- Client-side writes to the store are impossible by construction (no direct
  database access from the browser).

## 8. Verification

- `npm test` covers engine integrity, store transactions, auth/session
  lifecycle, billing fulfillment/idempotency/mismatch/expiry, webhook signature
  verification, HTTP security helpers and SSR rendering.
