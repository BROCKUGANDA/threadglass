import * as yaml from 'js-yaml';
import { z } from 'zod';
import {
  GraphEdge,
  GraphNode,
  PathSpecExecutionResult,
  PathSpecOutcome,
  PathSpecRule,
  RemediationActionType,
} from './types';
import {
  applyCounterfactualOverlay,
  findBoundedPaths,
  selectPreferredBreakEdge,
} from './graph';

let execSerial = 0;

export const PathSpecYamlSchema = z.object({
  id: z
    .string()
    .min(2)
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Rule ID must be alphanumeric with hyphens/underscores'),
  name: z.string().min(2).max(140),
  version: z.number().int().min(1).max(1000),
  description: z.string().max(400).optional().default(''),
  subject: z.object({
    identity: z.string().min(1).max(128),
  }),
  target: z.object({
    resource: z.string().min(1).max(128),
  }),
  condition: z.object({
    type: z.enum(['unreachable', 'reachable']),
    maximum_hops: z.number().int().min(1).max(12),
    environment: z.enum(['production', 'staging', 'development', 'all']).default('production'),
  }),
  verification: z
    .object({
      require_evidence: z.boolean().default(true),
      include_indirect_access: z.boolean().default(true),
    })
    .default({ require_evidence: true, include_indirect_access: true }),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  enabled: z.boolean().default(true),
});

export interface ParseValidationResult {
  valid: boolean;
  rule?: PathSpecRule;
  errors: string[];
}


const FIELD_LABELS: Record<string, string> = {
  id: 'Rule ID',
  name: 'Name',
  version: 'Version',
  description: 'Description',
  'subject.identity': 'Subject identity',
  'target.resource': 'Target resource',
  'condition.type': 'Condition type',
  'condition.maximum_hops': 'Maximum hops',
  'condition.environment': 'Environment',
  'verification.require_evidence': 'Require evidence',
  'verification.include_indirect_access': 'Include indirect access',
  severity: 'Severity',
  enabled: 'Enabled',
};

/** Turns a zod issue into plain-language copy with a fix hint. */
function friendlyPathSpecIssue(issue: any): string {
  const rawPath = (issue.path ?? []).map((seg: string | number | symbol) => String(seg)).join('.');
  const label = FIELD_LABELS[rawPath] ?? rawPath ?? 'document';
  const code = issue.code ?? '';
  const valueList = (v: unknown[]) => (Array.isArray(v) ? v.map((x) => String(x)).join(', ') : String(v));
  switch (code) {
    case 'invalid_type':
      if (issue.received === 'undefined') return `${label} is required. Add a value for ${label.toLowerCase()}.`;
      return `${label} must be ${issue.expected ? valueList([issue.expected]) : 'valid'}. Check the type and try again.`;
    case 'too_small':
      if (issue.minimum !== undefined) {
        if (rawPath === 'condition.maximum_hops') return 'Maximum hops must be a whole number between 1 and 12.';
        if (rawPath === 'version') return 'Version must be a whole number between 1 and 1000.';
        return `${label} must be at least ${issue.minimum}${issue.inclusive === false ? ' (exclusive)' : ''}. Increase the value.`;
      }
      break;
    case 'too_big':
      if (issue.maximum !== undefined) {
        if (rawPath === 'condition.maximum_hops') return 'Maximum hops must be a whole number between 1 and 12.';
        if (rawPath === 'version') return 'Version must be a whole number between 1 and 1000.';
        return `${label} must be at most ${issue.maximum}. Lower the value.`;
      }
      break;
    case 'invalid_enum_value':
      return `${label} must be one of: ${issue.values ? valueList(issue.values) : 'the allowed options'}.`;
    default:
      break;
  }
  const fallback = issue.message ?? 'This field is invalid.';
  return `${label}: ${fallback}`;
}

export function parseAndValidatePathSpecYaml(yamlText: string): ParseValidationResult {
  if (!yamlText || yamlText.trim().length === 0) {
    return { valid: false, errors: ['PathSpec YAML document cannot be empty.'] };
  }
  if (yamlText.length > 16000) {
    return { valid: false, errors: ['PathSpec YAML exceeds 16KB maximum policy size.'] };
  }
  // Reject YAML anchors/aliases/merge keys to prevent alias-expansion abuse
  // and reference cycles inside policy documents.
  if (
    /^\s*<<\s*:/m.test(yamlText) ||
    /(?:^|[\s:,\[{])[&*][A-Za-z0-9_.\-\u00A0-\uFFFF]+(?=\s|$|[:,\]}])/m.test(yamlText) ||
    // Merge keys inside flow mappings ({<<: ...}) are rejected too.
    /[{,]\s*<<\s*:/m.test(yamlText)
  ) {
    return {
      valid: false,
      errors: ['YAML anchors, aliases, and merge keys are not allowed in PathSpec documents.'],
    };
  }
  // Never evaluate arbitrary JS/YAML tags: strictly use JSON_SCHEMA
  let parsed: unknown;
  try {
    parsed = yaml.load(yamlText, { schema: yaml.JSON_SCHEMA, maxAliases: 0, maxTotalMergeKeys: 0 });
  } catch (err) {
    return {
      valid: false,
      errors: [
        `YAML syntax error: ${err instanceof Error ? err.message : String(err)} — fix the indentation or structure at the line shown and re-check.`,
      ],
    };
  }

  const result = PathSpecYamlSchema.safeParse(parsed);
  if (!result.success) {
    return {
      valid: false,
      errors: result.error.issues.map((issue) => friendlyPathSpecIssue(issue)),
    };
  }

  const d = result.data;
  return {
    valid: true,
    rule: {
      id: d.id,
      name: d.name,
      version: d.version,
      description: d.description,
      subject: d.subject,
      target: d.target,
      condition: d.condition,
      verification: d.verification,
      severity: d.severity,
      enabled: d.enabled,
      yaml: yamlText,
    },
    errors: [],
  };
}

export function serializePathSpecRule(rule: Omit<PathSpecRule, 'yaml'>): string {
  return yaml.dump(
    {
      id: rule.id,
      name: rule.name,
      version: rule.version,
      description: rule.description,
      subject: rule.subject,
      target: rule.target,
      condition: rule.condition,
      verification: rule.verification,
      severity: rule.severity,
      enabled: rule.enabled,
    },
    { lineWidth: 100 },
  );
}

export function evaluatePathSpecRule(
  rule: PathSpecRule,
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: {
    mitigatedEdgeIds?: string[];
    injectedEdges?: GraphEdge[];
    knownEvidenceIds?: Set<string>;
  } = {},
): PathSpecExecutionResult {
  const started = Date.now();
  execSerial += 1;
  const executionId = `exec-${rule?.id ?? 'unknown'}-${started}-${execSerial}`;
  if (!rule) {
    return {
      executionId,
      ruleId: 'unknown',
      ruleName: '',
      version: 0,
      outcome: 'ERROR',
      reason: 'PathSpec rule object was null or undefined.',
      evaluatedAt: new Date().toISOString(),
      pathsFound: [],
      evidenceIds: [],
      missingEvidenceEdgeIds: [],
      candidateBreakEdgeIds: [],
      durationMs: Math.max(2, Date.now() - started),
    };
  }
  if (rule.enabled === false) {
    return {
      executionId,
      ruleId: rule.id ?? 'unknown',
      ruleName: rule.name ?? '',
      version: rule.version ?? 0,
      outcome: 'ERROR',
      reason: 'Rule is disabled; enable it before evaluation.',
      evaluatedAt: new Date().toISOString(),
      pathsFound: [],
      evidenceIds: [],
      missingEvidenceEdgeIds: [],
      candidateBreakEdgeIds: [],
      durationMs: Math.max(2, Date.now() - started),
    };
  }
  const nodeList = nodes ?? [];
  const edgeList = edges ?? [];
  const nodeMap = new Map(nodeList.map((n) => [n.id, n]));
  const subjectNode = nodeMap.get(rule.subject.identity);
  const targetNode = nodeMap.get(rule.target.resource);

  if (!subjectNode || !targetNode) {
    return {
      executionId,
      ruleId: rule.id,
      ruleName: rule.name,
      version: rule.version,
      outcome: 'ERROR',
      reason: !subjectNode
        ? `Subject identity "${rule.subject.identity}" was not found in active graph snapshot.`
        : `Target resource "${rule.target.resource}" was not found in active graph snapshot.`,
      evaluatedAt: new Date().toISOString(),
      pathsFound: [],
      evidenceIds: [],
      missingEvidenceEdgeIds: [],
      candidateBreakEdgeIds: [],
      durationMs: Math.max(1, Date.now() - started),
    };
  }

  const effectiveEdges = applyCounterfactualOverlay(
    edgeList,
    options.mitigatedEdgeIds,
    options.injectedEdges,
  );

  // Never confuse missing data with a passed test:
  // If require_evidence is true and edges touching subject or target lack evidence, mark INCONCLUSIVE when no failing path is found.
  const missingEvidenceEdgeIds = effectiveEdges
    .filter((e) => {
      if (!e.evidenceId) return true;
      // Evidence ids are credited only when they exist in the known evidence
      // collection; without a collection nothing is verifiable (fail closed).
      const known = options.knownEvidenceIds;
      if (!known || !known.has(e.evidenceId)) return true;
      return false;
    })
    .map((e) => e.id);

  const { paths, truncated } = findBoundedPaths(
    rule.subject.identity,
    rule.target.resource,
    nodeList,
    effectiveEdges,
    {
      maxHops: rule.condition.maximum_hops,
      environment: rule.condition.environment,
      includeIndirect: rule.verification?.include_indirect_access ?? true,
      maxPaths: 15,
    },
  );

  const evidenceIds = Array.from(new Set(paths.flatMap((p) => p.evidenceIds)));

  // Minimal candidate breakpoints: prefer intermediate delegation/role edges
  // over breaking direct user invokes or the final write edge.
  const candidateCounts = new Map<string, number>();
  for (const path of paths) {
    const preferred = selectPreferredBreakEdge(path.edgeIds, effectiveEdges);
    if (preferred) {
      const edge = effectiveEdges.find((e) => e.id === preferred);
      if (edge && !edge.isLegitimateRequired) {
        candidateCounts.set(preferred, (candidateCounts.get(preferred) ?? 0) + 1);
      }
    }
  }
  const candidateBreakEdgeIds = Array.from(candidateCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([eid]) => eid);

  // Missing evidence on a relevant boundary OR intermediate edge within the
  // rule's environment/hop envelope must never be reported as PASS/FAIL.
  const missingSet = new Set(missingEvidenceEdgeIds);
  const includeIndirect = rule.verification?.include_indirect_access ?? true;
  const envEdges = effectiveEdges.filter(
    (e) =>
      (rule.condition.environment === 'all' || e.environment === rule.condition.environment) &&
      (includeIndirect || e.isDirect),
  );
  const boundaryMissing = effectiveEdges.some(
    (e) =>
      missingSet.has(e.id) &&
      (e.source === rule.subject.identity || e.target === rule.target.resource),
  );
  let intermediateMissing = false;
  if (!boundaryMissing && missingSet.size > 0) {
    const maxHops = Math.min(Math.max(rule.condition.maximum_hops || 1, 1), 12);
    const forward = new Set<string>([rule.subject.identity]);
    let frontier = [rule.subject.identity];
    for (let depth = 0; depth < maxHops && frontier.length > 0; depth++) {
      const next: string[] = [];
      for (const nodeId of frontier) {
        for (const e of envEdges) {
          if (e.source === nodeId && !forward.has(e.target)) {
            forward.add(e.target);
            next.push(e.target);
          }
        }
      }
      frontier = next;
    }
    const backward = new Set<string>([rule.target.resource]);
    frontier = [rule.target.resource];
    for (let depth = 0; depth < maxHops && frontier.length > 0; depth++) {
      const next: string[] = [];
      for (const nodeId of frontier) {
        for (const e of envEdges) {
          if (e.target === nodeId && !backward.has(e.source)) {
            backward.add(e.source);
            next.push(e.source);
          }
        }
      }
      frontier = next;
    }
    intermediateMissing = envEdges.some(
      (e) => missingSet.has(e.id) && forward.has(e.source) && backward.has(e.target),
    );
  }
  const evidenceGap = boundaryMissing || intermediateMissing;

  let outcome: PathSpecOutcome;
  let reason: string;

  if (rule.condition.type === 'unreachable') {
    if (paths.length > 0) {
      outcome = 'FAIL';
      reason = `Detected ${paths.length} prohibited access path(s) from ${subjectNode.displayName} to ${targetNode.displayName} within ${rule.condition.maximum_hops} hops (shortest: ${Math.min(...paths.map((p) => p.hops))} hops).`;
    } else if ((rule.verification?.require_evidence ?? true) && evidenceGap) {
      outcome = 'INCONCLUSIVE';
      reason = `No path observed, but ${missingEvidenceEdgeIds.length} boundary edge(s) lack verified source evidence. Missing evidence cannot be reported as PASS.`;
    } else {
      outcome = 'PASS';
      reason = `Verified 0 reachable paths from ${subjectNode.displayName} to ${targetNode.displayName} within ${rule.condition.maximum_hops} hops under ${rule.condition.environment} constraints.`;
    }
  } else {
    // 'reachable' (used for legitimate-access preservation tests)
    if (paths.length > 0) {
      outcome = 'PASS';
      reason = `Legitimate operational access preserved (${paths.length} valid path(s) verified).`;
    } else if ((rule.verification?.require_evidence ?? true) && evidenceGap) {
      outcome = 'INCONCLUSIVE';
      reason = `Access appears broken, but ${missingEvidenceEdgeIds.length} boundary edge(s) lack verified source evidence. Missing evidence cannot be reported as FAIL.`;
    } else {
      outcome = 'FAIL';
      reason = `Legitimate access broken: ${subjectNode.displayName} can no longer reach ${targetNode.displayName}.`;
    }
  }

  // A truncated traversal never reports a verified outcome: exploration stopped
  // early, so PASS or FAIL would be false either way.
  if (truncated) {
    outcome = 'INCONCLUSIVE';
    reason =
      'Path exploration stopped early (traversal truncated); the outcome cannot be reported as verified.';
  }

  return {
    executionId,
    ruleId: rule.id,
    ruleName: rule.name,
    version: rule.version,
    outcome,
    reason,
    evaluatedAt: new Date().toISOString(),
    pathsFound: paths,
    evidenceIds,
    missingEvidenceEdgeIds,
    candidateBreakEdgeIds,
    durationMs: Math.max(2, Date.now() - started),
  };
}

export interface RemediationVerificationResult {
  before: PathSpecExecutionResult;
  after: PathSpecExecutionResult;
  preservationResults: Array<{
    rule: PathSpecRule;
    result: PathSpecExecutionResult;
  }>;
  preservationBaselineResults: Array<{
    rule: PathSpecRule;
    result: PathSpecExecutionResult;
  }>;
  baselinePreservationPassed: boolean;
  preservationRegressions: string[];
  allPreserved: boolean;
  remediationVerified: boolean;
  appliedMitigatedEdgeIds: string[];
  action: RemediationActionType;
}

export function simulateRemediationAndVerify(
  targetRule: PathSpecRule,
  preservationRules: PathSpecRule[],
  nodes: GraphNode[],
  edges: GraphEdge[],
  mitigatedEdgeIds: string[],
  action: RemediationActionType = 'remove_edge',
  knownEvidenceIds?: ReadonlySet<string>,
): RemediationVerificationResult {
  const preservationList = preservationRules ?? [];
  const evidenceOpt = knownEvidenceIds ? { knownEvidenceIds: knownEvidenceIds as Set<string> } : {};
  const before = evaluatePathSpecRule(targetRule, nodes, edges, evidenceOpt);
  // All four remediation actions are modeled as neutralizing the targeted
  // edge in the counterfactual overlay (simulation only; no live mutation).
  const after = evaluatePathSpecRule(targetRule, nodes, edges, {
    mitigatedEdgeIds,
    ...evidenceOpt,
  });

  const preservationBaselineResults = preservationList.map((pRule) => ({
    rule: pRule,
    result: evaluatePathSpecRule(pRule, nodes, edges, evidenceOpt),
  }));
  const preservationResults = preservationList.map((pRule) => ({
    rule: pRule,
    result: evaluatePathSpecRule(pRule, nodes, edges, {
      mitigatedEdgeIds,
      ...evidenceOpt,
    }),
  }));
  const preservationRegressions = preservationResults
    .filter((r, idx) => {
      const baseline = preservationBaselineResults[idx]?.result;
      return baseline?.outcome === 'PASS' && r.result.outcome !== 'PASS';
    })
    .map((r) => r.rule.id);

  const baselinePreservationPassed = preservationBaselineResults.every(
    (r) => r.result.outcome === 'PASS',
  );
  const allPreserved = preservationResults.every((r) => r.result.outcome === 'PASS');
  const remediationVerified =
    after.outcome === 'PASS' && allPreserved && preservationRegressions.length === 0;

  return {
    before,
    after,
    preservationResults,
    preservationBaselineResults,
    baselinePreservationPassed,
    preservationRegressions,
    allPreserved,
    remediationVerified,
    appliedMitigatedEdgeIds: mitigatedEdgeIds,
    action,
  };
}

export function formatPathSpecCliReport(
  command: 'validate' | 'test' | 'diff',
  results: PathSpecExecutionResult[],
): {
  schemaVersion: string;
  command: string;
  exitCode: number;
  summary: {
    total: number;
    passed: number;
    failed: number;
    inconclusive: number;
    errors: number;
  };
  results: PathSpecExecutionResult[];
} {
  const resultList = results ?? [];
  const passed = resultList.filter((r) => r.outcome === 'PASS').length;
  const failed = resultList.filter((r) => r.outcome === 'FAIL').length;
  const inconclusive = resultList.filter((r) => r.outcome === 'INCONCLUSIVE').length;
  const errors = resultList.filter((r) => r.outcome === 'ERROR').length;
  const exitCode = errors > 0 ? 2 : failed > 0 || inconclusive > 0 ? 1 : 0;

  return {
    schemaVersion: 'threadglass.pathspec.v1',
    command: `threadglass ${command}`,
    exitCode,
    summary: {
      total: resultList.length,
      passed,
      failed,
      inconclusive,
      errors,
    },
    results: resultList,
  };
}
