import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Compass,
  FileCode2,
  GitBranch,
  Layers,
  Lock,
  Network,
  Play,
  ShieldCheck,
  Sliders,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { ThreadglassLogo } from './ThreadglassLogo';
import { TopologyHero3D } from './TopologyHero3D';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  SEED_EDGES,
  SEED_INTEGRATIONS,
  SEED_NODES,
  SEED_PATHSPEC_RULES,
} from '../engine/seed';
import { evaluatePathSpecRule } from '../engine/pathspec';

export const LandingPage: React.FC = () => {
  const { enterWorkspace, handleSignIn, user } = useWorkspace();
  const [proofMitigated, setProofMitigated] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  // Evaluate the live deterministic PathSpec engine instead of displaying
  // hardcoded demo verdicts on the landing showcase.
  const proof = useMemo(() => {
    const targetRule =
      SEED_PATHSPEC_RULES.find((r) => r.id === 'deny-reporting-agent-prod-ledger') ??
      SEED_PATHSPEC_RULES[0];
    const preservationRule =
      SEED_PATHSPEC_RULES.find((r) => r.id === 'allow-reporting-agent-staging-mart') ??
      SEED_PATHSPEC_RULES.find((r) => r.condition.type === 'reachable');
    const mitigatedEdgeIds = proofMitigated ? ['edge-flagship-3-bridge'] : [];
    const targetResult = evaluatePathSpecRule(targetRule, SEED_NODES, SEED_EDGES, {
      mitigatedEdgeIds,
    });
    const preservationResult = preservationRule
      ? evaluatePathSpecRule(preservationRule, SEED_NODES, SEED_EDGES, {
          mitigatedEdgeIds,
        })
      : null;
    const shortestHops =
      targetResult.pathsFound.length > 0
        ? Math.min(...targetResult.pathsFound.map((p) => p.hops))
        : 0;
    return { targetResult, preservationResult, shortestHops };
  }, [proofMitigated]);

  const handleSignInClick = async (): Promise<void> => {
    if (signingIn) return;
    setSigningIn(true);
    try {
      await handleSignIn();
    } finally {
      if (mountedRef.current) setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1012] text-[#E9E7DF] tg-contour-bg">
      <a
        href="#top"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-3 focus:py-2 focus:rounded-md focus:bg-[#E99A65] focus:text-[#0B1012] focus:text-xs focus:font-semibold"
      >
        Skip to content
      </a>
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#293638] bg-[#0B1012]/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-5 h-16 flex items-center justify-between gap-3 sm:gap-6">
          <a href="#top" className="shrink-0 min-w-0">
            <ThreadglassLogo size="md" animated />
          </a>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-7 text-sm text-[#A3B1AC]">
            <a href="#capabilities" className="hover:text-[#E9E7DF] transition-colors whitespace-nowrap">
              Capabilities
            </a>
            <a href="#pathspec-proof" className="hover:text-[#E9E7DF] transition-colors whitespace-nowrap">
              PathSpec
            </a>
            <a href="#architecture" className="hover:text-[#E9E7DF] transition-colors whitespace-nowrap">
              Architecture
            </a>
            <a href="#plans" className="hover:text-[#E9E7DF] transition-colors whitespace-nowrap">
              Plans
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {!user && (
              <button
                type="button"
                onClick={handleSignInClick}
                disabled={signingIn}
                className="hidden sm:inline-flex px-3 py-2 rounded-md border border-[#293638] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF]/60 hover:bg-[#11191B] disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                Sign in
              </button>
            )}
            <button
              type="button"
              onClick={() => enterWorkspace('overview')}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors whitespace-nowrap"
            >
              <span className="hidden sm:inline">Open Workspace</span>
              <span className="sm:hidden">Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        {/* Mobile section navigation */}
        <nav
          aria-label="Sections"
          className="md:hidden border-t border-[#293638]/70 overflow-x-auto"
        >
          <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-4 text-xs text-[#A3B1AC] whitespace-nowrap">
            <a href="#capabilities" className="py-1 hover:text-[#E9E7DF]">Capabilities</a>
            <a href="#pathspec-proof" className="py-1 hover:text-[#E9E7DF]">PathSpec</a>
            <a href="#architecture" className="py-1 hover:text-[#E9E7DF]">Architecture</a>
            <a href="#plans" className="py-1 hover:text-[#E9E7DF]">Plans</a>
            {!user && (
              <button
                type="button"
                onClick={handleSignInClick}
                disabled={signingIn}
                className="py-1 text-[#E99A65] disabled:opacity-40"
              >
                Sign in
              </button>
            )}
          </div>
        </nav>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-5 pt-12 pb-16 lg:pt-16 lg:pb-24">
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="text-xs font-mono uppercase tracking-[0.14em] text-[#E99A65]">
                Identity Attack-Path Intelligence · Signal Cartography
              </div>

              <h1 className="text-3xl sm:text-5xl font-display font-semibold tracking-tight text-[#E9E7DF] leading-[1.08]">
                See where a single compromised identity can travel.
              </h1>

              <p className="text-base text-[#A3B1AC] leading-relaxed max-w-xl">
                THREADGLASS maps transitive trust across humans, AI agents, MCP bridges, OAuth grants,
                and service accounts. Simulate compromise blast radius before incidents happen and
                prove least-privilege fixes with executable PathSpec tests.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => enterWorkspace('counterfactual')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-md bg-[#E99A65] text-[#0B1012] text-sm font-semibold hover:bg-[#e58a4d] transition-colors"
                >
                  <Play className="w-4 h-4" />
                  <span>Launch Exposure Lab</span>
                </button>
                <button
                  type="button"
                  onClick={() => enterWorkspace('thread-map')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-md border border-[#293638] bg-[#11191B] text-[#E9E7DF] text-sm font-medium hover:border-[#86C7CF]/60 hover:bg-[#182326] transition-colors"
                >
                  <Network className="w-4 h-4 text-[#86C7CF]" />
                  <span>Explore Thread Map</span>
                </button>
              </div>

              <p className="text-xs text-[#A3B1AC] pt-2 border-t border-[#293638]">
                Interactive preview preloaded with{' '}
                <span className="font-mono text-[#E9E7DF]">NORTHSTAR INDUSTRIES</span> synthetic
                demonstration data · {SEED_NODES.length} graph nodes · {SEED_EDGES.length} typed
                permission edges · {SEED_PATHSPEC_RULES.length} PathSpec invariants ·{' '}
                {SEED_INTEGRATIONS.length} connectors.
              </p>
            </div>

            <div className="lg:col-span-6">
              <TopologyHero3D />
            </div>
          </div>
        </section>

        {/* Interactive PathSpec Proof Showcase */}
        <section
          id="pathspec-proof"
          className="border-y border-[#293638] bg-[#11191B]/70 py-16"
        >
          <div className="max-w-7xl mx-auto px-5 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-mono uppercase tracking-[0.14em] text-[#86C7CF]">
                  Flagship Innovation · PathSpec Security Regression Tests
                </div>
                <h2 className="text-2xl sm:text-3xl font-display font-semibold text-[#E9E7DF]">
                  Verify reachability invariants before and after remediation.
                </h2>
                <p className="text-sm text-[#A3B1AC]">
                  Static checklists decay the moment a new MCP bridge or OAuth delegation is added.
                  PathSpec asserts deterministic reachability invariants while preserving legitimate access.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setProofMitigated((v) => !v)}
                className={`px-4 py-2.5 rounded-md text-xs font-semibold border transition-colors shrink-0 ${
                  proofMitigated
                    ? 'border-[#BCE4D3]/60 bg-[#182326] text-[#BCE4D3]'
                    : 'border-[#E99A65] bg-[#E99A65] text-[#0B1012]'
                }`}
              >
                {proofMitigated
                  ? 'Reset Baseline Attack Path'
                  : 'Simulate Fix: Sever Legacy ETL AssumeRole'}
              </button>
            </div>

            {/* Interactive Chain Strip */}
            <div className="rounded-xl border border-[#293638] bg-[#0B1012] p-5 space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#11191B] text-[#86C7CF]">
                  Maya Chen (BI Analyst)
                </span>
                <span className="text-[#A3B1AC]">—INVOKES→</span>
                <span className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#11191B] text-[#E99A65]">
                  Nexus Reporting Agent
                </span>
                <span className="text-[#A3B1AC]">—CONNECTS_TO→</span>
                <span className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#11191B] text-[#E8BF73]">
                  MCP Warehouse Bridge
                </span>
                <span
                  className={
                    proofMitigated
                      ? 'line-through text-[#BCE4D3]'
                      : 'text-[#F07167] font-semibold'
                  }
                >
                  —ASSUMES_ROLE→
                </span>
                <span
                  className={`px-2.5 py-1.5 rounded border ${
                    proofMitigated
                      ? 'border-[#293638] bg-[#11191B] text-[#A3B1AC] line-through'
                      : 'border-[#F07167]/60 bg-[#182326] text-[#F07167]'
                  }`}
                >
                  svc-etl-legacy-sync
                </span>
                <span className="text-[#A3B1AC]">—WRITES→</span>
                <span className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#11191B] text-[#E9E7DF]">
                  Production Customer Records
                </span>
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <pre className="rounded-lg border border-[#293638] bg-[#11191B] p-4 text-xs font-mono text-[#E9E7DF] overflow-x-auto leading-relaxed">
{`id: deny-reporting-agent-prod-ledger
name: Prevent AI Reporting Agent access to Production Customer Records
subject:
  identity: nexus-reporting-agent
target:
  resource: prod-customer-ledger
condition:
  type: unreachable
  maximum_hops: 8
  environment: production
verification:
  require_evidence: true
  include_indirect_access: true`}
                </pre>

                <div className="rounded-lg border border-[#293638] bg-[#11191B] p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-[#293638] pb-3">
                      <span className="text-xs font-mono text-[#A3B1AC]">
                        Invariant 1 · Production Ledger Isolation
                      </span>
                      {proof.targetResult.outcome === 'PASS' ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#BCE4D3]">
                          <CheckCircle2 className="w-4 h-4" />
                          PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#F07167]">
                          <XCircle className="w-4 h-4" />
                          {proof.targetResult.outcome} ({proof.shortestHops} hops)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#A3B1AC] leading-relaxed">
                      {proof.targetResult.reason}
                    </p>
                  </div>

                  <div className="rounded border border-[#293638] bg-[#0B1012] p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-[#E9E7DF]">
                        Preservation Check · Staging Analytics Mart
                      </div>
                      <div className="text-[11px] text-[#A3B1AC]">
                        nexus-reporting-agent → bi-read-replica-proxy → staging-analytics-mart
                      </div>
                    </div>
                    {proof.preservationResult?.outcome === 'PASS' ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#BCE4D3]">
                        <CheckCircle2 className="w-4 h-4" />
                        PASS
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#E8BF73]">
                        <XCircle className="w-4 h-4" />
                        {proof.preservationResult?.outcome ?? 'INCONCLUSIVE'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5 Connected Capabilities */}
        <section id="capabilities" className="max-w-7xl mx-auto px-5 py-16 space-y-10">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-[0.14em] text-[#E99A65]">
              Connected Security Workflow
            </div>
            <h2 className="text-2xl sm:text-3xl font-display font-semibold text-[#E9E7DF]">
              One unified identity graph powering analysis, simulation, and proof.
            </h2>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                Icon: Network,
                title: 'Thread Map',
                desc: 'Interactive multi-layer topology tracing humans, AI agents, MCP bridges, OAuth grants, and cloud roles with direct evidence inspection.',
                page: 'thread-map' as const,
              },
              {
                Icon: GitBranch,
                title: 'Counterfactual Exposure Lab',
                desc: 'Select any compromised principal, scrub hop-by-hop propagation playback, and toggle candidate fixes to measure blast-radius reduction.',
                page: 'counterfactual' as const,
              },
              {
                Icon: FileCode2,
                title: 'PathSpec Studio & CLI',
                desc: 'Author YAML reachability invariants with PASS / FAIL / INCONCLUSIVE / ERROR semantics—never mistaking missing data for passing security.',
                page: 'pathspec' as const,
              },
              {
                Icon: ShieldCheck,
                title: 'Safe Remediation Studio',
                desc: 'Simulate least-privilege diffs before approval, enforce separation of duties, verify operational preservation, and attach rollback instructions.',
                page: 'remediation' as const,
              },
              {
                Icon: Sparkles,
                title: 'Evidence-Grounded AI Analyst',
                desc: 'Gemini-powered security reasoning constrained by deterministic graph tools, separating confirmed evidence from inferred links and gaps.',
                page: 'findings' as const,
              },
              {
                Icon: Lock,
                title: 'Tamper-Evident Evidence Vault',
                desc: 'Hash-chained audit trail with on-demand integrity verification and exportable JSON/CSV/printable reports linking every edge and verdict to source snapshots.',
                page: 'evidence' as const,
              },
              {
                Icon: Box,
                title: '3D Telemetry Hub',
                desc: 'Spatial service topology with live simulated latency, throughput, and fault-injection controls tied to your real mitigation state.',
                page: 'telemetry-3d' as const,
              },
              {
                Icon: Sliders,
                title: 'Guided Setup Wizard',
                desc: 'Provision a workspace, choose connectors, tune hop bounds, and materialize starter PathSpec invariants in a five-step flow.',
                page: 'config-wizard' as const,
              },
              {
                Icon: Layers,
                title: 'Capabilities Suite',
                desc: 'Hygiene scanner, threat-hunt library, compliance mappings, policy artifacts, alert rules, webhooks, and posture snapshots in one console.',
                page: 'capabilities' as const,
              },
              {
                Icon: Compass,
                title: 'Onboarding Hub & Tour',
                desc: 'Role-based checklists, a seven-stage guided product tour, invited-teammate tracking, and starter playbooks that get a new operator productive fast.',
                page: 'onboarding' as const,
              },
            ].map((cap) => (
              <button
                key={cap.title}
                type="button"
                onClick={() => enterWorkspace(cap.page)}
                className="text-left rounded-xl border border-[#293638] bg-[#11191B] p-5 hover:border-[#E99A65]/60 hover:bg-[#182326] transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <cap.Icon className="w-5 h-5 text-[#E99A65]" />
                  <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                    {cap.title}
                  </h3>
                  <p className="text-xs text-[#A3B1AC] leading-relaxed">{cap.desc}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#86C7CF]">
                  Open module <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Architecture & Security Trust Model */}
        <section
          id="architecture"
          className="border-y border-[#293638] bg-[#11191B]/50 py-14"
        >
          <div className="max-w-7xl mx-auto px-5 grid md:grid-cols-3 gap-6">
            <div className="space-y-2">
              <div className="text-xs font-mono text-[#E99A65]">01 · DETERMINISTIC CORE</div>
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Bounded Graph Traversal & 8-Factor Risk
              </h3>
              <p className="text-xs text-[#A3B1AC] leading-relaxed">
                Path discovery, blast-radius computation, and risk scoring run through typed,
                unit-tested algorithms—not opaque scores or ungrounded LLM guesses.
              </p>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-mono text-[#86C7CF]">02 · ZERO FABRICATED VERDICTS</div>
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Evidence Integrity & Injection Defense
              </h3>
              <p className="text-xs text-[#A3B1AC] leading-relaxed">
                Untrusted identity metadata is sanitized before AI reasoning, credentials are
                masked, and missing connector telemetry yields INCONCLUSIVE rather than PASS.
              </p>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-mono text-[#BCE4D3]">03 · SIMULATION FIRST</div>
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Safe Remediation & Rollback Contracts
              </h3>
              <p className="text-xs text-[#A3B1AC] leading-relaxed">
                Demonstrates change impact on isolated counterfactual snapshots with CISO/Owner
                separation-of-duties approval without claiming live production mutation.
              </p>
            </div>
          </div>
        </section>

        {/* Commercial Tiers */}
        <section id="plans" className="max-w-7xl mx-auto px-5 py-16 space-y-8">
          <div className="space-y-2">
            <div className="text-xs font-mono uppercase tracking-[0.14em] text-[#A3B1AC]">
              Workspace Architecture Tiers
            </div>
            <h2 className="text-2xl font-display font-semibold text-[#E9E7DF]">
              Built for teams starting with visibility and scaling to continuous invariants.
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            {[
              {
                name: 'Foundation',
                badge: 'Visibility',
                price: '$0',
                priceNote: 'Free · visibility & inventory',
                desc: 'Identity universe inventory, 2D Thread Map, and transparent 8-factor path risk scoring.',
                items: [
                  'Up to 1,000 identities & resources',
                  '25 PathSpec invariants · 5 members',
                  'JSON snapshot ingestion adapter',
                  'CSV & Executive risk reporting',
                ],
              },
              {
                name: 'Professional',
                badge: 'Simulation & PathSpec',
                price: '$499',
                priceNote: '/mo · $4,990/yr · 14-day trial',
                desc: 'Counterfactual Exposure Lab, PathSpec YAML tests, CI/CD JSON output, and AI Security Analyst.',
                items: [
                  'Up to 5,000 identities & 250 PathSpec invariants',
                  'Counterfactual hop-by-hop playback',
                  'AI Security Analyst & MCP bridge analysis',
                  '3 workspaces · 25 members',
                ],
                featured: true,
              },
              {
                name: 'Enterprise',
                badge: 'Governance & Assurance',
                price: '$2,499',
                priceNote: '/mo · $24,990/yr · 14-day trial',
                desc: 'Multi-workspace isolation, RBAC separation of duties, retention controls, and hash-chained vault.',
                items: [
                  'Up to 50,000 identities & 1,000 invariants',
                  '25 workspaces · 250 members',
                  'CISO/Owner approval enforcement',
                  'Tamper-evident evidence & audit exports',
                ],
              },
            ].map((tier) => (
              <div
                key={tier.name}
                className={`rounded-xl border p-6 space-y-4 ${
                  tier.featured
                    ? 'border-[#E99A65]/70 bg-[#182326]'
                    : 'border-[#293638] bg-[#11191B]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-display font-semibold text-[#E9E7DF]">
                    {tier.name}
                  </h3>
                  <span className="text-xs font-mono text-[#E99A65]">{tier.badge}</span>
                </div>
                <p className="text-xs text-[#A3B1AC] leading-relaxed">{tier.desc}</p>
                <div className="pt-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-2xl font-display font-semibold text-[#E9E7DF]">{tier.price}</span>
                    <span className="text-[11px] text-[#A3B1AC]">{tier.priceNote}</span>
                  </div>
                </div>
                <ul className="space-y-2 pt-2 border-t border-[#293638] text-xs text-[#E9E7DF]">
                  {tier.items.map((it) => (
                    <li key={it} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#BCE4D3] shrink-0 mt-0.5" />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-xl border border-[#293638] bg-[#11191B] p-5">
            <div className="space-y-1">
              <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                Evaluate THREADGLASS on your own identity graph.
              </h3>
              <p className="text-xs text-[#A3B1AC] leading-relaxed">
                Start in the synthetic NORTHSTAR workspace, then provision a workspace and project a
                read-only identity snapshot through the JSON import adapter.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => enterWorkspace('billing')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors"
              >
                <span>View Plans &amp; Billing</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => enterWorkspace('overview')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-[#293638] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF]/60 hover:bg-[#182326] transition-colors"
              >
                <span>Open Workspace</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <a
                href="https://aiazimara.com/contact/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md border border-[#293638] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF]/60 hover:bg-[#182326] transition-colors"
              >
                <span>Talk to the team</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#293638] py-8 px-5">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#A3B1AC]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ThreadglassLogo size="sm" />
            <span aria-hidden="true" className="text-[#293638]">·</span>
            <span>Identity Attack-Path Intelligence &amp; PathSpec Assurance</span>
          </div>
          <div className="flex flex-col sm:items-end gap-1">
            <div>
              Synthetic demonstration environment (NORTHSTAR INDUSTRIES) · No live production credentials modified
            </div>
            <div className="flex items-center gap-3">
              <a
                href="https://aiazimara.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#E9E7DF] transition-colors"
              >
                AI AZIMARA
              </a>
              <a
                href="https://aiazimara.com/contact/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#E9E7DF] transition-colors"
              >
                Contact
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
