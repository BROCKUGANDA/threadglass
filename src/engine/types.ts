import type { TenantPlan } from './plans';

export type IdentityCategory =
  | 'human'
  | 'privileged'
  | 'service'
  | 'workload'
  | 'oauth_app'
  | 'api_token'
  | 'ai_agent'
  | 'agent_sub'
  | 'mcp_server'
  | 'external';

export type ResourceCategory =
  | 'database'
  | 'repository'
  | 'cloud_storage'
  | 'secret_vault'
  | 'saas_app'
  | 'admin_console'
  | 'analytics_mart'
  | 'api_gateway';

export type NodeKind = 'identity' | 'resource';

export type EdgeType =
  | 'OWNS'
  | 'AUTHENTICATES_TO'
  | 'DELEGATES_TO'
  | 'ASSUMES_ROLE'
  | 'CONNECTS_TO'
  | 'INVOKES'
  | 'READS'
  | 'WRITES'
  | 'ADMINISTERS'
  | 'CONTAINS'
  | 'TRUSTS'
  | 'CAN_ACCESS'
  | 'SPAWNED_BY';

export type ConfidenceLevel = 'confirmed' | 'inferred' | 'simulated';
export type Environment = 'production' | 'staging' | 'development';
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'informational';

export type TenantRole =
  | 'owner'
  | 'ciso'
  | 'analyst'
  | 'engineer'
  | 'integration_admin'
  | 'auditor'
  | 'observer';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  displayName: string;
  category: IdentityCategory | ResourceCategory;
  provider: string;
  externalId: string;
  owner: string | null;
  environment: Environment;
  accountState: 'active' | 'stale' | 'suspended' | 'orphaned';
  privilegeLevel: 'admin' | 'elevated' | 'standard' | 'read_only';
  sensitivity?: 'critical' | 'high' | 'moderate' | 'internal';
  permissions: string[];
  applications: string[];
  credentialMeta?: string;
  lastObservedAt: string;
  lastActivityAt: string | null;
  evidenceIds: string[];
  riskIndicators: string[];
  isSyntheticDemo: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: EdgeType;
  permissionScope: string;
  environment: Environment;
  evidenceId: string | null;
  createdAt: string;
  expiresAt: string | null;
  lastObservedAt: string;
  owner: string | null;
  confidence: ConfidenceLevel;
  sourceSystem: string;
  isDirect: boolean;
  isExpired?: boolean;
  isLegitimateRequired?: boolean;
}

export interface RiskFactorBreakdown {
  privilegeSeverity: number;
  resourceSensitivity: number;
  hopScore: number;
  identityTrustLevel: number;
  exposureConditions: number;
  evidenceFreshness: number;
  ownershipQuality: number;
  controlStrength: number;
  totalScore: number;
  severity: Severity;
  explanations: string[];
}

export interface AttackPath {
  id: string;
  sourceId: string;
  targetId: string;
  nodeIds: string[];
  edgeIds: string[];
  hops: number;
  risk: RiskFactorBreakdown;
  confidence: ConfidenceLevel;
  hasExpiredEdge: boolean;
  hasUnownedNode: boolean;
  evidenceIds: string[];
}

export interface ExposureFinding {
  id: string;
  title: string;
  category:
    | 'indirect_access'
    | 'excessive_agent_delegation'
    | 'expired_active_grant'
    | 'unowned_privilege'
    | 'circular_delegation'
    | 'external_trust';
  severity: Severity;
  risk: RiskFactorBreakdown;
  impactedIdentityIds: string[];
  targetResourceId: string;
  paths: AttackPath[];
  owner: string;
  status: 'open' | 'mitigating' | 'resolved_sim';
  verificationStatus: 'unverified' | 'failing_invariant' | 'verified_sim';
  recommendedAction: string;
  recommendedEdgeId: string;
  evidenceIds: string[];
  /** True when the traversal that produced this finding stopped early. */
  truncated?: boolean;
}

export interface PathSpecRule {
  id: string;
  name: string;
  version: number;
  description: string;
  subject: {
    identity: string;
  };
  target: {
    resource: string;
  };
  condition: {
    type: 'unreachable' | 'reachable';
    maximum_hops: number;
    environment: Environment | 'all';
  };
  verification: {
    require_evidence: boolean;
    include_indirect_access: boolean;
  };
  severity: Exclude<Severity, 'informational'>;
  enabled: boolean;
  yaml: string;
}

export type PathSpecOutcome = 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'ERROR';

export interface PathSpecExecutionResult {
  executionId: string;
  ruleId: string;
  ruleName: string;
  version: number;
  outcome: PathSpecOutcome;
  reason: string;
  evaluatedAt: string;
  pathsFound: AttackPath[];
  evidenceIds: string[];
  missingEvidenceEdgeIds: string[];
  candidateBreakEdgeIds: string[];
  durationMs: number;
}

export type RemediationActionType =
  | 'remove_edge'
  | 'restrict_scope'
  | 'expire_grant'
  | 'enforce_mfa';

export type RemediationStatus =
  | 'proposed'
  | 'simulated'
  | 'in_review'
  | 'approved'
  | 'applied_sim'
  | 'verified'
  | 'rolled_back';

export interface RemediationPlan {
  id: string;
  findingId: string;
  ruleId?: string;
  title: string;
  affectedIdentityId: string;
  targetEdgeId: string;
  currentPermission: string;
  proposedPermission: string;
  proposedAction: RemediationActionType;
  businessJustification: string;
  riskReductionEstimate: number;
  status: RemediationStatus;
  proposedBy: string;
  approvedBy: string | null;
  approvalExpiresAt: string;
  idempotencyKey: string;
  rollbackInstructions: string;
  beforePathCount: number;
  afterPathCount: number;
  preservationChecks: Array<{
    ruleId: string;
    ruleName: string;
    passed: boolean;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface SimulationScenario {
  id: string;
  name: string;
  compromisedId: string;
  scenarioType:
    | 'ai_agent_compromised'
    | 'human_identity_compromised'
    | 'oauth_app_compromised'
    | 'workload_credential_exposed'
    | 'service_account_compromised'
    | 'unapproved_agent_escalation';
  maxHops: number;
  mitigatedEdgeIds: string[];
  createdAt: string;
}

export interface EvidenceRecord {
  id: string;
  category: 'observation' | 'pathspec_run' | 'simulation' | 'remediation' | 'report';
  sourceSystem: string;
  sourceObjectId: string;
  snapshotId: string;
  collectedAt: string;
  observedAt: string;
  normalizationVersion: string;
  hash: string;
  chainPayload?: string;
  prevHash: string;
  redactionStatus: 'clean' | 'redacted';
  confidence: ConfidenceLevel;
  summary: string;
  relatedEntityId: string;
  associatedFindingId?: string;
  associatedExecutionId?: string;
}

export interface AuditEvent {
  id: string;
  actor: string;
  role: TenantRole;
  action: string;
  targetType: string;
  targetId: string;
  timestamp: string;
  hash: string;
  chainPayload?: string;
  prevHash: string;
  details: string;
}

export interface IntegrationConnector {
  id: string;
  name: string;
  category:
    | 'Identity Providers'
    | 'Cloud Platforms'
    | 'SaaS Applications'
    | 'Development Platforms'
    | 'AI Agent Frameworks'
    | 'MCP Ecosystems'
    | 'SIEM & Monitoring';
  status: 'connected' | 'degraded' | 'disconnected';
  requiredPermissions: string[];
  availableScopes: string[];
  lastSyncAt: string | null;
  coveragePct: number;
  errorMessage: string | null;
  recordsSynced: number;
  isDemoAdapter: boolean;
}

export interface TenantWorkspace {
  id: string;
  name: string;
  slug: string;
  plan: TenantPlan;
  /** Server-computed effective plan (trial/expiry aware); falls back to plan. */
  effectivePlan?: TenantPlan;
  isDemo: boolean;
  retentionDays: number;
  aiEnabled: boolean;
  lastSyncAt: string;
  snapshotId: string;
}
