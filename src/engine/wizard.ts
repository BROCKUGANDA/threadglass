import {
  IntegrationConnector,
  TenantWorkspace,
} from './types';
import { getPlanEntitlements } from './plans';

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
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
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

const DOMAIN_REGEX =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export function validateStep1(state: WizardConfigState): StepValidationResult {
  const name = String(state?.organizationName ?? '').trim();
  const slug = String(state?.organizationSlug ?? '').trim();
  const domain = String(state?.primaryDomain ?? '').trim();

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
  const selectedIds = state?.selectedConnectorIds ?? [];
  const selected = (connectors ?? []).filter((c) => selectedIds.includes(c.id));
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
  const maxHopDepth = Number(state?.maxHopDepth);
  const riskAlertThreshold = Number(state?.riskAlertThreshold);
  const retentionDays = Number(state?.retentionDays);
  const templateIds = state?.starterRuleTemplateIds ?? [];
  const planEntitlements = getPlanEntitlements(state?.plan);
  const hopsValid = maxHopDepth >= 2 && maxHopDepth <= 8;
  const thresholdValid = riskAlertThreshold >= 40 && riskAlertThreshold <= 95;
  const retentionValid =
    retentionDays >= 90 && retentionDays <= planEntitlements.maxRetentionDays;
  const templatesValid = templateIds.length >= 1;

  const fields: Record<string, FieldValidationResult> = {
    maxHopDepth: hopsValid
      ? {
          valid: true,
          tone: maxHopDepth >= 7 ? 'warning' : 'ok',
          message:
            maxHopDepth >= 7
              ? `${maxHopDepth}-hop deep scan enabled (higher compute latency).`
              : `${maxHopDepth}-hop traversal balances depth and real-time latency.`,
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
          message: `Findings scoring >= ${riskAlertThreshold}/100 trigger escalation.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: 'Risk alert threshold must sit between 40 and 95.',
        },
    retentionDays: retentionValid
      ? {
          valid: true,
          tone: 'ok',
          message: `${retentionDays}-day evidence retention window verified.`,
        }
      : {
          valid: false,
          tone: 'error',
          message: `Evidence retention on ${planEntitlements.label} must be between 90 and ${planEntitlements.maxRetentionDays} days.`,
        },
    starterRules: templatesValid
      ? {
          valid: true,
          tone: 'ok',
          message: `${templateIds.length} PathSpec invariant(s) queued for activation.`,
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
  if (step !== 4) {
    return {
      step,
      valid: false,
      summary: `Unknown wizard step "${String(step)}".`,
      fields: {
        step: {
          valid: false,
          tone: 'error',
          message: 'Wizard step must be 1, 2, 3, or 4.',
        },
      },
    };
  }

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
  if (validateStep1(state).valid) score += 30;
  if (validateStep2(state, connectors).valid) {
    const validSelectedCount = (connectors ?? []).filter((c) =>
      (state?.selectedConnectorIds ?? []).includes(c.id),
    ).length;
    score += 26 + Math.min(10, validSelectedCount * 2);
  }
  if (validateStep3(state).valid) {
    score += 22;
    if (state?.enforceSeparationOfDuties) score += 6;
    if (state?.autoFlagUnownedAgents) score += 6;
  }
  return Math.min(100, score);
}

export function buildPathSpecYamlFromTemplate(
  templateId: string,
  maxHopDepth: number,
): string | null {
  const tpl = STARTER_PATHSPEC_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return null;
  const numericHops = Number(maxHopDepth);
  const hops = Number.isFinite(numericHops)
    ? Math.max(2, Math.min(8, Math.floor(numericHops)))
    : 2;
  const yamlString = (value: string): string => JSON.stringify(String(value ?? ''));
  return [
    `id: ${JSON.stringify(tpl.ruleId)}`,
    `name: ${yamlString(tpl.name)}`,
    `version: 1`,
    `description: ${yamlString(tpl.summary)}`,
    `subject:`,
    `  identity: ${yamlString(tpl.subjectIdentity)}`,
    `target:`,
    `  resource: ${yamlString(tpl.targetResource)}`,
    `condition:`,
    `  type: ${tpl.conditionType}`,
    `  maximum_hops: ${hops}`,
    `  environment: all`,
    `verification:`,
    `  require_evidence: true`,
    `  include_indirect_access: true`,
    `severity: ${tpl.severity}`,
    `enabled: true`,
  ].join('\n');
}
