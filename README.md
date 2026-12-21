# THREADGLASS

> **See where a single compromised identity can travel.**  
> Identity Attack-Path Intelligence, Counterfactual Exposure Simulation, and Executable PathSpec Assurance.

## What THREADGLASS Does

THREADGLASS models transitive trust across human users, privileged roles, autonomous AI agents, sub-agents, MCP servers, OAuth grants, API tokens, service accounts, and protected cloud/SaaS resources inside a unified identity graph.

Instead of presenting isolated permission lists, THREADGLASS provides:

1. **Thread Map**: Interactive 2D graph visualization (`@xyflow/react`) tracing direct and indirect trust edges, confidence levels (`confirmed`, `inferred`, `simulated`), expired active grants, and multi-hop reachability.
2. **Counterfactual Exposure Lab**: Blast-radius simulation with hop-by-hop propagation playback and baseline-vs-mitigated comparison.
3. **PathSpec Studio & CLI**: Executable YAML reachability invariants (`PASS`, `FAIL`, `INCONCLUSIVE`, `ERROR`) that treat missing source evidence as `INCONCLUSIVE` rather than silently passing.
4. **Evidence-Grounded AI Security Analyst**: Gemini Interactions API (`ai.interactions.create`) reasoning backed by deterministic read-only graph tools, untrusted-metadata sanitization, and credential redaction.
5. **Safe Simulation Remediation Studio**: 8-stage counterfactual mitigation workflow (`DISCOVER → ANALYZE → PROPOSE → SIMULATE → REVIEW → APPROVE → APPLY → VERIFY`) enforcing CISO/Owner separation of duties and legitimate-access preservation checks.
6. **Evidence Vault, Integrations & Reports**: Hash-chained local tamper-evident audit records, JSON snapshot ingestion (`POST /api/v1/integrations/import`), and CSV/JSON/printable reports.

## Architecture & Security Model

- **Frontend**: React 19, Vite, Tailwind CSS v4, `@xyflow/react`, Three.js (`TopologyHero3D` landing showcase).
- **Deterministic Engine (`src/engine/`)**: Bounded DFS/BFS traversal (`graph.ts`), transparent 8-factor risk scoring (`risk.ts`), safe YAML parsing via `js-yaml` `JSON_SCHEMA` + `zod` (`pathspec.ts`), sanitization/redaction/RBAC (`security.ts`).
- **Backend (`server.ts`)**: Express + Vite middleware server exposing `/api/v1/health`, `/api/v1/pathspec/evaluate`, `/api/v1/integrations/import`, and `/api/v1/ai/analyst`.
- **Persistence**: Firebase Authentication + Cloud Firestore with tenant-scoped security rules (`firestore.rules`).

## Local Development

```bash
npm install
npm run test
npx tsx src/cli/threadglass.ts test
npm run dev
```

Set `GEMINI_API_KEY` in environment secrets to enable live AI Security Analyst reasoning.

## CLI Usage

```bash
npx tsx src/cli/threadglass.ts init
npx tsx src/cli/threadglass.ts validate
npx tsx src/cli/threadglass.ts test
npx tsx src/cli/threadglass.ts diff --mitigate edge-flagship-3-bridge
```

Exit codes: `0` (all pass), `1` (rule failure or inconclusive evidence), `2` (validation/runtime error).

## Scope & Honest Limitations

- Preloaded `NORTHSTAR INDUSTRIES` workspace is a **synthetic demonstration dataset**.
- Remediations execute against isolated counterfactual workspace snapshots; live production IAM directories are not mutated.
- Local hash chains (`tg-*`) provide local tamper-evidence rather than third-party cryptographic attestation.
