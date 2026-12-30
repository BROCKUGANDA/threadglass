# THREADGLASS

> **See where a single compromised identity can travel.**  
> Identity Attack-Path Intelligence, Counterfactual Exposure Simulation, and Executable PathSpec Assurance.

## What THREADGLASS Does

THREADGLASS models transitive trust across human users, privileged roles, autonomous AI agents, sub-agents, MCP servers, OAuth grants, API tokens, service accounts, and protected cloud/SaaS resources inside a unified identity graph.

Instead of presenting isolated permission lists, THREADGLASS provides:

1. **Thread Map**: Interactive 2D graph visualization (`@xyflow/react`) tracing direct and indirect trust edges, confidence levels (`confirmed`, `inferred`, `simulated`), expired active grants, and multi-hop reachability.
2. **Counterfactual Exposure Lab**: Blast-radius simulation with hop-by-hop propagation playback, saved scenarios (including their mitigations), and baseline-vs-mitigated comparison.
3. **PathSpec Studio & CLI**: Executable YAML reachability invariants (`PASS`, `FAIL`, `INCONCLUSIVE`, `ERROR`) that treat missing source evidence as `INCONCLUSIVE` rather than silently passing. Includes a YAML editor and structured builder.
4. **Evidence-Grounded AI Security Analyst**: Gemini Interactions API reasoning backed by deterministic read-only graph tools, untrusted-metadata sanitization, credential redaction, and permission-aware draft/rule actions.
5. **Safe Simulation Remediation Studio**: 8-stage counterfactual mitigation workflow (`DISCOVER → ANALYZE → PROPOSE → SIMULATE → REVIEW → APPROVE → APPLY → VERIFY`) enforcing CISO/Owner separation of duties and legitimate-access preservation checks.
6. **Composite Posture Score & Snapshot Trend**: A transparent 0–100 score across Exposure Control (40%), PathSpec Assurance (25%), Identity Hygiene (20%), and Telemetry Coverage (15%), with a snapshot-based trend line and one-click quick actions on the Command Overview.
7. **Evidence Vault, Integrity Verification & Reports**: Canonical hash-chained audit records with on-demand `prevHash → hash` verification, exportable JSON/CSV/printable type-specific reports (with spreadsheet formula-injection guards), and JSON snapshot ingestion (`POST /api/v1/integrations/import`).
8. **Local Persistence**: Workspace preferences, mitigations, watchlist, alert rules, snapshots, and the evidence/audit chains persist in `localStorage` with schema-validated, quota-safe reads and an Administration reset control.

## Architecture & Security Model

- **Frontend**: React 19, Vite, Tailwind CSS v4, `@xyflow/react`, Three.js (`TopologyHero3D` landing showcase).
- **Rendering (hybrid SSR + CSR)**: Public routes (`/`, `/pricing`, `/security`, `/privacy`, `/terms`) and the `/app/*` shell are server-rendered with React 19 streaming-capable `renderToString` (`src/entry-server.tsx`) and hydrated on the client (`src/entry-client.tsx`). The authenticated workspace (`/app/<page>`) runs as a client-side app with deep-linkable URLs, lazy-loaded views and themed Suspense/ErrorBoundary wrappers (`src/components/AsyncBoundary.tsx`, `src/components/ErrorBoundary.tsx`). Unknown routes return a real 404 with a themed page.
- **Error & loading UX**: `src/lib/errors.ts` maps every API error code, network/timeout failure and chunk-load failure to customer-friendly copy with a next action; `src/lib/apiClient.ts` is the single fetch wrapper used by billing and workspace APIs. Global listeners surface unhandled rejections and offline status (`src/components/GlobalErrorListeners.tsx`).
- **Deterministic Engine (`src/engine/`)**: Bounded DFS/BFS traversal (`graph.ts`), transparent 8-factor risk scoring (`risk.ts`), safe YAML parsing via `js-yaml` `JSON_SCHEMA` + `zod` (`pathspec.ts`), sanitization/redaction/RBAC (`security.ts`), chain verification (`integrity.ts`), posture scoring (`posture.ts`), persistence validation (`persistence.ts`), and formula-safe CSV export (`export.ts`).
- **Backend (`server.ts`)**: Express server exposing `/api/v1/health`, `/api/v1/auth/*`, `/api/v1/workspaces*`, `/api/v1/tenants*`, `/api/v1/billing/*`, `/api/v1/pathspec/*`, `/api/v1/integrations/import`, `/api/v1/ai/analyst`, `/api/v1/audit/append` and `/api/v1/admin/*`. Hardening includes security headers (CSP + HSTS in production, with SHA-256 hashes for inline JSON-LD), `Cache-Control: no-store` on API routes, same-origin enforcement for state-changing API calls, per-IP/per-UID fixed-window rate limits with `RateLimit-*`/`Retry-After` headers, generic client error messages with correlation IDs, startup configuration warnings, and graceful SIGTERM/SIGINT shutdown.
- **Accounts & persistence**: First-party email/password accounts with scrypt-hashed passwords and opaque HttpOnly session cookies (`server/auth.ts`), backed by a server-owned document store (`server/store.ts`) with two interchangeable backends: **PostgreSQL** (`THREADGLASS_DATABASE_URL`, used in production on Render) and **SQLite** via Node's built-in `node:sqlite` for local development and tests (`THREADGLASS_DB_PATH`, default `./data/threadglass.sqlite`). All workspace reads and writes go through authenticated API endpoints — browsers never access the database directly. There is no third-party auth SDK in the client bundle.

## Local Development

```bash
npm install
npm run test
npm run lint
npx tsx src/cli/threadglass.ts test
npm run dev
```

Set `GEMINI_API_KEY` in environment secrets to enable live AI Security Analyst reasoning. See `.env.example` for optional Resend email notifications, `PORT`, `TRUST_PROXY`, `THREADGLASS_DB_PATH`, `THREADGLASS_PLATFORM_ADMINS` and rate-limit configuration.

Production build (client + SSR server bundle):

```bash
npm run build
NODE_ENV=production npm start
```

The server requires Node.js **22.13+** (for the built-in `node:sqlite` module).

## CLI Usage

```bash
npx tsx src/cli/threadglass.ts init
npx tsx src/cli/threadglass.ts validate
npx tsx src/cli/threadglass.ts test
npx tsx src/cli/threadglass.ts diff --mitigate edge-flagship-3-bridge
```

Exit codes: `0` (all pass), `1` (rule failure or inconclusive evidence), `2` (validation/runtime error).

## Testing

`npm test` runs the deterministic engine tests, server hardening/store/auth/billing-flow tests, and SSR render tests (`src/engine/*.test.ts`, `server/*.test.ts`, `tests/*.test.ts`). No emulators or external services are required.

## Scope & Honest Limitations

- Preloaded `NORTHSTAR INDUSTRIES` workspace is a **synthetic demonstration dataset**.
- Remediations execute against isolated counterfactual workspace snapshots; live production IAM directories are not mutated.
- Local hash chains (`tg-*`, SHA-256 over canonical record payloads) provide collision-resistant local tamper-evidence rather than third-party cryptographic attestation. Webhook payloads use HMAC-SHA256 when a shared secret is provided.
- Rate limiting is store-backed when the database is available and falls back to a bounded in-process limiter; for horizontally scaled deployments use a shared persistent database disk.
- See `docs/hardening_audit.md` for the audit history and the latest architecture migration notes.

## Production deployment checklist

- Build first: `npm run build` produces `dist/` (client + `dist/server/entry-server.js`). Production refuses to start without both.
- Run with `NODE_ENV=production`, a valid `APP_URL` (e.g. `https://threadglass.aiazimara.com`), `TRUST_PROXY=1` behind a reverse proxy, and `THREADGLASS_TRUSTED_PROXY_PEERS` set to your proxy CIDRs.
- Set `THREADGLASS_DATABASE_URL` to a PostgreSQL connection string (Render PostgreSQL internal URL recommended) so accounts, sessions, workspaces, billing and audit chains are durable across redeploys/restarts. Without it the server falls back to SQLite at `THREADGLASS_DB_PATH` (use a persistent disk, e.g. `/var/data/threadglass.sqlite`, on paid instances).
- Set `THREADGLASS_PLATFORM_ADMINS` to a comma-separated list of platform admin emails; when empty, the first registered account bootstraps as platform admin.
- Leave `THREADGLASS_ALLOW_ANONYMOUS_DEMO` unset or `0` for public production sign-in enforcement.
- Set `GEMINI_API_KEY` to enable the AI Security Analyst; configure `RESEND_API_KEY` + `EMAIL_TO` for security notifications; configure `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET` for self-serve billing.
- Verify `/`, `/pricing`, `/security`, `/privacy`, `/terms`, `/app/overview`, `/api/v1/health`, `/robots.txt`, `/sitemap.xml`, `/llms.txt` and `/og-image.png` after deploy.

## Commercial billing

THREADGLASS uses `src/engine/plans.ts` as the single source of truth for plan pricing, quotas and feature gates. All surfaces (landing, pricing page, Setup Wizard, Administration, Billing, API catalog, `llms.txt` and JSON-LD) derive from that catalog, and the limits/features are enforced server-side on every endpoint and mirrored in the UI gates:

| Entitlement | Foundation | Professional | Enterprise |
| --- | --- | --- | --- |
| Price | $0 | $499/mo · $4,990/yr | $2,499/mo · $24,990/yr |
| Trial | — | 14 days | 14 days |
| Identities & resources | 1,000 | 5,000 | 50,000 |
| PathSpec invariants | 25 | 250 | 1,000 |
| Workspaces | 1 | 3 | 25 |
| Workspace members | 5 | 25 | 250 |
| Evidence retention | 365 days | 365 days | up to 730 days |
| Counterfactual Exposure Lab | — | ✓ | ✓ |
| Remediation Studio (CISO/Owner SoD) | — | ✓ | ✓ |
| Evidence Vault | — | ✓ | ✓ |
| AI Security Analyst | — | ✓ | ✓ |
| Multi-workspace cloud | — | 3 workspaces | 25 workspaces |

THREADGLASS enforces plan entitlements server-side and exposes owner-only billing flows:

- `GET /api/v1/billing/plans` — public catalog with monthly/annual quotes.
- `GET /api/v1/billing/summary?tenantId=...` — effective plan, entitlements, usage evaluation, payment method, invoices and billing events.
- `POST /api/v1/billing/checkout` — initialize Paystack Checkout (card, bank transfer, USSD, mobile money, bank) in USD/NGN/GHS/KES/ZAR, with prorated plan-change charges and renewal transactions.
- `POST /api/v1/billing/verify` — verify a Paystack transaction on callback and activate/renew the workspace idempotently (amount and currency are checked against the stored transaction before activation).
- `POST /api/v1/billing/trial` — start a one-time 14-day Professional/Enterprise trial (expires back to Foundation).
- `POST /api/v1/billing/subscription/change|cancel|resume` — plan changes, period-end or immediate cancellation, and renewal resume.
- `POST /api/v1/billing/usage` — client usage metering with warning/exceeded event transitions.
- `POST /api/v1/pathspec/rules` — server-mediated PathSpec rule save enforcing the plan's invariant limit, immutable authorship fields and editor roles.
- `POST /api/v1/integrations/import` — verified tenant imports enforce the plan identity cap against stored usage (`tenantId` required for cloud imports).
- `POST /api/v1/workspace/:tenantId/simulations` and `/remediations` — server-mediated saves gated to Professional+ (`counterfactualLab`, `remediationStudio`).
- `PATCH /api/v1/workspace/:tenantId/remediations/:id` — remediation lifecycle transitions with role checks.
- `PATCH /api/v1/tenants/:tenantId/settings` — name, retention and AI toggle with plan-capped retention and AI entitlement checks.
- `GET /api/v1/workspace/:tenantId/hydrate` — returns workspace rules, simulations, remediations and (Professional+) evidence/audit records filtered by the plan-capped retention window.
- `POST /api/v1/billing/webhook` — HMAC-SHA512-verified Paystack webhook with event idempotency (`paystackEvents`) handling `charge.success`, `charge.failed`, `subscription.create/not_renew/enable/disable`, `invoice.create/update/payment_failed`, refunds and disputes.
- `POST /api/v1/tenants/:tenantId/plan` — platform-admin plan override (comp/manual provisioning).

Paystack keys are optional: without `PAYSTACK_SECRET_KEY` the platform still enforces entitlements, trials and admin-provisioned plans while checkout answers `503 billing_not_configured`. Configure `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET`; point the Paystack webhook to `https://<host>/api/v1/billing/webhook` for all transaction/subscription/invoice/refund/dispute events.

Billing state lives in the server-owned document store (PostgreSQL in production, SQLite locally): `tenants/{id}/billing/state`, `tenants/{id}/billing/usage`, `tenants/{id}/invoices`, `tenants/{id}/billingEvents`, plus top-level `billingTransactions`, `billingCustomers`, `billingSubscriptions`, `billingInvoices`, `paystackEvents`. Clients have no direct database access; all reads flow through the authenticated API.

## Accounts, sessions & data

- `POST /api/v1/auth/register` — create an account (email, password ≥ 8 chars, optional display name). Sets an HttpOnly `__Host-tg_session` cookie (Secure; legacy `tg_session` in insecure local dev).
- `POST /api/v1/auth/login` / `POST /api/v1/auth/logout` / `GET /api/v1/auth/me` — session lifecycle.
- `POST /api/v1/auth/password` — change password and rotate all sessions.
- Sessions are opaque 256-bit tokens stored hashed (SHA-256) with a 30-day expiry and server-side revocation; the cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` (`__Host-tg_session`) in production. CLI/API clients may alternatively send `Authorization: Bearer <session-token>`.
- Anonymous demo mode (`THREADGLASS_ALLOW_ANONYMOUS_DEMO=1`) keeps the synthetic NORTHSTAR workspace usable without an account outside production; production requires sign-in by default.
