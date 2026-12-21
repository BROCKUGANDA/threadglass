import {
  IntegrationConnector,
  TenantWorkspace,
} from './types';

export type WizardMode = 'create' | 'update';
export type DeploymentRegion = 'us-east-1' | 'eu-central-1' | 'ap-southeast-1';
export type SyncCadence = '5m' | '15m' | '60m';
export type DiscoveryScopeMode = 'read_only_metadata' | 'deep_graph_evidence';

export interface WizardConfigState {
  mode: WizardMode;
  organizationName: string;
  organizationSlug: string;
  primaryDomain: string;
  plan: TenantWorkspace['plan'];
  region: DeploymentRegion;
  selectedConnectorIds: string[];
  syncCadence: SyncCadence;
  scopeMode: DiscoveryScopeMode;
  maxHopDepth: number;
  riskAlertThreshold: number;
  retentionDays: number;
  aiEnabled: boolean;
  enforceSeparationOfDuties: boolean;
  autoFlagUnownedAgents: boolean;
  starterRuleTemplateIds: string[];
}

export interface FieldValidationResult {
  valid: boolean;
  message: string;
  tone: 'ok' | 'warning' | 'error';
}

export interface StepValidationResult {
  step: number;
  valid: boolean;
  summary: string;
  fields: Record<string, FieldValidationResult>;
}

export interface StarterTemplateSpec {
  id: string;
  ruleId: string;
  name: string;
  summary: string;
  subjectIdentity: string;
  targetResource: string;
  conditionType: 'unreachable' | 'reachable';
  severity: 'critical' | 'high' | 'medium';
}

export const STARTER_PATHSPEC_TEMPLATES: StarterTemplateSpec[] = [
  {
    id: 'tpl-ai-prod-db',
    ruleId: 'wiz-deny-ai-prod-records',
    name: 'Block AI Agent Transitive Write to Production Ledger',
    summary: 'Prohibits any reporting or assistant agent from reaching customer database nodes.',
    subjectIdentity: 'nexus-reporting-agent',
    targetResource: 'prod-customer-ledger',
    conditionType: 'unreachable',
    severity: 'critical',
  },
  {
    id: 'tpl-unapproved-mcp',
    ruleId: 'wiz-deny-unapproved-mcp-repo',
    name: 'Isolate Unapproved MCP Servers from Core Monorepo',
    summary: 'Ensures shadow or unowned MCP connectors cannot escalate to production source code.',
    subjectIdentity: 'mcp-repo-indexer',
    targetResource: 'github-core-monorepo',
    conditionType: 'unreachable',
    severity: 'high',
  },
  {
    id: 'tpl-preserve-bi-staging',
    ruleId: 'wiz-preserve-bi-staging-mart',
    name: 'Preserve Legitimate BI Agent Access to Staging Mart',
    summary: 'Guarantees safe operational queries remain reachable after automated remediation.',
    subjectIdentity: 'nexus-reporting-agent',
    targetResource: 'staging-analytics-mart',
    conditionType: 'reachable',
    severity: 'medium',
  },
];

export function slugifyOrganization(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function createInitialWizardState(
  activeTenant: TenantWorkspace,
  connectors: IntegrationConnector[],
): WizardConfigState {
  const connected = connectors
    .filter((c) => c.status === 'connected')
    .map((c) => c.id);

  return {
    mode: 'update',
    organizationName: activeTenant.name,
    organizationSlug: activeTenant.slug,
    primaryDomain: `${activeTenant.slug.replace(/[^a-z0-9-]/g, '') || 'northstar'}.io`,
    plan: activeTenant.plan,
    region: 'us-east-1',
    selectedConnectorIds: connected.length >= 2 ? connected.slice(0, 5) : connectors.slice(0, 3).map((c) => c.id),
    syncCadence: '15m',
    scopeMode: 'deep_graph_evidence',
    maxHopDepth: 5,
    riskAlertThreshold: 75,
    retentionDays: activeTenant.retentionDays || 365,
    aiEnabled: activeTenant.aiEnabled,
    enforceSeparationOfDuties: true,
    autoFlagUnownedAgents: true,
    starterRuleTemplateIds: ['tpl-ai-prod-db', 'tpl-preserve-bi-staging'],
  };
}

const DOMAIN_REGEX = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,39}$/;

export function validateStep1(state: WizardConfigState): StepValidationResult {
  const name = state.organizationName.trim();
  const slug = state.organizationSlug.trim();
  const domain = state.primaryDomain.trim();

  const orgNameValid = name.length >= 3 && name.length <= 64;
  const slugValid = SLUG_REGEX.test(slug);
  const domainValid = DOMAIN_REGEX.test(domain);

  const fields: Record<string, FieldValidationResult> = {
    organizationName: orgNameValid
      ? {
          valid: true,
          tone: 'ok',
          message: `Workspace display name "${name}" verified.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Enter an organization name between 3 and 64 characters.',
        },
    organizationSlug: slugValid
      ? {
          valid: true,
          tone: 'ok',
          message: `Tenant ID slug "${slug}" is DNS-safe.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Slug must be 2–40 lowercase letters, numbers, or hyphens.',
        },
    primaryDomain: domainValid
      ? {
          valid: true,
          tone: 'ok',
          message: `IdP federation domain "${domain}" syntax verified.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Provide a valid primary domain (e.g. corp.northstar.io).',
        },
  };

  const valid = orgNameValid && slugValid && domainValid;
  return {
    step: 1,
    valid,
    summary: valid
      ? 'Tenant identity & residency profile verified.'
      : 'Complete valid tenant name, slug, and domain to continue.',
    fields,
  };
}

export function validateStep2(
  state: WizardConfigState,
  connectors: IntegrationConnector[],
): StepValidationResult {
  const selected = connectors.filter((c) =>
    state.selectedConnectorIds.includes(c.id),
  );
  const hasCoreDirectoryOrCloud = selected.some(
    (c) =>
      c.category === 'Identity Providers' || c.category === 'Cloud Platforms',
  );
  const hasDegradedSelected = selected.some((c) => c.status === 'degraded');
  const countValid = selected.length >= 2;
  const coverageScore =
    selected.length > 0
      ? Math.round(
          selected.reduce((sum, c) => sum + c.coveragePct, 0) / selected.length,
        )
      : 0;

  const fields: Record<string, FieldValidationResult> = {
    connectorsCount: countValid
      ? {
          valid: true,
          tone: hasDegradedSelected ? 'warning' : 'ok',
          message: hasDegradedSelected
            ? `${selected.length} connectors armed (1 degraded source will auto-refresh on provision).`
            : `${selected.length} connectors armed with ${coverageScore}% mean coverage.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Select at least 2 telemetry sources to correlate transitive paths.',
        },
    categoryMix: hasCoreDirectoryOrCloud
      ? {
          valid: true,
          tone: 'ok',
          message: 'Root Identity Provider / Cloud IAM anchor present.',
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Include at least 1 Identity Provider or Cloud Platform anchor.',
        },
  };

  const valid = countValid && hasCoreDirectoryOrCloud;
  return {
    step: 2,
    valid,
    summary: valid
      ? `${selected.length} telemetry adapters ready (${coverageScore}% baseline coverage).`
      : 'Select >= 2 connectors including an Identity or Cloud IAM root.',
    fields,
  };
}

export function validateStep3(state: WizardConfigState): StepValidationResult {
  const hopsValid = state.maxHopDepth >= 2 && state.maxHopDepth <= 8;
  const thresholdValid =
    state.riskAlertThreshold >= 40 && state.riskAlertThreshold <= 95;
  const retentionValid =
    state.retentionDays >= 90 && state.retentionDays <= 730;
  const templatesValid = state.starterRuleTemplateIds.length >= 1;

  const fields: Record<string, FieldValidationResult> = {
    maxHopDepth: hopsValid
      ? {
          valid: true,
          tone: state.maxHopDepth >= 7 ? 'warning' : 'ok',
          message:
            state.maxHopDepth >= 7
              ? `${state.maxHopDepth}-hop deep scan enabled (higher compute latency).`
              : `${state.maxHopDepth}-hop traversal balances depth and real-time latency.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Max hop depth must be between 2 and 8 hops.',
        },
    riskAlertThreshold: thresholdValid
      ? {
          valid: true,
          tone: 'ok',
          message: `Findings scoring >= ${state.riskAlertThreshold}/100 trigger escalation.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Risk alert threshold must sit between 40 and 95.',
        },
    starterRules: templatesValid
      ? {
          valid: true,
          tone: 'ok',
          message: `${state.starterRuleTemplateIds.length} PathSpec invariant(s) queued for activation.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Select at least 1 PathSpec reachability guardrail.',
        },
  };

  const valid = hopsValid && thresholdValid && retentionValid && templatesValid;
  return {
    step: 3,
    valid,
    summary: valid
      ? `Guardrails armed: ${state.maxHopDepth}-hop bound, threshold ${state.riskAlertThreshold}.`
      : 'Resolve policy threshold or starter PathSpec errors.',
    fields,
  };
}

export function validateWizardStep(
  step: number,
  state: WizardConfigState,
  connectors: IntegrationConnector[],
): StepValidationResult {
  if (step === 1) return validateStep1(state);
  if (step === 2) return validateStep2(state, connectors);
  if (step === 3) return validateStep3(state);

  const s1 = validateStep1(state);
  const s2 = validateStep2(state, connectors);
  const s3 = validateStep3(state);
  const valid = s1.valid && s2.valid && s3.valid;
  return {
    step: 4,
    valid,
    summary: valid
      ? 'All configuration checks passed. Ready to provision tenant workspace.'
      : 'Previous steps contain validation errors.',
    fields: {
      readiness: valid
        ? {
            valid: true,
            tone: 'ok',
            message: 'Zero-trust baseline verified across all 3 configuration stages.',
          }
        : {
            valid: false,
            tone: 'error',
            message: 'Review earlier steps with errors before provisioning.',
          },
    },
  };
}

export function computeWizardReadinessScore(
  state: WizardConfigState,
  connectors: IntegrationConnector[],
): number {
  let score = 0;
  if (validateStep1(state).valid) score += 28;
  if (validateStep2(state, connectors).valid) {
    score += 24 + Math.min(12, state.selectedConnectorIds.length * 2);
  }
  if (validateStep3(state).valid) {
    score += 22;
    if (state.enforceSeparationOfDuties) score += 6;
    if (state.autoFlagUnownedAgents) score += 4;
    if (state.aiEnabled) score += 4;
  }
  return Math.min(100, score);
}

export function buildPathSpecYamlFromTemplate(
  templateId: string,
  maxHopDepth: number,
): string | null {
  const tpl = STARTER_PATHSPEC_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return null;
  return [
    `id: ${tpl.ruleId}`,
    `name: "${tpl.name}"`,
    `version: 1`,
    `description: "${tpl.summary}"`,
    `subject:`,
    `  identity: ${tpl.subjectIdentity}`,
    `target:`,
    `  resource: ${tpl.targetResource}`,
    `condition:`,
    `  type: ${tpl.conditionType}`,
    `  maximum_hops: ${Math.max(2, Math.min(8, maxHopDepth))}`,
    `  environment: all`,
    `verification:`,
    `  require_evidence: true`,
    `  include_indirect_access: true`,
    `severity: ${tpl.severity}`,
    `enabled: true`,
  ].join('\n');
}
