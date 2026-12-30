# THREADGLASS Fullstack Hardening, Audit & Polish Report

Date: 2026-12-21

## Scope

Audited the full stack: deterministic graph/risk/PathSpec engine and tests, React workspace context and all primary views/components, Express API and email notifier, Firebase client sync helpers, Firestore security rules, build/test tooling, and environment documentation.

## Priority Findings Fixed

### Correctness & Data Integrity

| Finding | Fix |
| --- | --- |
| Evidence/audit hash chains broke on append: seed chains were oldest-first while new records were prepended linking to index 0, and hashes did not cover record content. | Canonical newest-first chain order; hashes now cover canonical record payloads; append uses the current head hash and canonical payload; `verifyEvidenceChain` / `verifyAuditChain` recompute both payload and digest. |
| Evidence freshness was computed but omitted from the 8-factor path risk score. | All 8 factors now participate in normalized weights; inferred/unevidenced paths score lower. |
| Finding recommendations picked the final ledger edge (`edge-flagship-4-ledger`) instead of the intermediate bridge. | `selectRecommendedBreakEdge` prefers intermediate delegation/assume-role/connect edges; flagship finding now recommends `edge-flagship-3-bridge`. |
| Importing JSON snapshots did not re-evaluate PathSpec invariants against the projected graph. | Import now re-runs enabled PathSpec invariants immediately and appends execution history. |
| `simulateRemediation` could crash with a non-null assertion when no unreachable rule exists; apply verification treated a missing target rule as verified. | Explicit guard and strict target-rule verification. |
| Saved counterfactual scenarios restored identity/type/hops but dropped their mitigation set. | Added `applyMitigationSet`; saved scenario restore now applies its `mitigatedEdgeIds` atomically. |
| `savePathSpecRuleToCloud` always used `setDoc` with a new `createdAt`, violating Firestore update rules on the second save. | Update path uses `updateDoc` preserving immutable `createdAt`/`createdBy`. |
| PathSpec builder/YAML mode drifted: "New Rule" and YAML edits did not sync the structured builder, and key fields were hidden. | Builder syncs from parsed YAML when switched; New Rule populates builder state; environment, severity, evidence, indirect-access, and enabled fields exposed. |
| AI Analyst and remediation draft flows navigated/closed even when the action failed (RBAC/cloud error). | Dialogs now check `ActionResult.ok` before closing or navigating. |

### Security Hardening

**Backend (`server.ts`, `server/httpSecurity.ts`, `server/emailNotifier.ts`)**

- Added baseline security headers: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-DNS-Prefetch-Control`, `X-Permitted-Cross-Domain-Policies`; production adds HSTS and a strict CSP compatible with Google Fonts/Firebase Auth.
- `app.disable('x-powered-by')`, `Cache-Control: no-store` + `Pragma: no-cache` on API responses.
- Same-origin guard blocks cross-site browser state-changing requests to `/api` (`403 origin_not_allowed`), allowing same-host and `APP_URL`.
- Replaced ad-hoc limiter with bounded `FixedWindowRateLimiter` instances, `RateLimit-Limit/Remaining/Reset` and `Retry-After` headers, broad API limit, route limits, and per-UID analyst limit.
- Optional `TRUST_PROXY=1` support for proxy deployments; startup warnings for missing config.
- AI analyst upstream error text is logged server-side only; client gets a generic message + correlation ID.
- Health endpoint reports version, environment, uptime, and dependency checks.
- Error boundary moved last so it also catches Vite/static errors; production refuses to start without `dist/index.html`.
- Graceful SIGTERM/SIGINT shutdown closes HTTP server and stops the email notifier timer.
- Email notifier: HTML-escapes interpolated event fields, prevents concurrent flush re-entrancy, and counts failed attempts against the hourly send budget.

**Engine & Client**

- Sanitizer strips zero-width/bidi obfuscation, more injection directives, and never exceeds its cap; redaction adds JWTs, PEM keys, Slack tokens, `sk-proj-`, GitHub tokens, Basic auth, and generic password/token assignments without stateful regex leaks.
- `canPerformAction` uses own-property lookup (blocks `constructor`/`__proto__` role bypass); approvals reject blank identities and whitespace-variant self-approval.
- Webhook endpoint validation rejects HTTP, credentials in URL, localhost/private IPv4/IPv6, non-default ports, and single-label hosts.
- CSV exports guard against spreadsheet formula injection (`= + - @`, tab/CR) and properly escape quotes/newlines; applied to Identity Universe, Evidence Vault, and Reports.
- Firestore rules: removed hardcoded personal admin email; blocked tenant plan self-upgrade and non-admin promotion to `owner`; client error diagnostics no longer log emails/provider payloads; `testConnection` no longer reports reachable on arbitrary errors.
- LocalStorage reads validate shape and fall back safely; writes tolerate quota/security errors.

### UX Polish & New Features

- **Composite Posture Score** with transparent factor breakdown and A–F grade shown in Command Overview and Reports.
- **Posture snapshot sparkline** and **Operations Quick Actions** (Run PathSpec Suite, Capture Snapshot, Build Report, Reset Mitigations).
- **Chain integrity verification banner** in Evidence Vault with per-record failure codes, head hashes, CSV export, and richer JSON export.
- **Type-specific Reports**: executive posture summary, identity exposure, agent/MCP, attack paths, PathSpec, remediation, and audit — each with tailored CSV, JSON (including posture), light preview, and print layout that hides app chrome.
- **Real Landing Page proof**: live deterministic PathSpec evaluation replaces hardcoded PASS/FAIL text; counts derive from actual seed data; added cards for 3D Telemetry Hub, Setup Wizard, Capabilities Suite, and Onboarding Hub.
- **Command Palette** now renders matching findings and runnable quick actions; backdrop click closes; Escape also closes drawers/analyst.
- **Accessibility**: keyboard-accessible Identity Universe table rows, filter-empty states with clear actions, drawer/modal Escape + backdrop close, toast `role=status`, alert button `aria-expanded`, labeled search inputs, mobile sign-in entry points.
- **Local persistence** for preferences (theme/density/operator), mitigations, watchlist, alert rules/statuses, snapshots, evidence and audit chains, plus Administration "Reset Local Workspace" control.
- **RBAC enforcement** added for counterfactual mitigation toggles/resets and PathSpec execution (blocked for observer/auditor roles with clear toast).

### Tooling & Docs

- Renamed package to `threadglass` v1.0.0, added Node >= 20 engine constraint, moved `tsx` to runtime dependencies, updated `test` to run engine + server + Firestore rule tests.
- `.env.example` documents `PORT`, `NODE_ENV`, `TRUST_PROXY`, and `API_RATE_LIMIT_PER_MIN`.
- Added 28 new tests covering integrity verification/tampering, CSV injection, posture, persistence validation, risk weighting, breakpoint selection, sanitizer/redaction, RBAC, webhook URL safety, HTTP security headers, origin guard, rate limiter, startup warnings, and Firestore rule invariants.

## Verification

- `npm run lint` (TypeScript) passes.
- `npm test` — 65 tests passing.
- `npm run build` succeeds.
- Production server smoke test: health endpoint 200 with `no-store`, `nosniff`, CSP/HSTS; PathSpec evaluation 200; cross-origin POST blocked 403; unknown API route 404 JSON; SPA + hashed JS asset served with empty `X-Powered-By`.

## Full Audit Backlog Completion (Second Pass)

After the initial hardening pass, the remaining audit backlog was addressed:

- **Cryptography**: replaced 64-bit FNV chain digests with synchronous dependency-free SHA-256 (`src/engine/crypto.ts`, verified against Node `crypto` vectors); webhook payloads now use real HMAC-SHA256 with replay-tolerance verification (`verifySignedWebhookPayload`).
- **Per-tenant isolation**: each workspace now has a validated, per-tenant persistence slice (`threadglass_tenant_slice_v2::<tenantId>`), tenant list and active tenant are persisted, `switchTenant` swaps isolated graph/rules/evidence/audit state instead of reusing global state, cloud sign-in merges local workspaces instead of dropping them, and shared invite links open the referenced tenant.
- **Cloud hydration**: signed-in users hydrate previously saved PathSpec rules, simulations, and remediation records from Firestore (previously write-only) on tenant switch/sign-in; cloud audit/evidence chains fetch the latest chain head instead of restarting at GENESIS.
- **RBAC**: added permission gates and UI disabled states for workspace settings, team invites, ownership assignment, alert rules/ack/resolve, snapshots, remediation simulation/approval/apply/rollback, scenario saving, wizard provisioning, and report/evidence/CSV exports.
- **Engine completeness**: all 8 risk factors now apply consistently to node and path scoring; findings cover all identity categories and direct critical access; graph traversal collects a wider candidate pool before truncating, honors `includeIndirect` in blast radius, keeps hop layers consistent, ignores cycles through resources, and PathSpec rejects YAML anchors/aliases, errors disabled rules, detects intermediate evidence gaps, and records preservation baseline/regressions.
- **Capability and telemetry fixes**: compliance controls use real PathSpec rule IDs and fix zero-connector/ISO A.5.15 logic; policy artifacts are sanitized against injection/traversal; threat hunts no longer mutate filters, support scanner pivots and AI-surface categories; snapshots exclude resolved findings and diff new findings/rules; telemetry topology derives core links from real graph edges, gives faults precedence over isolation, handles nullish inputs, and only isolates nodes when all connected edges are mitigated.
- **Server hardening**: token revocation checks (`verifyIdToken(token, true)`), verified-email requirement, production anonymous-demo opt-in switch, tenant membership verification for private AI Analyst tenants, 512KB JSON cap, request/headers timeouts, dynamic Vite import (Vite moved to devDependencies), and PathSpec diff baseline summaries.
- **Firestore rules**: owner-role/plan escalation protections, proposer-scoped remediation transitions, member list visibility, no hardcoded personal admin email; added `firebase.json` with emulator config. Client rule mismatches and PII logging fixed.
- **CLI/product polish**: working `--file`, `--mitigate`, `--tenant`, `--strict`, `report`, `diff` flags in `src/cli/threadglass.ts`; webhook secret input in Capabilities Suite; Thread Map and PathSpec breakpoint buttons create remediation drafts directly; wizard re-apply no longer duplicates tenants; telemetry reset only clears injected faults and derives mitigation targets per selected core node; Evidence Vault verifies retention-trimmed chains safely.

### Verification (second pass)

- `npm run lint` passes
- `npm test` — 83 tests passing
- `npm run build` succeeds
- Production server smoke test (health, headers, origin guard, rate-limit headers, auth enforcement, SPA) and Playwright UI walkthrough (Overview, Reports, Evidence Vault, persistence across reload) with zero console errors.

## Residual Risks / Follow-ups

- Rate limiting and the email queue are in-process; use Redis/PubSub or Firestore-backed queues for multi-instance deployments.
- Local hash chains are SHA-256 but unkeyed per-device tamper-evidence; a server-backed deployment should anchor chain heads in a write-only store or use server-side HMAC with KMS secrets.
- Webhook HMAC in the browser simulator is client-side; production webhook signing and delivery must move server-side with secrets in a managed vault.
- Firestore rules are verified by static assertions in `npm test`; run the Firebase Emulator with `@firebase/rules-unit-testing` in CI before production deploys (emulator config is in `firebase.json`).
- Shared invite links open the referenced tenant and show an invitation notice; full invitation acceptance/identity binding requires a server-side invite collection and email verification flow.
- Cloud evidence/audit hydration is intentionally not merged into the local device chain (separate chain heads); export/audit of cloud records should be served by a trusted server endpoint.
- Telemetry 3D/connectors remain a synthetic demonstration dataset; connect real IAM/cloud providers via the server import adapter for production data.


---

## Third Pass — Server, Cloud Sync, Rules, Mobile & Discovery (2026-12-21)

### Backend hardening
- Middleware order: `/api` origin guard + broad rate limit now run **before** `express.json`, closing the malformed/oversized-body bypass.
- Origin guard: configured `APP_URL` is authoritative and compared by full origin (scheme + host + port); without `APP_URL`, plain HTTP is only trusted for loopback dev hosts. Production warns when `APP_URL` is missing/invalid.
- AI Analyst: verified-email enforced; `local-*` / `wiz-*` prefix authorization bypass removed (client maps client-only workspaces to the explicit `northstar-demo` tenant). Membership infrastructure errors now return 503 instead of 403. `focusNodeId` / edge IDs are ID-regex validated before prompt interpolation.
- Output safety: parsed analyst JSON is recursively redacted (catches JSON-escaped credentials); upstream error text is redacted before logs/email; sanitizer NFKC-normalises full-width homoglyphs before directive filtering.
- Unconfigured Firebase Admin: routes that receive a Bearer token return 503 `auth_unavailable` instead of 401 `auth_invalid`.
- Config parsing: `PORT`, rate limits and email notifier numbers use validated positive-int parsing with safe fallbacks; `THREADGLASS_ALLOW_ANONYMOUS_DEMO` accepts 1/true/yes/on and 0/false/no/off.
- Rate limiter: expired windows are reaped before the key cap; once full of live buckets new keys share one overflow bucket instead of evicting active legitimate budgets.
- Import route: verified email required for authenticated callers; elevated identities require a signed-in verified operator; anonymous demo imports skip email notifications.
- Error boundary: status clamped to 400–599, raw provider error codes no longer reflected, logs redact secrets and omit request bodies.
- Health endpoint trimmed to `{ status, service, version, timestamp }` (no environment/configuration reconnaissance).
- Email notifier re-checks pause state between sends in a batch.

### Cloud sync & Firestore rules
- Cloud list queries (`readCloudCollection`, chain-head reads) now include `where('tenantId', '==', tenantId)` so Firestore rule-filtered list queries succeed; sorting is client-side (no composite index required).
- Remediation lifecycle transitions (simulate, approve, apply/verify, rollback) persist via `updateRemediationTransitionInCloud`; cloud `approvedBy` uses the Firebase uid; separation-of-duties check recognises hydrated uid-based proposers.
- Cloud writes are only attempted for real cloud tenant IDs (`org-*`/`t-*`), never local wizard workspaces.
- Cloud hydration merges by ID with cloud records superseding seeds/local copies; append IDs include a random suffix to avoid same-millisecond collisions; bootstrap preserves immutable `createdAt` on existing user docs; evidence category is propagated from the caller.
- Sign-out purges cached cloud tenant slices (shared-device hygiene) while retaining local-only workspaces.
- Rules: CISO can no longer create or revoke an `owner`; `integration_admin` removed from editor writes to match client RBAC; remediation apply/verify/rollback transitions allowed for tenant editors; `firebase.json` targets the named Firestore database used by the app.

### Product polish, mobile, SEO/AEO
- Mobile landing header no longer overflows; section nav row, skip link, footer brand/links, and plan evaluation CTA added.
- `.grid > * { min-width: 0 }` fixes workspace horizontal overflow on 390px phones (dashboard cards, tables, PathSpec panels).
- Added canonical/OG/Twitter/JSON-LD metadata, `robots.txt`, `sitemap.xml`, `llms.txt`, `manifest.webmanifest`, `favicon.svg` and a 1200×630 `og-image.png`.

### Residual risks (tracked)
- Plan tiers are metadata only: no billing/entitlement enforcement, and tenant creation accepts the selected plan.
- Firestore rule verification remains static assertions in `npm test`; run the Firebase Emulator suite with `@firebase/rules-unit-testing` before production deploys.
- Cloud hash-chain appends use sequential chain-head reads (Firestore web transaction API cannot query collections); move chain head writes to a server callable/Admin SDK for strict linearisation.
- Invite links remain local-only (no server-side invitation acceptance/identity binding), and `teamInvites` is not yet tenant-scoped.
- Rate limits, email queue and analyst dedupe maps are per-process; use a shared store for multi-instance deployments.
- Client persona selection remains available in local demo workspaces; cloud writes are still constrained by Firestore rules and member-role checks.

---

## Fourth Pass — Commercialization Residuals Closed (2026-12-21)

- **Plan entitlements:** added `src/engine/plans.ts` (Foundation / Professional / Enterprise limits). Cloud workspace creation and invites now go through server endpoints that assign Foundation by default and enforce `maxTenants`, `maxMembers`, and `aiAnalyst` entitlement; plan upgrades only via platform-admin `/api/v1/tenants/:tenantId/plan`; Firestore client tenant/member creates are denied; UI shows entitlements and disables plan self-upgrade.
- **Server-mediated cloud lifecycle:** `/api/v1/me/tenants`, `POST /api/v1/tenants`, tenant invite create/list/revoke, `/api/v1/invites/accept` (verified email must match invite, single-use, 7-day expiry, transactional member + membership-index creation), and `/api/v1/tenants/:tenantId/plan`.
- **Cloud chain linearisation:** `/api/v1/audit/append` performs the audit + evidence hash-chain append inside an Admin Firestore transaction against per-tenant `chainHeads/{auditLogs|evidence}` documents. Client direct writes to `auditLogs`, `evidence` and `chainHeads` are denied; original role is derived server-side from membership.
- **Email-bound invites:** invite links carry a one-time raw token (`?inviteToken=…`); only the SHA-256 hash is stored. Acceptance creates the member + per-user membership index transactionally; client team invites are tenant-scoped and revoked server-side.
- **Multi-instance rate limiting + email queue:** API limiters use Firestore transactions (`rateLimits`) with bounded in-memory fallback; the email notifier persists events to `emailEvents`, reserves the hourly Resend budget in `emailState/budget`, and shares pause state via `emailState/control` when Admin Firestore is configured.
- **Firestore Emulator rule suite:** added `tests/firestore.rules.emu.mjs` (9 emulator-backed tests) and `npm run test:rules` / `npm run test:all`; rules deploy config targets the named database.
- **Residuals intentionally remaining:** provider billing/checkout is still an external commercial process (plans are server-assigned entitlements, not payment collection); authenticated analyst per-tenant in-flight dedupe remains per-instance (rate limits are shared); legacy local device workspaces/personas remain demo-only and cannot write protected cloud collections directly.

---

## Billing provider cutover — Paystack (2026-12-21)

- Replaced the interim Stripe integration with **Paystack** (matching the rest of AI AZIMARA): Paystack transaction initialization/verification, HMAC-SHA512 webhook verification, `paystackEvents` idempotency, transaction/invoice/customer/subscription mappings, multi-currency quotes (USD, NGN, GHS, KES, ZAR), 14-day trials, renewal/upgrade proration, cancel/resume, refunds and disputes.
- Billing API: `GET /billing/plans`, `GET /billing/summary`, `POST /billing/usage`, `POST /billing/trial`, `POST /billing/checkout`, `POST /billing/verify`, `POST /billing/subscription/change|cancel|resume`, `GET /billing/invoices`, `GET /billing/events`, `POST /billing/webhook` (raw HMAC-SHA512), plus admin plan override.
- Frontend: Billing & Plan UI now speaks Paystack with currency selector, trial/pay actions, renewal/upgrade, cancellation/resume, invoices and billing event ledger. Stripe references were removed from the codebase, env template, README and llms.txt.
- Deployed live on Render `threadglass` with Paystack keys; `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET` configured in Render env.

---

## Plan entitlement alignment (2026-12-22)

- `src/engine/plans.ts` is now the single source of truth for plan pricing, quotas, retention caps and feature gates; `src/engine/billing.ts` derives `BILLING_CATALOG` from it.
- Landing pricing cards, Setup Wizard tier cards, Administration plan summary, Billing usage/feature cards and `llms.txt` / JSON-LD now show the same limits and capabilities.
- Foundation is visibility/core PathSpec only: Counterfactual Exposure Lab, Remediation Studio, Evidence Vault and AI Security Analyst are Professional+; retention is capped at 365 days on Foundation/Professional and 730 days on Enterprise.
- Enforcement: server-mediated PathSpec rule save counts invariants; import API and client check identity caps; invites and invite acceptance check member caps; new workspaces inherit the owner's highest effective plan when within its workspace cap; Firestore rules gate simulation/remediation writes to Professional+ and cap retention days.

---

## Firebase removal, SSR hybrid, error/loading boundaries & entitlement alignment (2026-12-30)

### Firebase fully removed → first-party backend
- Deleted irebase, irebase-admin, @firebase/* dependencies, irebase-applet-config.json, irebase.json, irestore.rules, irebase-blueprint.json, the Firestore emulator suites and the client SDK modules under src/firebase/.
- Added server/store.ts: a dependency-free SQLite document store (Node `node:sqlite`) implementing the collection/doc/query/batch/transaction/serverTimestamp surface the server needs. Data lives in `THREADGLASS_DB_PATH` (default `./data/threadglass.sqlite`, git-ignored).
- Added server/auth.ts: first-party email/password accounts (salted scrypt hashes, `timingSafeEqual`), opaque 256-bit session tokens stored as SHA-256 hashes, HttpOnly SameSite=Lax (Secure in production) `tg_session` cookies, Bearer support for API clients, session revocation and password rotation. Platform admins come from `THREADGLASS_PLATFORM_ADMINS`; the first registered account bootstraps admin when the list is empty.
- New auth API: `POST /api/v1/auth/register|login|logout|password`, `GET /api/v1/auth/me`.
- Workspace persistence is now fully server-mediated. Added `GET /api/v1/workspace/:tenantId/hydrate`, `POST /api/v1/workspace/:tenantId/simulations`, `POST /api/v1/workspace/:tenantId/remediations`, `PATCH /api/v1/workspace/:tenantId/remediations/:remediationId` and `PATCH /api/v1/tenants/:tenantId/settings`. The client (src/lib/workspaceApi.ts, src/lib/authClient.ts, src/lib/billingApi.ts) never touches a database directly.
- Replaced the Google sign-in button with a themed email/password `AuthModal` (sign in / create account) wired to the new session endpoints; `WorkspaceContext` consumes the first-party auth client.
- Production CSP no longer allow-lists Firebase/Google origins; inline JSON-LD is allow-listed by SHA-256 hash computed from the built `index.html`.

### Hybrid SSR + CSR
- Added `src/entry-server.tsx` (`renderToString` with route-aware status/head) and `src/entry-client.tsx` (`hydrateRoot` for public pages, clean `createRoot` for the authenticated workspace), plus shared route helpers in `src/lib/routes.ts`.
- SSR routes: `/` (landing), `/pricing`, `/security`, `/privacy`, `/terms`; `/app` and `/app/<page>` render the workspace shell as `noindex`; unknown routes return HTTP 404 with a themed page. Production build now emits both the client bundle and `dist/server/entry-server.js`.
- Workspace pages are deep-linkable (`/app/overview` … `/app/admin`) with History API sync, back/forward support and preserved query parameters (invite tokens, billing callbacks).
- Public content pages (src/components/PublicPages.tsx) cover security, privacy, terms, pricing and 404 with the THREADGLASS palette.

### Error & loading boundaries
- `src/lib/errors.ts`: central error catalog mapping server codes, auth errors, plan/billing errors, network/timeout/abort/offline and chunk-load failures to customer-friendly titles, messages and next actions.
- `src/lib/apiClient.ts`: shared fetch wrapper (same-origin cookies, timeout, envelope parsing, safe message handling) used by billing and workspace APIs.
- `ErrorBoundary` rewritten with themed `fullscreen` / `page` / `section` / `inline` variants, correlation IDs, retry/reload/home/sign-in/upgrade actions, copy-diagnostics, dev-only details, `resetKeys` and one-shot chunk-load recovery.
- `AsyncBoundary` + themed skeleton primitives (`PageSkeleton`, `SectionSkeleton`, `CardSkeleton`, `TableSkeleton`, `InlineSpinner`, `TopProgressBar`, `LoadingState`) with shimmer/spinner CSS and reduced-motion support.
- All 16 workspace views are now `React.lazy` code-split and wrapped per page in `AsyncBoundary`. Auth bootstrap and tenant hydration drive the top progress bar.
- `GlobalErrorListeners` surfaces unhandled errors/rejections as friendly toasts (deduplicated) and shows an offline banner.

### Entitlement alignment & business-logic fixes
- UI plan gates now sync with the server's effective plan after billing summary refresh (`syncTenantPlan`), so trials, expiry and webhook-driven changes cannot leave the UI and API disagreeing.
- Server enforcement added for simulation/remediation saves and remediation transitions (plan features `counterfactualLab` / `remediationStudio` + editor roles), workspace settings (retention capped by plan, AI toggle requires `aiAnalyst`), and evidence/audit hydration gated by `evidenceVault` and filtered by the plan-capped retention window.
- Workspace creation/invite/PathSpec/import/AI analyst limits continue to be enforced server-side from the same plan catalog.

### Tests
- Added `tests/store.test.ts` (CRUD/merge/query/batch/transaction/increment), `tests/auth.test.ts` (scrypt hashing, bootstrap admin, validation, session revocation, password rotation), `tests/billing.flow.test.ts` (fulfillment, idempotency, amount/currency mismatch, renewal, failed payment, trial expiry, webhook HMAC) and `tests/ssr.test.ts` (landing/public/workspace/404 SSR output).
