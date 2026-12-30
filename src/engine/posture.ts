import type {
  ExposureFinding,
  GraphEdge,
  GraphNode,
  IntegrationConnector,
  PathSpecExecutionResult,
  PathSpecRule,
  Severity,
} from './types';

export interface PostureFactor {
  id: 'exposure' | 'pathspec' | 'hygiene' | 'telemetry';
  label: string;
  score: number;
  weight: number;
  detail: string;
}

export type PostureGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface PostureScoreResult {
  score: number;
  grade: PostureGrade;
  label: string;
  summary: string;
  factors: PostureFactor[];
}

export interface PostureInput {
  findings: ExposureFinding[];
  rules: PathSpecRule[];
  latestResults: Record<string, PathSpecExecutionResult>;
  nodes: GraphNode[];
  edges: GraphEdge[];
  integrations: IntegrationConnector[];
}

const clampScore = (value: number): number => {
  // NaN must never survive the clamp: Math.min/max propagate it and the score
  // would stay non-numeric. Coerce non-finite input to 0 (fail-closed floor).
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(100, Math.max(0, n)));
};

export function postureGrade(score: number): { grade: PostureGrade; label: string } {
  // NaN falls through every comparison and would render grade F with a
  // non-numeric score; coerce it to 0 so the grade stays fail-closed numeric.
  const s = Number.isFinite(score) ? score : 0;
  if (s >= 85) return { grade: 'A', label: 'Hardened' };
  if (s >= 70) return { grade: 'B', label: 'Strong' };
  if (s >= 55) return { grade: 'C', label: 'Fair' };
  if (s >= 40) return { grade: 'D', label: 'Elevated Risk' };
  return { grade: 'F', label: 'Critical' };
}

/** Coerce non-finite numbers (NaN) to 0 so scores stay numeric; `?? 0` alone
 * keeps NaN because nullish coalescing only skips null/undefined. */
const finiteNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/**
 * Transparent 4-pillar workspace posture score (0-100, higher = safer).
 *
 * - Exposure (40%): open finding severity mix + mean finding risk.
 * - PathSpec assurance (25%): passing invariants, inconclusive counts half.
 * - Identity hygiene (20%): unowned + stale/orphaned identities.
 * - Telemetry coverage (15%): average connector coverage.
 */
export function computeWorkspacePosture(input: PostureInput): PostureScoreResult {
  const findings = (input?.findings ?? []).filter(Boolean);
  const rules = (input?.rules ?? []).filter(Boolean);
  const latestResults = input?.latestResults ?? {};
  const nodes = (input?.nodes ?? []).filter(Boolean);
  const integrations = (input?.integrations ?? []).filter(Boolean);

  // 1. Exposure pillar
  const severityWeights: Record<Severity, number> = {
    critical: 4,
    high: 2,
    medium: 1,
    low: 0.5,
    informational: 0,
  };
  const avgFindingRisk =
    findings.length > 0
      ? findings.reduce((acc, f) => acc + finiteNumber(f.risk?.totalScore), 0) / findings.length
      : 0;
  // Unknown severities fail closed at the high weight instead of silently
  // scoring as medium (weight 1): a finding the engine cannot classify must
  // never read as a lesser penalty than the severity table allows.
  const unknownSeverityWeight = severityWeights.high;
  const severityWeightOf = (severity: unknown): number => {
    if (typeof severity !== 'string') return unknownSeverityWeight;
    if (!Object.prototype.hasOwnProperty.call(severityWeights, severity)) return unknownSeverityWeight;
    return severityWeights[severity as Severity];
  };
  const severityPenalty = findings.reduce((acc, f) => acc + severityWeightOf(f.severity), 0);
  const exposureScore =
    findings.length === 0
      ? 100
      : clampScore(100 - (avgFindingRisk * 0.55 + severityPenalty * 2));

  // 2. PathSpec assurance pillar
  const enabledRules = rules.filter((r) => r.enabled !== false);
  let passed = 0;
  let inconclusive = 0;
  for (const rule of enabledRules) {
    const outcome = latestResults[rule.id]?.outcome;
    if (outcome === 'PASS') passed += 1;
    else if (outcome === 'INCONCLUSIVE') inconclusive += 1;
  }
  const pathspecScore =
    enabledRules.length === 0
      ? 0
      : clampScore(((passed + inconclusive * 0.5) / enabledRules.length) * 100);

  // 3. Identity hygiene pillar
  const identities = nodes.filter((n) => n.kind === 'identity');
  const unowned = identities.filter((n) => !n.owner).length;
  const stale = identities.filter(
    (n) => n.accountState === 'stale' || n.accountState === 'orphaned',
  ).length;
  const hygieneScore =
    identities.length === 0
      ? 100
      : clampScore(
          100 -
            (unowned / identities.length) * 55 -
            (stale / identities.length) * 35,
        );

  // 4. Telemetry coverage pillar
  const telemetryScore =
    integrations.length === 0
      ? 0
      : clampScore(
          integrations.reduce(
            (acc, c) =>
              acc + (c.status === 'disconnected' ? 0 : finiteNumber(c.coveragePct)),
            0,
          ) / integrations.length,
        );

  const factors: PostureFactor[] = [
    {
      id: 'exposure',
      label: 'Exposure Control',
      score: exposureScore,
      weight: 0.4,
      detail:
        findings.length === 0
          ? 'No open multi-hop exposure findings.'
          : `${findings.length} open finding(s), mean risk ${Math.round(avgFindingRisk)}/100.`,
    },
    {
      id: 'pathspec',
      label: 'PathSpec Assurance',
      score: pathspecScore,
      weight: 0.25,
      detail:
        enabledRules.length === 0
          ? 'No enabled PathSpec invariants authored.'
          : `${passed}/${enabledRules.length} invariant(s) PASS${inconclusive > 0 ? `, ${inconclusive} INCONCLUSIVE` : ''}.`,
    },
    {
      id: 'hygiene',
      label: 'Identity Hygiene',
      score: hygieneScore,
      weight: 0.2,
      detail: `${unowned} unowned and ${stale} stale/orphaned of ${identities.length} identit${identities.length === 1 ? 'y' : 'ies'}.`,
    },
    {
      id: 'telemetry',
      label: 'Telemetry Coverage',
      score: telemetryScore,
      weight: 0.15,
      detail:
        integrations.length === 0
          ? 'No integration connectors configured.'
          : `Average connector coverage ${telemetryScore}% across ${integrations.length} connector(s).`,
    },
  ];

  const weighted = factors.reduce((acc, f) => acc + f.score * f.weight, 0);
  const score = Number.isFinite(weighted) ? Math.round(weighted) : 0;
  const { grade, label } = postureGrade(score);
  const weakest = [...factors].sort((a, b) => a.score - b.score)[0];

  return {
    score,
    grade,
    label,
    summary:
      score >= 85
        ? 'Workspace is hardened; continue guardrail tests after every IAM change.'
        : `Biggest improvement lever: ${weakest.label} (${weakest.score}/100).`,
    factors,
  };
}

/**
 * Estimation of a posture score for historical snapshot records that only
 * store aggregate counters. Used for lightweight posture trend lines.
 */
export function estimateSnapshotPosture(snapshot: {
  openFindingsCount?: number;
  meanRiskScore?: number;
  passingPathSpecs?: number;
  totalPathSpecs?: number;
  unownedIdentities?: number;
  nodeCount?: number;
  healthyConnectors?: number;
}): number {
  if (!snapshot) return 0;
  const findings = Math.max(0, finiteNumber(snapshot.openFindingsCount));
  const meanRisk = Math.max(0, Math.min(100, finiteNumber(snapshot.meanRiskScore)));
  const exposure =
    findings === 0 ? 100 : clampScore(100 - (meanRisk * 0.55 + findings * 4));
  const totalRules = Math.max(0, finiteNumber(snapshot.totalPathSpecs));
  const pathspec =
    totalRules === 0
      ? 0
      : clampScore((finiteNumber(snapshot.passingPathSpecs) / totalRules) * 100);
  const totalNodes = Math.max(1, finiteNumber(snapshot.nodeCount) || 1);
  const hygiene = clampScore(100 - (finiteNumber(snapshot.unownedIdentities) / totalNodes) * 90);
  const telemetry = clampScore(finiteNumber(snapshot.healthyConnectors) * 12.5);
  return Math.round(exposure * 0.4 + pathspec * 0.25 + hygiene * 0.2 + telemetry * 0.15);
}
