import {
  IntegrationConnector,
  PathSpecExecutionResult,
  RemediationPlan,
  TenantRole,
} from './types';
import { WizardConfigState } from './wizard';

export type OnboardingPersonaId = 'sec_eng' | 'ciso' | 'auditor' | 'sre' | 'ai_gov';

export interface OnboardingRoleProfile {
  id: OnboardingPersonaId;
  label: string;
  roleTitle: string;
  mappedTenantRole: TenantRole;
  summary: string;
  recommendedFirstRoute:
    | 'config-wizard'
    | 'telemetry-3d'
    | 'thread-map'
    | 'pathspec'
    | 'capabilities';
  recommendedActionLabel: string;
  focusAreas: string[];
}

export const ONBOARDING_ROLE_PROFILES: OnboardingRoleProfile[] = [
  {
    id: 'sec_eng',
    label: 'Security Engineer',
    roleTitle: 'Staff / AppSec / CloudSec Engineer',
    mappedTenantRole: 'engineer',
    summary:
      'Trace multi-hop identity escalations, author PathSpec invariants in YAML, and test edge cuts safely before touching production IAM.',
    recommendedFirstRoute: 'thread-map',
    recommendedActionLabel: 'Trace Flagship 4-Hop Chain',
    focusAreas: [
      'Multi-hop identity-to-asset blast radius',
      'PathSpec CI/CD reachability guardrails',
      'Terraform & OPA least-privilege synthesis',
    ],
  },
  {
    id: 'ciso',
    label: 'CISO / Executive',
    roleTitle: 'Chief Information Security Officer',
    mappedTenantRole: 'ciso',
    summary:
      'Quantify crown-jewel exposure posture, enforce Separation of Duties approvals, and monitor real-time service risk across the 3D mesh.',
    recommendedFirstRoute: 'telemetry-3d',
    recommendedActionLabel: 'Open 3D Telemetry Hub',
    focusAreas: [
      'Crown-asset exposure score & reduction deltas',
      'Two-person peer remediation sign-off',
      'Board-ready compliance & snapshot comparisons',
    ],
  },
  {
    id: 'auditor',
    label: 'GRC & Compliance Lead',
    roleTitle: 'Audit, Risk & Compliance Officer',
    mappedTenantRole: 'auditor',
    summary:
      'Verify tamper-evident cryptographic hash chains, evaluate SOC 2 / ISO 27001 / NIST AI RMF controls, and export signed evidence bundles.',
    recommendedFirstRoute: 'capabilities',
    recommendedActionLabel: 'Inspect Compliance Readiness',
    focusAreas: [
      'Hash-chained evidence verification',
      'SOC 2 Type II & ISO 27001 control checks',
      'Audit activity & executive PDF/JSON packets',
    ],
  },
  {
    id: 'sre',
    label: 'Platform Infrastructure SRE',
    roleTitle: 'Principal SRE & Identity Mesh Operator',
    mappedTenantRole: 'engineer',
    summary:
      'Onboard OIDC, Okta, AWS IAM, and Datadog telemetry connectors, repair degraded feeds, and guard production uptime during remediations.',
    recommendedFirstRoute: 'config-wizard',
    recommendedActionLabel: 'Launch Setup Wizard',
    focusAreas: [
      'Connector coverage & auth health monitoring',
      'Real-time P95 latency & RPS telemetry',
      'Preservation rules protecting production paths',
    ],
  },
  {
    id: 'ai_gov',
    label: 'AI Governance Lead',
    roleTitle: 'AI Agent & MCP Security Architect',
    mappedTenantRole: 'analyst',
    summary:
      'Inventory autonomous AI agents, sub-agents, and MCP servers; isolate transitive writes to customer databases; generate MCP tool allowlists.',
    recommendedFirstRoute: 'pathspec',
    recommendedActionLabel: 'Review AI Agent PathSpecs',
    focusAreas: [
      'AI agent delegation & spawned sub-agents',
      'MCP server bridge permission scoping',
      'NIST AI RMF & EU AI Act control mapping',
    ],
  },
];

export interface GuidedTourStage {
  stage: number;
  id: string;
  title: string;
  targetPage:
    | 'overview'
    | 'telemetry-3d'
    | 'config-wizard'
    | 'thread-map'
    | 'pathspec'
    | 'counterfactual'
    | 'capabilities';
  headline: string;
  description: string;
  actionLabel: string;
}

export const GUIDED_TOUR_STAGES: GuidedTourStage[] = [
  {
    stage: 1,
    id: 'tour-overview',
    title: 'Posture Command Overview',
    targetPage: 'overview',
    headline: 'Start from live computed risk across every identity and resource',
    description:
      'Command Overview aggregates multi-hop exposures, degraded telemetry warnings, and PathSpec invariant health in one workspace banner.',
    actionLabel: 'Inspect Command Overview',
  },
  {
    stage: 2,
    id: 'tour-wizard',
    title: 'Multi-Step Setup Wizard',
    targetPage: 'config-wizard',
    headline: 'Configure tenant residency, connectors, and PathSpec guardrails',
    description:
      'Use instant DNS validation, toggle cloud/AI telemetry adapters, calibrate hop bounds, and provision starter PathSpec invariants.',
    actionLabel: 'Open Setup Wizard',
  },
  {
    stage: 3,
    id: 'tour-3d',
    title: '3D Spatial Telemetry Hub',
    targetPage: 'telemetry-3d',
    headline: 'Monitor glowing service nodes & streaming performance in 3D',
    description:
      'Orbit 12 glowing service hubs, switch throughput/latency/error charts, inject latency spikes, or cut attack bridges live.',
    actionLabel: 'Open 3D Telemetry Hub',
  },
  {
    stage: 4,
    id: 'tour-threadmap',
    title: 'Multi-Hop Thread Map',
    targetPage: 'thread-map',
    headline: 'Follow transitive trust from Maya Chen -> Nexus AI -> Prod Ledger',
    description:
      'Inspect how seemingly harmless human or OAuth grants cascade through MCP bridges and legacy service accounts.',
    actionLabel: 'Explore Thread Map',
  },
  {
    stage: 5,
    id: 'tour-pathspec',
    title: 'PathSpec Studio',
    targetPage: 'pathspec',
    headline: 'Codify reachability assertions that fail CI/CD on privilege drift',
    description:
      'Edit declarative YAML invariants proving critical resources stay unreachable while legitimate reporting lanes stay intact.',
    actionLabel: 'Open PathSpec Studio',
  },
  {
    stage: 6,
    id: 'tour-counterfactual',
    title: 'Counterfactual Blast Radius Lab',
    targetPage: 'counterfactual',
    headline: 'Simulate revocations before applying any production IAM change',
    description:
      'Toggle candidate edges off to preview exact risk reduction, broken attack chains, and zero-regression preservation checks.',
    actionLabel: 'Launch Counterfactual Lab',
  },
  {
    stage: 7,
    id: 'tour-capabilities',
    title: 'Capabilities & Governance Suite',
    targetPage: 'capabilities',
    headline: 'Run Threat Hunts, Compliance Audits, IaC Exports & Snapshot Diffs',
    description:
      'Access 65+ specialized analyzers: saved hunts, SOC 2 / NIST AI RMF controls, Terraform/OPA exports, alert rules, and time-machine diffs.',
    actionLabel: 'Open Capabilities Suite',
  },
];

export interface StarterPlaybook {
  id: string;
  title: string;
  durationLabel: string;
  difficulty: 'Essential' | 'Intermediate' | 'Advanced';
  description: string;
  targetPage:
    | 'thread-map'
    | 'telemetry-3d'
    | 'integrations'
    | 'capabilities'
    | 'counterfactual';
  focusNodeId?: string;
  actionButtonText: string;
}

export const STARTER_PLAYBOOKS: StarterPlaybook[] = [
  {
    id: 'pb-ai-ledger',
    title: 'Contain AI Reporting Agent -> Production Ledger',
    durationLabel: '2 min',
    difficulty: 'Essential',
    description:
      'Jump straight into the flagship 4-hop chain connecting Maya Chen through Nexus AI Agent and MCP Warehouse Bridge to Production Customer Records.',
    targetPage: 'thread-map',
    focusNodeId: 'nexus-reporting-agent',
    actionButtonText: 'Investigate Chain',
  },
  {
    id: 'pb-departed-sre',
    title: 'Audit Departed SRE Token Reaching AWS IAM',
    durationLabel: '2 min',
    difficulty: 'Essential',
    description:
      'Inspect Noah Sterling (departed SRE) retaining an unrotated Terraform state token with direct administrative escalation into AWS IAM.',
    targetPage: 'thread-map',
    focusNodeId: 'noah-former-sre',
    actionButtonText: 'Inspect Departed Token',
  },
  {
    id: 'pb-slack-repair',
    title: 'Diagnose & Repair Degraded Slack Telemetry',
    durationLabel: '90 sec',
    difficulty: 'Intermediate',
    description:
      'See how expired OAuth scopes reduce coverage to 61% and re-sync the Slack Enterprise Grid connector back to full telemetry health.',
    targetPage: 'integrations',
    actionButtonText: 'Repair Connector',
  },
  {
    id: 'pb-blast-sim',
    title: 'Run Counterfactual Cut & Export Terraform Fix',
    durationLabel: '3 min',
    difficulty: 'Advanced',
    description:
      'Isolate the high-risk MCP bridge edge in simulation, verify PathSpec passes, and synthesize least-privilege IAM Terraform.',
    targetPage: 'counterfactual',
    actionButtonText: 'Simulate Edge Cut',
  },
];

export interface OnboardingChecklistStep {
  id: string;
  order: number;
  title: string;
  description: string;
  category: 'Setup' | 'Discovery' | 'Governance' | 'Automation';
  completed: boolean;
  autoDetected: boolean;
  targetPage:
    | 'config-wizard'
    | 'telemetry-3d'
    | 'thread-map'
    | 'pathspec'
    | 'counterfactual'
    | 'remediation'
    | 'evidence'
    | 'integrations'
    | 'capabilities'
    | 'reports';
  ctaLabel: string;
}

export interface TeamInviteRecord {
  id: string;
  email: string;
  role: TenantRole;
  invitedAt: string;
  status: 'pending' | 'accepted';
  /** Tenant the invite belongs to (older local records may omit it). */
  tenantId?: string;
  /** Server-issued one-time acceptance URL (cloud tenants only). */
  inviteUrl?: string;
  /** True when backed by the server-side invite collection. */
  cloud?: boolean;
}

export function validateTeamInviteEmail(email: string): {
  valid: boolean;
  error: string | null;
} {
  const trimmed = (email ?? '').trim().toLowerCase();
  if (!trimmed) {
    return { valid: false, error: 'Enter a teammate email address.' };
  }
  if (trimmed.length > 254) {
    return { valid: false, error: 'Email address exceeds 254 characters.' };
  }
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf('@')) {
    return { valid: false, error: 'Provide a valid corporate email address.' };
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const localValid =
    local.length <= 64 &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    !local.includes('..');
  const labels = domain.split('.');
  const domainValid =
    domain.length <= 253 &&
    labels.length >= 2 &&
    labels.every(
      (label) =>
        label.length >= 1 &&
        label.length <= 63 &&
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
    ) &&
    /^[a-z]{2,63}$/.test(labels[labels.length - 1]);
  if (!localValid || !domainValid) {
    return { valid: false, error: 'Provide a valid corporate email address.' };
  }
  return { valid: true, error: null };
}

export function buildOnboardingChecklist(params: {
  appliedWizardConfig: WizardConfigState | null;
  visitedPages: string[];
  integrations: IntegrationConnector[];
  mitigatedEdgeIds: string[];
  executionHistory: PathSpecExecutionResult[];
  remediations: RemediationPlan[];
  manualCompletedIds: string[];
  alertRulesCount: number;
  snapshotsCount: number;
  teamInvitesCount: number;
}): OnboardingChecklistStep[] {
  const {
    appliedWizardConfig,
    visitedPages,
    integrations,
    mitigatedEdgeIds,
    executionHistory,
    remediations,
    manualCompletedIds,
    alertRulesCount,
    snapshotsCount,
    teamInvitesCount,
  } = params ?? {};

  const visitedList = visitedPages ?? [];
  const integrationList = (integrations ?? []).filter(Boolean);
  const mitigatedList = mitigatedEdgeIds ?? [];
  const historyList = (executionHistory ?? []).filter(Boolean);
  const remediationList = (remediations ?? []).filter(Boolean);
  const manualList = manualCompletedIds ?? [];

  const isManual = (id: string) => manualList.includes(id);

  const healthyCount = integrationList.filter((c) => c.status === 'connected').length;
  const allHealthy = healthyCount === integrationList.length && integrationList.length > 0;

  return [
    {
      id: 'step-wizard-provision',
      order: 1,
      title: 'Configure Workspace via Setup Wizard',
      description: 'Define tenant identity domain, residency region, and baseline PathSpec rules.',
      category: 'Setup',
      autoDetected: appliedWizardConfig != null,
      completed: appliedWizardConfig != null || isManual('step-wizard-provision'),
      targetPage: 'config-wizard',
      ctaLabel: 'Open Wizard',
    },
    {
      id: 'step-repair-connectors',
      order: 2,
      title: 'Achieve 100% Telemetry Connector Health',
      description: 'Repair any degraded connector auth token (Slack Enterprise Grid) for full visibility.',
      category: 'Setup',
      autoDetected: allHealthy,
      completed: allHealthy || isManual('step-repair-connectors'),
      targetPage: 'integrations',
      ctaLabel: 'Check Connectors',
    },
    {
      id: 'step-inspect-3d',
      order: 3,
      title: 'Inspect 3D Spatial Telemetry Mesh',
      description: 'Review live glowing nodes and performance graphs inside the 3D Telemetry Hub.',
      category: 'Discovery',
      autoDetected: visitedList.includes('telemetry-3d'),
      completed: visitedList.includes('telemetry-3d') || isManual('step-inspect-3d'),
      targetPage: 'telemetry-3d',
      ctaLabel: 'Open 3D Hub',
    },
    {
      id: 'step-trace-thread-map',
      order: 4,
      title: 'Explore Multi-Hop Identity Thread Map',
      description: 'Follow indirect trust paths from humans and AI agents to crown databases.',
      category: 'Discovery',
      autoDetected: visitedList.includes('thread-map'),
      completed: visitedList.includes('thread-map') || isManual('step-trace-thread-map'),
      targetPage: 'thread-map',
      ctaLabel: 'Open Thread Map',
    },
    {
      id: 'step-run-pathspec',
      order: 5,
      title: 'Execute PathSpec Invariant Suite',
      description:
        'Run the PathSpec suite beyond the seeded baseline so verified execution evidence accumulates.',
      category: 'Governance',
      autoDetected: historyList.length > 5,
      completed:
        historyList.length > 5 || isManual('step-run-pathspec'),
      targetPage: 'pathspec',
      ctaLabel: 'Run PathSpec',
    },
    {
      id: 'step-simulate-cut',
      order: 6,
      title: 'Simulate Blast-Radius Edge Isolation',
      description: 'Cut at least one risky bridge edge in Counterfactual Lab or 3D Telemetry Hub.',
      category: 'Governance',
      autoDetected: mitigatedList.length > 0,
      completed: mitigatedList.length > 0 || isManual('step-simulate-cut'),
      targetPage: 'counterfactual',
      ctaLabel: 'Simulate Cut',
    },
    {
      id: 'step-remediation-flow',
      order: 7,
      title: 'Review or Simulate a Remediation Plan',
      description: 'Evaluate least-privilege permission diffs with Separation of Duties governance.',
      category: 'Governance',
      autoDetected: remediationList.some(
        (r) => r.status === 'verified' || r.status === 'applied_sim',
      ),
      completed:
        remediationList.some((r) => r.status === 'verified' || r.status === 'applied_sim') ||
        isManual('step-remediation-flow'),
      targetPage: 'remediation',
      ctaLabel: 'Open Studio',
    },
    {
      id: 'step-verify-evidence',
      order: 8,
      title: 'Inspect Tamper-Evident Evidence Vault',
      description: 'Verify chained cryptographic observation hashes supporting compliance audits.',
      category: 'Governance',
      autoDetected: visitedList.includes('evidence'),
      completed: visitedList.includes('evidence') || isManual('step-verify-evidence'),
      targetPage: 'evidence',
      ctaLabel: 'Verify Vault',
    },
    {
      id: 'step-configure-alerts-snapshots',
      order: 9,
      title: 'Arm Automated Alert Rule or Capture Snapshot',
      description:
        'Create an additional alert rule beyond seeded defaults or capture a new posture snapshot.',
      category: 'Automation',
      autoDetected: alertRulesCount > 3 || snapshotsCount > 1,
      completed:
        alertRulesCount > 3 ||
        snapshotsCount > 1 ||
        isManual('step-configure-alerts-snapshots'),
      targetPage: 'capabilities',
      ctaLabel: 'Open Capabilities',
    },
    {
      id: 'step-team-or-report',
      order: 10,
      title: 'Invite Team Member or Export Executive Report',
      description:
        'Add a collaborator with RBAC roles, or export a posture packet from Reports and check this step off manually.',
      category: 'Automation',
      autoDetected: teamInvitesCount > 0,
      completed:
        teamInvitesCount > 0 || isManual('step-team-or-report'),
      targetPage: 'reports',
      ctaLabel: 'Open Reports',
    },
  ];
}

export function computeOnboardingProgress(steps: OnboardingChecklistStep[]): {
  completedCount: number;
  totalCount: number;
  percentComplete: number;
  nextStep: OnboardingChecklistStep | null;
  milestoneTier: 'Starter' | 'Calibrated' | 'Operator Ready' | 'Zero-Trust Certified';
} {
  const stepList = steps ?? [];
  const totalCount = stepList.length;
  const completedCount = stepList.filter((s) => s.completed).length;
  const percentComplete =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const orderedSteps = [...stepList].sort(
    (a, b) => (Number(a?.order) || 0) - (Number(b?.order) || 0),
  );
  const nextStep = orderedSteps.find((s) => !s.completed) ?? null;

  let milestoneTier: 'Starter' | 'Calibrated' | 'Operator Ready' | 'Zero-Trust Certified' =
    'Starter';
  if (percentComplete >= 100) {
    milestoneTier = 'Zero-Trust Certified';
  } else if (percentComplete >= 70) {
    milestoneTier = 'Operator Ready';
  } else if (percentComplete >= 30) {
    milestoneTier = 'Calibrated';
  }

  return {
    completedCount,
    totalCount,
    percentComplete,
    nextStep,
    milestoneTier,
  };
}
