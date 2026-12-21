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
import { applyCounterfactualOverlay, findBoundedPaths } from './graph';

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

export function parseAndValidatePathSpecYaml(yamlText: string): ParseValidationResult {
  if (!yamlText || yamlText.trim().length === 0) {
    return { valid: false, errors: ['PathSpec YAML document cannot be empty.'] };
  }
  if (yamlText.length > 16000) {
    return { valid: false, errors: ['PathSpec YAML exceeds 16KB maximum policy size.'] };
  }
  // Never evaluate arbitrary JS/YAML tags: strictly use JSON_SCHEMA
  let parsed: unknown;
  try {
    parsed = yaml.load(yamlText, { schema: yaml.JSON_SCHEMA });
  } catch (err) {
    return {
      valid: false,
      errors: [`YAML syntax error: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  const result = PathSpecYamlSchema.safeParse(parsed);
  if (!result.success) {
    return {
      valid: false,
      errors: result.error.issues.map(
        (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
      ),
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
      if (options.knownEvidenceIds && !options.knownEvidenceIds.has(e.evidenceId)) return true;
      return false;
    })
    .map((e) => e.id);

  const { paths } = findBoundedPaths(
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

  // Minimal candidate breakpoints: prefer intermediate delegation/role edges over breaking direct user invoke
  const candidateCounts = new Map<string, number>();
  for (const path of paths) {
    const breakableEdges = path.edgeIds.filter((eid) => {
      const edge = effectiveEdges.find((e) => e.id === eid);
      return edge && !edge.isLegitimateRequired;
    });
    const preferred = breakableEdges[0];
    if (preferred) {
      candidateCounts.set(preferred, (candidateCounts.get(preferred) ?? 0) + 1);
    }
  }
  const candidateBreakEdgeIds = Array.from(candidateCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([eid]) => eid);

  let outcome: PathSpecOutcome;
  let reason: string;

  if (rule.condition.type === 'unreachable') {
    if (paths.length > 0) {
      outcome = 'FAIL';
      reason = `Detected ${paths.length} prohibited access path(s) from ${subjectNode.displayName} to ${targetNode.displayName} within ${rule.condition.maximum_hops} hops (shortest: ${Math.min(...paths.map((p) => p.hops))} hops).`;
    } else if (
      (rule.verification?.require_evidence ?? true) &&
      effectiveEdges.some(
        (e) =>
          (e.source === rule.subject.identity || e.target === rule.target.resource) &&
          missingEvidenceEdgeIds.includes(e.id),
      )
    ) {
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
    } else if (
      (rule.verification?.require_evidence ?? true) &&
      effectiveEdges.some(
        (e) =>
          (e.source === rule.subject.identity || e.target === rule.target.resource) &&
          missingEvidenceEdgeIds.includes(e.id),
      )
    ) {
      outcome = 'INCONCLUSIVE';
      reason = `Access appears broken, but ${missingEvidenceEdgeIds.length} boundary edge(s) lack verified source evidence. Missing evidence cannot be reported as FAIL.`;
    } else {
      outcome = 'FAIL';
      reason = `Legitimate access broken: ${subjectNode.displayName} can no longer reach ${targetNode.displayName}.`;
    }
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
  allPreserved: boolean;
  remediationVerified: boolean;
  appliedMitigatedEdgeIds: string[];
}

export function simulateRemediationAndVerify(
  targetRule: PathSpecRule,
  preservationRules: PathSpecRule[],
  nodes: GraphNode[],
  edges: GraphEdge[],
  mitigatedEdgeIds: string[],
  _action: RemediationActionType = 'remove_edge',
): RemediationVerificationResult {
  const preservationList = preservationRules ?? [];
  const before = evaluatePathSpecRule(targetRule, nodes, edges);
  const after = evaluatePathSpecRule(targetRule, nodes, edges, {
    mitigatedEdgeIds,
  });

  const preservationResults = preservationList.map((pRule) => ({
    rule: pRule,
    result: evaluatePathSpecRule(pRule, nodes, edges, {
      mitigatedEdgeIds,
    }),
  }));

  const allPreserved = preservationResults.every((r) => r.result.outcome === 'PASS');
  const remediationVerified =
    after.outcome === 'PASS' && allPreserved;

  return {
    before,
    after,
    preservationResults,
    allPreserved,
    remediationVerified,
    appliedMitigatedEdgeIds: mitigatedEdgeIds,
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
