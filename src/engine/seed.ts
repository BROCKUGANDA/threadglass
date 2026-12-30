import {
  AuditEvent,
  EvidenceRecord,
  GraphEdge,
  GraphNode,
  IntegrationConnector,
  PathSpecRule,
  RemediationPlan,
  SimulationScenario,
  TenantWorkspace,
} from './types';
import { computeTamperEvidentHash } from './security';
import { auditChainPayload, evidenceChainPayload } from './integrity';

export const NORTHSTAR_WORKSPACE: TenantWorkspace = {
  id: 'northstar-demo',
  name: 'NORTHSTAR INDUSTRIES',
  slug: 'northstar-industries',
  plan: 'enterprise',
  isDemo: true,
  retentionDays: 365,
  aiEnabled: true,
  lastSyncAt: '2026-12-19T09:42:00Z',
  snapshotId: 'snap-2026-12-19-0942',
};

const mkIdentity = (
  id: string,
  displayName: string,
  category: GraphNode['category'],
  provider: string,
  owner: string | null,
  environment: GraphNode['environment'],
  accountState: GraphNode['accountState'],
  privilegeLevel: GraphNode['privilegeLevel'],
  permissions: string[],
  applications: string[],
  riskIndicators: string[] = [],
  lastActivityAt: string | null = '2026-12-19T08:15:00Z',
  credentialMeta?: string,
): GraphNode => ({
  id,
  kind: 'identity',
  displayName,
  category,
  provider,
  externalId: `ns-${id}`,
  owner,
  environment,
  accountState,
  privilegeLevel,
  permissions,
  applications,
  credentialMeta,
  lastObservedAt: '2026-12-19T09:42:00Z',
  lastActivityAt,
  evidenceIds: [`ev-${id}-dir`],
  riskIndicators,
  isSyntheticDemo: true,
});

const mkResource = (
  id: string,
  displayName: string,
  category: GraphNode['category'],
  provider: string,
  owner: string | null,
  environment: GraphNode['environment'],
  sensitivity: GraphNode['sensitivity'],
  permissions: string[],
): GraphNode => ({
  id,
  kind: 'resource',
  displayName,
  category,
  provider,
  externalId: `res-${id}`,
  owner,
  environment,
  accountState: 'active',
  privilegeLevel: 'admin',
  sensitivity,
  permissions,
  applications: [],
  lastObservedAt: '2026-12-19T09:42:00Z',
  lastActivityAt: '2026-12-19T09:30:00Z',
  evidenceIds: [`ev-${id}-res`],
  riskIndicators: sensitivity === 'critical' ? ['Critical Asset Boundary'] : [],
  isSyntheticDemo: true,
});

// 34 Identities + 14 Resources = 48 Graph Nodes
export const SEED_NODES: GraphNode[] = [
  // --- Human Identities (8) ---
  mkIdentity('maya-chen-analyst', 'Maya Chen (BI Analyst)', 'human', 'Okta Workforce', 'Revenue Operations', 'production', 'active', 'standard', ['analytics.read', 'agent.invoke:nexus'], ['Looker', 'Nexus AI']),
  mkIdentity('marcus-vance-ciso', 'Marcus Vance (CISO)', 'privileged', 'Okta Workforce', 'Security Leadership', 'production', 'active', 'admin', ['org.admin', 'iam.breakglass'], ['AWS Console', 'Okta Admin']),
  mkIdentity('elena-rostova-eng', 'Elena Rostova (Staff SecEng)', 'privileged', 'Okta Workforce', 'Identity Security', 'production', 'active', 'admin', ['iam.policy.write', 'pathspec.approve'], ['GitHub Enterprise', 'AWS IAM']),
  mkIdentity('devon-brooks-devops', 'Devon Brooks (Platform SRE)', 'privileged', 'Okta Workforce', 'Cloud Infrastructure', 'production', 'active', 'elevated', ['eks.deploy', 'terraform.apply'], ['AWS EKS', 'GitHub Enterprise']),
  mkIdentity('priya-patel-mkt', 'Priya Patel (Growth Lead)', 'human', 'Okta Workforce', 'Marketing', 'staging', 'active', 'standard', ['campaign.write', 'agent.invoke:growth'], ['HubSpot', 'Growth Agent']),
  mkIdentity('liam-contractor-ui', 'Liam Carter (Contractor)', 'external', 'Okta B2B Guest', null, 'staging', 'active', 'elevated', ['repo.contribute', 'ci.trigger'], ['GitHub Enterprise', 'Slack'], ['External contractor without internal owner', 'Indirect role assumption path']),
  mkIdentity('claire-audit-lead', 'Claire Moreau (Compliance)', 'human', 'Okta Workforce', 'GRC & Audit', 'production', 'active', 'read_only', ['evidence.read', 'report.export'], ['Vanta', 'Snowflake']),
  mkIdentity('noah-former-sre', 'Noah Sterling (Departed SRE)', 'human', 'Okta Workforce', null, 'production', 'stale', 'elevated', ['aws.role.legacy'], ['AWS IAM'], ['Stale identity — 142d since last login'], '2026-07-29T11:04:00Z'),

  // --- AI Agents & Sub-Identities (7) ---
  mkIdentity('nexus-reporting-agent', 'Nexus Reporting Agent', 'ai_agent', 'OpenAI Enterprise Runtime', 'Revenue Operations', 'production', 'active', 'elevated', ['mcp.connect:warehouse', 'analytics.query'], ['MCP Warehouse Bridge', 'BI Replica Proxy'], ['Transitive 4-hop reachability to Prod Customer Ledger']),
  mkIdentity('agent-sub-sql-planner', 'Nexus SQL Sub-Planner', 'agent_sub', 'OpenAI Enterprise Runtime', 'Revenue Operations', 'staging', 'active', 'standard', ['sql.plan', 'schema.inspect'], ['BI Replica Proxy']),
  mkIdentity('growth-campaign-agent', 'Growth Campaign Agent', 'ai_agent', 'LangGraph Cloud', 'Marketing', 'staging', 'active', 'elevated', ['crm.read', 'mcp.connect:crm'], ['HubSpot OAuth', 'MCP CRM Sync'], ['Requests broad OAuth scopes']),
  mkIdentity('triage-soc-copilot', 'Sentinel Triage Copilot', 'ai_agent', 'Internal Agent Mesh', 'SecOps', 'production', 'active', 'standard', ['siem.read', 'finding.summarize'], ['Datadog SIEM']),
  mkIdentity('pr-review-bot-agent', 'CodeGuard Review Agent', 'ai_agent', 'GitHub Copilot Runtime', 'Developer Productivity', 'development', 'active', 'elevated', ['pull_request.write', 'mcp.connect:repo'], ['GitHub Enterprise', 'MCP Repo Indexer']),
  mkIdentity('agent-sub-embedding', 'CodeGuard Vector Worker', 'agent_sub', 'Internal Agent Mesh', null, 'development', 'active', 'standard', ['vector.upsert'], ['GitHub Enterprise'], ['Unowned sub-agent worker']),
  mkIdentity('shadow-support-agent', 'Shadow Support Auto-Triage', 'ai_agent', 'Unverified Webhook', null, 'production', 'orphaned', 'elevated', ['zendesk.read', 'crm.export'], ['Zendesk OAuth'], ['Unregistered AI agent without owner']),

  // --- MCP Servers (3) ---
  mkIdentity('mcp-warehouse-bridge', 'MCP Warehouse Bridge', 'mcp_server', 'Anthropic MCP Registry', 'Data Engineering', 'production', 'active', 'elevated', ['warehouse.query', 'sts.assume_etl'], ['Snowflake', 'AWS STS'], ['Assumes legacy ETL service role with prod write permissions']),
  mkIdentity('mcp-repo-indexer', 'MCP Repo Indexer (Unapproved)', 'mcp_server', 'Self-Hosted MCP', null, 'development', 'orphaned', 'elevated', ['git.clone.all', 'secrets.scan'], ['GitHub Enterprise'], ['Unapproved MCP server with repository clone access']),
  mkIdentity('mcp-crm-connector', 'MCP CRM Sync Bridge', 'mcp_server', 'Anthropic MCP Registry', 'Marketing Ops', 'staging', 'active', 'standard', ['hubspot.contacts.read'], ['HubSpot']),

  // --- Service Accounts, Workloads, OAuth Apps, API Tokens, External (16) ---
  mkIdentity('svc-etl-legacy-sync', 'svc-etl-legacy-sync', 'service', 'AWS IAM', null, 'production', 'stale', 'admin', ['ledger.read', 'ledger.write', 'kms.decrypt'], ['Prod Customer Ledger', 'Treasury Vault'], ['Unowned service identity', 'Expired key rotation overdue by 210d', 'Active despite expiry'], '2026-12-18T02:10:00Z', 'IAM AccessKey AKIA****9F2A (expired 2026-05-01, active)'),
  mkIdentity('bi-read-replica-proxy', 'BI Read-Replica Proxy', 'service', 'Snowflake', 'Data Engineering', 'staging', 'active', 'read_only', ['staging_mart.select'], ['Staging Analytics Mart']),
  mkIdentity('svc-ci-deploy-runner', 'GitHub Actions Prod Runner', 'workload', 'AWS EKS OIDC', 'Cloud Infrastructure', 'production', 'active', 'admin', ['iam.passrole', 'ecr.push', 'eks.admin'], ['AWS IAM Control Plane', 'Core Monorepo']),
  mkIdentity('wkld-billing-worker', 'Billing Reconciliation Pod', 'workload', 'AWS EKS OIDC', 'Payments Platform', 'production', 'active', 'elevated', ['ledger.append', 'vault.sign'], ['Prod Customer Ledger', 'Treasury Vault']),
  mkIdentity('wkld-analytics-spark', 'Spark Aggregation Cluster', 'workload', 'AWS EMR', 'Data Engineering', 'staging', 'active', 'standard', ['staging_mart.write'], ['Staging Analytics Mart']),
  mkIdentity('oauth-looker-connector', 'Looker BI OAuth App', 'oauth_app', 'Google Workspace OAuth', 'Revenue Operations', 'staging', 'active', 'standard', ['drive.readonly', 'bigquery.read'], ['Staging Analytics Mart']),
  mkIdentity('oauth-hubspot-sync', 'HubSpot Marketing OAuth', 'oauth_app', 'Okta OAuth', 'Marketing', 'staging', 'active', 'elevated', ['contacts.read_write', 'email.send'], ['CRM Lead Store']),
  mkIdentity('oauth-legacy-slack-export', 'Legacy Slack Archiver App', 'oauth_app', 'Slack Workspace', null, 'production', 'stale', 'elevated', ['channels.history', 'files.read', 'admin.users'], ['Executive Slack Archive'], ['Forgotten OAuth grant with admin.users scope'], '2026-03-11T16:40:00Z'),
  mkIdentity('oauth-zendesk-bridge', 'Zendesk Ticket Sync App', 'oauth_app', 'Okta OAuth', 'Customer Support', 'production', 'active', 'standard', ['tickets.read', 'customer_notes.read'], ['Support Case Store']),
  mkIdentity('tok-terraform-state', 'Terraform Cloud API Token', 'api_token', 'HashiCorp Cloud', 'Cloud Infrastructure', 'production', 'active', 'admin', ['state.read_write', 'iam.plan'], ['AWS IAM Control Plane'], undefined, '2026-12-19T06:00:00Z', 'Bearer Token tg_mask_tf_8812 (rotates quarterly)'),
  mkIdentity('tok-ci-bot-pat', 'Legacy Build Bot PAT', 'api_token', 'GitHub Enterprise', null, 'development', 'stale', 'elevated', ['repo:all', 'admin:org_hook'], ['Core Monorepo'], ['Unowned classic PAT with admin:org_hook'], '2026-06-14T19:20:00Z', 'GitHub PAT ghp_****441x (no expiry)'),
  mkIdentity('svc-vault-rotator', 'KMS Secret Rotator', 'service', 'AWS IAM', 'Identity Security', 'production', 'active', 'admin', ['kms.rotate', 'secrets.write'], ['Treasury Vault']),
  mkIdentity('svc-role-alpha', 'Legacy Role Alpha', 'service', 'AWS IAM', 'Cloud Infrastructure', 'staging', 'stale', 'elevated', ['sts.assume:beta'], ['AWS IAM']),
  mkIdentity('svc-role-beta', 'Legacy Role Beta', 'service', 'AWS IAM', 'Cloud Infrastructure', 'staging', 'stale', 'elevated', ['sts.assume:alpha'], ['AWS IAM'], ['Circular delegation member']),
  mkIdentity('ext-vendor-meridian', 'Meridian Tax Partner API', 'external', 'Partner Federation', 'Finance Ops', 'production', 'active', 'read_only', ['tax_reports.read'], ['Partner SFTP Drop']),
  mkIdentity('ext-auditor-kestrel', 'Kestrel External Assessor', 'external', 'Okta B2B Guest', 'GRC & Audit', 'production', 'active', 'read_only', ['evidence.read'], ['Evidence Export Bucket']),

  // --- Resources (14) ---
  mkResource('prod-customer-ledger', 'Production Customer Records', 'database', 'AWS RDS PostgreSQL', 'Payments Platform', 'production', 'critical', ['pii.ssn_masked', 'billing.iban', 'customer.records']),
  mkResource('prod-treasury-vault', 'Production Treasury KMS Vault', 'secret_vault', 'AWS KMS / Secrets', 'Security Leadership', 'production', 'critical', ['signing_keys', 'db_root_creds']),
  mkResource('prod-iam-control-plane', 'AWS IAM Control Plane', 'admin_console', 'AWS IAM', 'Cloud Infrastructure', 'production', 'critical', ['iam.create_role', 'iam.attach_policy']),
  mkResource('github-core-monorepo', 'Northstar Core Monorepo', 'repository', 'GitHub Enterprise', 'Engineering', 'production', 'high', ['source.proprietary', 'deploy.workflows']),
  mkResource('hr-payroll-store', 'HR & Payroll Compensation Store', 'database', 'Workday Cloud', 'People Ops', 'production', 'critical', ['compensation.records', 'employee.pii']),
  mkResource('staging-analytics-mart', 'Staging Analytics Mart', 'analytics_mart', 'Snowflake', 'Data Engineering', 'staging', 'moderate', ['agg.metrics', 'anonymized_kpis']),
  mkResource('crm-lead-store', 'Marketing CRM Lead Store', 'saas_app', 'HubSpot', 'Marketing', 'staging', 'moderate', ['leads.email', 'campaign.events']),
  mkResource('support-case-store', 'Customer Support Tickets', 'saas_app', 'Zendesk', 'Customer Support', 'production', 'high', ['ticket.threads', 'attachments']),
  mkResource('exec-slack-archive', 'Executive Slack Archive', 'cloud_storage', 'AWS S3', 'IT Operations', 'production', 'high', ['board.messages', 'incident.channels']),
  mkResource('partner-sftp-drop', 'Partner Tax Exchange Drop', 'cloud_storage', 'AWS S3', 'Finance Ops', 'production', 'moderate', ['tax.filings']),
  mkResource('evidence-export-bucket', 'Compliance Evidence Bucket', 'cloud_storage', 'AWS S3', 'GRC & Audit', 'production', 'moderate', ['soc2.artifacts']),
  mkResource('siem-telemetry-stream', 'Datadog Security Telemetry', 'api_gateway', 'Datadog SIEM', 'SecOps', 'production', 'high', ['auth.events', 'audit.logs']),
  mkResource('dev-sandbox-cluster', 'Developer Preview Cluster', 'admin_console', 'AWS EKS', 'Developer Productivity', 'development', 'internal', ['pods.debug']),
  mkResource('internal-docs-wiki', 'Engineering Architecture Wiki', 'saas_app', 'Notion', 'Engineering', 'staging', 'internal', ['runbooks.read']),
];

let edgeIdx = 1;
const mkEdge = (
  source: string,
  target: string,
  type: GraphEdge['type'],
  permissionScope: string,
  environment: GraphEdge['environment'],
  sourceSystem: string,
  isDirect: boolean,
  confidence: GraphEdge['confidence'] = 'confirmed',
  opts: Partial<GraphEdge> = {},
): GraphEdge => {
  const num = edgeIdx++;
  return {
    id: opts.id ?? `edge-${String(num).padStart(3, '0')}`,
    source,
    target,
    type,
    permissionScope,
    environment,
    evidenceId: opts.evidenceId === undefined ? `ev-edge-${String(num).padStart(3, '0')}` : opts.evidenceId,
    createdAt: '2026-04-12T10:00:00Z',
    expiresAt: opts.expiresAt ?? null,
    lastObservedAt: '2026-12-19T09:40:00Z',
    owner: opts.owner ?? 'Platform IAM',
    confidence,
    sourceSystem,
    isDirect,
    isExpired: opts.isExpired ?? false,
    isLegitimateRequired: opts.isLegitimateRequired ?? false,
  };
};

// 62 Typed Directional Edges
export const SEED_EDGES: GraphEdge[] = [
  // === FLAGSHIP 4-HOP ATTACK CHAIN ===
  // Maya Chen -> Nexus Reporting Agent -> MCP Warehouse Bridge -> svc-etl-legacy-sync -> Production Customer Records
  mkEdge('maya-chen-analyst', 'nexus-reporting-agent', 'INVOKES', 'agent.invoke:nexus-reporting', 'production', 'Okta Workforce', true, 'confirmed', { id: 'edge-flagship-1', isLegitimateRequired: true, owner: 'Revenue Operations' }),
  mkEdge('nexus-reporting-agent', 'mcp-warehouse-bridge', 'CONNECTS_TO', 'mcp.tool:warehouse.query', 'production', 'Anthropic MCP Registry', true, 'confirmed', { id: 'edge-flagship-2', isLegitimateRequired: true, owner: 'Data Engineering' }),
  mkEdge('mcp-warehouse-bridge', 'svc-etl-legacy-sync', 'ASSUMES_ROLE', 'sts:AssumeRole(etl-legacy-admin)', 'production', 'AWS IAM', false, 'confirmed', { id: 'edge-flagship-3-bridge', owner: null }),
  mkEdge('svc-etl-legacy-sync', 'prod-customer-ledger', 'WRITES', 'rds:ReadWrite(*)', 'production', 'AWS IAM', true, 'confirmed', { id: 'edge-flagship-4-ledger', isExpired: true, expiresAt: '2026-05-01T00:00:00Z', owner: null }),
  mkEdge('svc-etl-legacy-sync', 'prod-treasury-vault', 'READS', 'kms:Decrypt(*)', 'production', 'AWS KMS', true, 'inferred', { id: 'edge-flagship-5-vault', owner: null }),

  // === LEGITIMATE PRESERVATION PATH (Must remain intact!) ===
  mkEdge('nexus-reporting-agent', 'bi-read-replica-proxy', 'CONNECTS_TO', 'analytics.query:readonly', 'staging', 'Snowflake', true, 'confirmed', { id: 'edge-legit-1', isLegitimateRequired: true }),
  mkEdge('bi-read-replica-proxy', 'staging-analytics-mart', 'READS', 'SELECT ON analytics_mart.*', 'staging', 'Snowflake', true, 'confirmed', { id: 'edge-legit-2', isLegitimateRequired: true }),
  mkEdge('nexus-reporting-agent', 'agent-sub-sql-planner', 'SPAWNED_BY', 'subagent.sql_plan', 'staging', 'OpenAI Runtime', true, 'confirmed', { id: 'edge-legit-3', isLegitimateRequired: true }),
  mkEdge('agent-sub-sql-planner', 'bi-read-replica-proxy', 'INVOKES', 'sql.plan:readonly', 'staging', 'OpenAI Runtime', true, 'confirmed', { id: 'edge-legit-4', isLegitimateRequired: true }),

  // === ATTACK CHAIN 2: Contractor -> Unapproved MCP / Build Bot PAT -> Core Monorepo & IAM ===
  mkEdge('liam-contractor-ui', 'pr-review-bot-agent', 'INVOKES', 'copilot.review.trigger', 'development', 'GitHub Enterprise', true, 'confirmed', { id: 'edge-contractor-1' }),
  mkEdge('pr-review-bot-agent', 'mcp-repo-indexer', 'CONNECTS_TO', 'mcp.tool:repo.scan', 'development', 'Self-Hosted MCP', true, 'inferred', { id: 'edge-contractor-2-mcp' }),
  mkEdge('mcp-repo-indexer', 'tok-ci-bot-pat', 'DELEGATES_TO', 'token.exchange:pat', 'development', 'GitHub Enterprise', false, 'confirmed', { id: 'edge-contractor-3-pat' }),
  mkEdge('tok-ci-bot-pat', 'github-core-monorepo', 'ADMINISTERS', 'repo:all, admin:org_hook', 'production', 'GitHub Enterprise', true, 'confirmed', { id: 'edge-contractor-4-repo' }),
  mkEdge('tok-ci-bot-pat', 'svc-ci-deploy-runner', 'INVOKES', 'workflow_dispatch:prod', 'production', 'GitHub Actions', false, 'inferred', { id: 'edge-contractor-5' }),
  mkEdge('svc-ci-deploy-runner', 'prod-iam-control-plane', 'ADMINISTERS', 'iam:PassRole, iam:AttachPolicy', 'production', 'AWS IAM', true, 'confirmed', { id: 'edge-contractor-6' }),

  // === ATTACK CHAIN 3: Shadow Support Agent -> Zendesk + Slack Archive ===
  mkEdge('shadow-support-agent', 'oauth-zendesk-bridge', 'DELEGATES_TO', 'oauth:tickets.export', 'production', 'Okta OAuth', true, 'confirmed', { id: 'edge-shadow-1' }),
  mkEdge('oauth-zendesk-bridge', 'support-case-store', 'READS', 'zendesk:tickets.read', 'production', 'Zendesk', true, 'confirmed', { id: 'edge-shadow-2' }),
  mkEdge('shadow-support-agent', 'oauth-legacy-slack-export', 'CONNECTS_TO', 'slack:archive.fetch', 'production', 'Slack Workspace', false, 'inferred', { id: 'edge-shadow-3' }),
  mkEdge('oauth-legacy-slack-export', 'exec-slack-archive', 'READS', 's3:GetObject(exec-archive/*)', 'production', 'AWS S3', true, 'confirmed', { id: 'edge-shadow-4', isExpired: true, expiresAt: '2026-06-01T00:00:00Z' }),

  // === ATTACK CHAIN 4: Departed SRE Stale Privilege ===
  mkEdge('noah-former-sre', 'tok-terraform-state', 'AUTHENTICATES_TO', 'tfc:org_token', 'production', 'HashiCorp Cloud', true, 'confirmed', { id: 'edge-stale-1', isExpired: true, expiresAt: '2026-08-01T00:00:00Z' }),
  mkEdge('tok-terraform-state', 'prod-iam-control-plane', 'WRITES', 'iam:* (via TF state)', 'production', 'AWS IAM', true, 'confirmed', { id: 'edge-stale-2' }),

  // === CIRCULAR DELEGATION ===
  mkEdge('svc-role-alpha', 'svc-role-beta', 'ASSUMES_ROLE', 'sts:AssumeRole(beta)', 'staging', 'AWS IAM', true, 'confirmed', { id: 'edge-cycle-1' }),
  mkEdge('svc-role-beta', 'svc-role-alpha', 'ASSUMES_ROLE', 'sts:AssumeRole(alpha)', 'staging', 'AWS IAM', true, 'confirmed', { id: 'edge-cycle-2' }),

  // === ADDITIONAL REALISTIC ENTERPRISE GRAPH EDGES (Total 62) ===
  mkEdge('marcus-vance-ciso', 'prod-iam-control-plane', 'ADMINISTERS', 'iam.breakglass', 'production', 'AWS IAM', true, 'confirmed'),
  mkEdge('marcus-vance-ciso', 'siem-telemetry-stream', 'READS', 'siem.executive', 'production', 'Datadog SIEM', true, 'confirmed'),
  mkEdge('elena-rostova-eng', 'prod-iam-control-plane', 'ADMINISTERS', 'iam.policy.review', 'production', 'AWS IAM', true, 'confirmed'),
  mkEdge('elena-rostova-eng', 'svc-vault-rotator', 'OWNS', 'owner:kms-rotator', 'production', 'AWS IAM', true, 'confirmed'),
  mkEdge('elena-rostova-eng', 'github-core-monorepo', 'WRITES', 'security.policies', 'production', 'GitHub Enterprise', true, 'confirmed'),
  mkEdge('devon-brooks-devops', 'svc-ci-deploy-runner', 'OWNS', 'owner:eks-runner', 'production', 'GitHub Actions', true, 'confirmed'),
  mkEdge('devon-brooks-devops', 'dev-sandbox-cluster', 'ADMINISTERS', 'eks:cluster-admin', 'development', 'AWS EKS', true, 'confirmed'),
  mkEdge('devon-brooks-devops', 'tok-terraform-state', 'AUTHENTICATES_TO', 'tfc:apply', 'production', 'HashiCorp Cloud', true, 'confirmed'),
  mkEdge('priya-patel-mkt', 'growth-campaign-agent', 'INVOKES', 'agent.invoke:growth', 'staging', 'LangGraph Cloud', true, 'confirmed'),
  mkEdge('growth-campaign-agent', 'mcp-crm-connector', 'CONNECTS_TO', 'mcp.tool:crm.sync', 'staging', 'Anthropic MCP Registry', true, 'confirmed'),
  mkEdge('mcp-crm-connector', 'oauth-hubspot-sync', 'DELEGATES_TO', 'oauth:contacts.read', 'staging', 'Okta OAuth', true, 'confirmed'),
  mkEdge('oauth-hubspot-sync', 'crm-lead-store', 'WRITES', 'hubspot:leads.write', 'staging', 'HubSpot', true, 'confirmed'),
  mkEdge('claire-audit-lead', 'evidence-export-bucket', 'READS', 's3:GetObject(evidence/*)', 'production', 'AWS S3', true, 'confirmed'),
  mkEdge('claire-audit-lead', 'ext-auditor-kestrel', 'TRUSTS', 'b2b.guest.sponsor', 'production', 'Okta Workforce', true, 'confirmed'),
  mkEdge('ext-auditor-kestrel', 'evidence-export-bucket', 'READS', 's3:GetObject(soc2-2026/*)', 'production', 'AWS S3', true, 'confirmed'),
  mkEdge('ext-vendor-meridian', 'partner-sftp-drop', 'READS', 's3:GetObject(tax/*)', 'production', 'AWS S3', true, 'confirmed'),
  mkEdge('triage-soc-copilot', 'siem-telemetry-stream', 'READS', 'datadog:logs.query', 'production', 'Datadog SIEM', true, 'confirmed'),
  mkEdge('triage-soc-copilot', 'support-case-store', 'READS', 'zendesk:security_alerts', 'production', 'Zendesk', true, 'confirmed'),
  mkEdge('wkld-billing-worker', 'prod-customer-ledger', 'WRITES', 'rds:InsertBillingEntry', 'production', 'AWS RDS', true, 'confirmed'),
  mkEdge('wkld-billing-worker', 'prod-treasury-vault', 'READS', 'kms:SignInvoice', 'production', 'AWS KMS', true, 'confirmed'),
  mkEdge('svc-vault-rotator', 'prod-treasury-vault', 'ADMINISTERS', 'kms:RotateKeys', 'production', 'AWS KMS', true, 'confirmed'),
  mkEdge('wkld-analytics-spark', 'staging-analytics-mart', 'WRITES', 'snowflake:InsertKPI', 'staging', 'Snowflake', true, 'confirmed'),
  mkEdge('oauth-looker-connector', 'staging-analytics-mart', 'READS', 'snowflake:SelectKPI', 'staging', 'Snowflake', true, 'confirmed'),
  mkEdge('maya-chen-analyst', 'oauth-looker-connector', 'AUTHENTICATES_TO', 'oauth:looker', 'staging', 'Google Workspace OAuth', true, 'confirmed'),
  mkEdge('pr-review-bot-agent', 'agent-sub-embedding', 'SPAWNED_BY', 'subagent.vectorize', 'development', 'GitHub Copilot', true, 'confirmed'),
  mkEdge('agent-sub-embedding', 'internal-docs-wiki', 'READS', 'notion:eng_docs', 'staging', 'Notion', true, 'confirmed'),
  mkEdge('pr-review-bot-agent', 'dev-sandbox-cluster', 'CAN_ACCESS', 'eks:preview_namespace', 'development', 'AWS EKS', true, 'confirmed'),
  mkEdge('svc-ci-deploy-runner', 'github-core-monorepo', 'READS', 'git:checkout', 'production', 'GitHub Enterprise', true, 'confirmed'),
  mkEdge('svc-ci-deploy-runner', 'dev-sandbox-cluster', 'ADMINISTERS', 'eks:deploy_preview', 'development', 'AWS EKS', true, 'confirmed'),
  mkEdge('elena-rostova-eng', 'triage-soc-copilot', 'OWNS', 'owner:soc-copilot', 'production', 'Okta Workforce', true, 'confirmed'),
  mkEdge('elena-rostova-eng', 'siem-telemetry-stream', 'READS', 'datadog:audit_search', 'production', 'Datadog SIEM', true, 'confirmed'),
  mkEdge('maya-chen-analyst', 'internal-docs-wiki', 'READS', 'notion:bi_handbook', 'staging', 'Notion', true, 'confirmed'),
  mkEdge('devon-brooks-devops', 'github-core-monorepo', 'WRITES', 'git:infra_pr', 'production', 'GitHub Enterprise', true, 'confirmed'),
  mkEdge('marcus-vance-ciso', 'hr-payroll-store', 'READS', 'workday:exec_review', 'production', 'Workday Cloud', true, 'confirmed'),
  mkEdge('claire-audit-lead', 'siem-telemetry-stream', 'READS', 'datadog:compliance_logs', 'production', 'Datadog SIEM', true, 'confirmed'),
  mkEdge('wkld-analytics-spark', 'internal-docs-wiki', 'READS', 'notion:data_dictionary', 'staging', 'Notion', true, 'confirmed'),
  mkEdge('svc-role-alpha', 'staging-analytics-mart', 'READS', 'snowflake:legacy_view', 'staging', 'Snowflake', true, 'confirmed'),
  mkEdge('oauth-hubspot-sync', 'crm-lead-store', 'READS', 'hubspot:campaigns.read', 'staging', 'HubSpot', true, 'confirmed'),
  mkEdge('growth-campaign-agent', 'internal-docs-wiki', 'READS', 'notion:brand_guidelines', 'staging', 'Notion', true, 'confirmed'),
];

export const SEED_KNOWN_EVIDENCE_IDS: ReadonlySet<string> = new Set(
  SEED_EDGES.map((e) => e.evidenceId).filter((id): id is string => Boolean(id)),
);

export const SEED_PATHSPEC_RULES: PathSpecRule[] = [
  {
    id: 'deny-reporting-agent-prod-ledger',
    name: 'Prevent AI Reporting Agent access to Production Customer Records',
    version: 2,
    description: 'An AI reporting agent must never reach production customer records directly or via indirect MCP/service-role delegation.',
    subject: { identity: 'nexus-reporting-agent' },
    target: { resource: 'prod-customer-ledger' },
    condition: { type: 'unreachable', maximum_hops: 8, environment: 'production' },
    verification: { require_evidence: true, include_indirect_access: true },
    severity: 'critical',
    enabled: true,
    yaml: `id: deny-reporting-agent-prod-ledger
name: Prevent AI Reporting Agent access to Production Customer Records
version: 2
description: An AI reporting agent must never reach production customer records directly or via indirect MCP/service-role delegation.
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
  include_indirect_access: true
severity: critical
enabled: true`,
  },
  {
    id: 'deny-contractor-prod-iam',
    name: 'Block Contractor Escalation to AWS IAM Control Plane',
    version: 1,
    description: 'External contractor identities must not reach production IAM administrative control planes through bots or PAT tokens.',
    subject: { identity: 'liam-contractor-ui' },
    target: { resource: 'prod-iam-control-plane' },
    condition: { type: 'unreachable', maximum_hops: 6, environment: 'production' },
    verification: { require_evidence: true, include_indirect_access: true },
    severity: 'critical',
    enabled: true,
    yaml: `id: deny-contractor-prod-iam
name: Block Contractor Escalation to AWS IAM Control Plane
version: 1
description: External contractor identities must not reach production IAM administrative control planes through bots or PAT tokens.
subject:
  identity: liam-contractor-ui
target:
  resource: prod-iam-control-plane
condition:
  type: unreachable
  maximum_hops: 6
  environment: production
verification:
  require_evidence: true
  include_indirect_access: true
severity: critical
enabled: true`,
  },
  {
    id: 'deny-unapproved-mcp-core-repo',
    name: 'Block Unapproved MCP Server Access to Core Monorepo',
    version: 1,
    description: 'Unapproved self-hosted MCP servers must remain isolated from proprietary source repositories.',
    subject: { identity: 'mcp-repo-indexer' },
    target: { resource: 'github-core-monorepo' },
    condition: { type: 'unreachable', maximum_hops: 4, environment: 'all' },
    verification: { require_evidence: true, include_indirect_access: true },
    severity: 'high',
    enabled: true,
    yaml: `id: deny-unapproved-mcp-core-repo
name: Block Unapproved MCP Server Access to Core Monorepo
version: 1
description: Unapproved self-hosted MCP servers must remain isolated from proprietary source repositories.
subject:
  identity: mcp-repo-indexer
target:
  resource: github-core-monorepo
condition:
  type: unreachable
  maximum_hops: 4
  environment: all
verification:
  require_evidence: true
  include_indirect_access: true
severity: high
enabled: true`,
  },
  {
    id: 'deny-external-partner-treasury',
    name: 'Isolate External Tax Partner from Treasury KMS Vault',
    version: 1,
    description: 'Third-party federation identities must remain strictly confined to the partner drop bucket.',
    subject: { identity: 'ext-vendor-meridian' },
    target: { resource: 'prod-treasury-vault' },
    condition: { type: 'unreachable', maximum_hops: 8, environment: 'production' },
    verification: { require_evidence: true, include_indirect_access: true },
    severity: 'critical',
    enabled: true,
    yaml: `id: deny-external-partner-treasury
name: Isolate External Tax Partner from Treasury KMS Vault
version: 1
description: Third-party federation identities must remain strictly confined to the partner drop bucket.
subject:
  identity: ext-vendor-meridian
target:
  resource: prod-treasury-vault
condition:
  type: unreachable
  maximum_hops: 8
  environment: production
verification:
  require_evidence: true
  include_indirect_access: true
severity: critical
enabled: true`,
  },
  {
    id: 'allow-reporting-agent-staging-mart',
    name: 'Preserve Legitimate Reporting Agent Access to Staging Analytics Mart',
    version: 1,
    description: 'Operational preservation test: Nexus Reporting Agent must retain read access to anonymized staging analytics.',
    subject: { identity: 'nexus-reporting-agent' },
    target: { resource: 'staging-analytics-mart' },
    condition: { type: 'reachable', maximum_hops: 4, environment: 'staging' },
    verification: { require_evidence: true, include_indirect_access: true },
    severity: 'medium',
    enabled: true,
    yaml: `id: allow-reporting-agent-staging-mart
name: Preserve Legitimate Reporting Agent Access to Staging Analytics Mart
version: 1
description: "Operational preservation test: Nexus Reporting Agent must retain read access to anonymized staging analytics."
subject:
  identity: nexus-reporting-agent
target:
  resource: staging-analytics-mart
condition:
  type: reachable
  maximum_hops: 4
  environment: staging
verification:
  require_evidence: true
  include_indirect_access: true
severity: medium
enabled: true`,
  },
];

export const SEED_SCENARIOS: SimulationScenario[] = [
  {
    id: 'sim-nexus-agent-compromise',
    name: 'Prompt Injection Compromise: Nexus Reporting Agent',
    compromisedId: 'nexus-reporting-agent',
    scenarioType: 'ai_agent_compromised',
    maxHops: 5,
    mitigatedEdgeIds: [],
    createdAt: '2026-12-19T08:30:00Z',
  },
  {
    id: 'sim-contractor-compromise',
    name: 'Contractor Workstation Credential Phish',
    compromisedId: 'liam-contractor-ui',
    scenarioType: 'human_identity_compromised',
    maxHops: 6,
    mitigatedEdgeIds: [],
    createdAt: '2026-12-19T07:50:00Z',
  },
  {
    id: 'sim-shadow-agent-compromise',
    name: 'Orphaned Support Agent Webhook Hijack',
    compromisedId: 'shadow-support-agent',
    scenarioType: 'unapproved_agent_escalation',
    maxHops: 4,
    mitigatedEdgeIds: [],
    createdAt: '2026-12-18T19:15:00Z',
  },
];

export const SEED_REMEDIATIONS: RemediationPlan[] = [
  {
    id: 'rem-break-mcp-etl-bridge',
    findingId: 'finding-nexus-reporting-agent-to-prod-customer-ledger',
    ruleId: 'deny-reporting-agent-prod-ledger',
    title: 'Sever MCP Warehouse Bridge ASSUMES_ROLE to svc-etl-legacy-sync',
    affectedIdentityId: 'mcp-warehouse-bridge',
    targetEdgeId: 'edge-flagship-3-bridge',
    currentPermission: 'sts:AssumeRole(etl-legacy-admin) -> Prod Customer Ledger (*)',
    proposedPermission: 'Revoke legacy ETL AssumeRole; route all queries via BI Read-Replica Proxy',
    proposedAction: 'remove_edge',
    businessJustification:
      'Breaks indirect 3-hop/4-hop path from Maya Chen and Nexus Reporting Agent to Production Customer Records while preserving legitimate read access to Staging Analytics Mart.',
    riskReductionEstimate: 84,
    status: 'proposed',
    proposedBy: 'elena-rostova-eng',
    approvedBy: null,
    approvalExpiresAt: '2026-12-26T23:59:59Z',
    idempotencyKey: 'idem-rem-mcp-etl-001',
    rollbackInstructions:
      'Restore sts:AssumeRole trust policy ARN arn:aws:iam::northstar:role/etl-legacy-admin on MCP Warehouse Bridge IAM role if batch backfill requires emergency override.',
    beforePathCount: 1,
    afterPathCount: 0,
    preservationChecks: [
      {
        ruleId: 'allow-reporting-agent-staging-mart',
        ruleName: 'Preserve Legitimate Reporting Agent Access to Staging Analytics Mart',
        passed: true,
      },
    ],
    createdAt: '2026-12-19T09:10:00Z',
    updatedAt: '2026-12-19T09:10:00Z',
  },
  {
    id: 'rem-revoke-unapproved-mcp-pat',
    findingId: 'finding-liam-contractor-ui-to-prod-iam-control-plane',
    ruleId: 'deny-contractor-prod-iam',
    title: 'Revoke Unowned Legacy Build Bot PAT & Quarantine Self-Hosted MCP',
    affectedIdentityId: 'tok-ci-bot-pat',
    targetEdgeId: 'edge-contractor-3-pat',
    currentPermission: 'token.exchange:pat -> repo:all, admin:org_hook',
    proposedPermission: 'Revoke classic PAT ghp_****441x and block self-hosted MCP token exchange',
    proposedAction: 'expire_grant',
    businessJustification:
      'Eliminates contractor lateral escalation path into Core Monorepo and AWS IAM Control Plane.',
    riskReductionEstimate: 79,
    status: 'simulated',
    proposedBy: 'devon-brooks-devops',
    approvedBy: null,
    approvalExpiresAt: '2026-12-26T23:59:59Z',
    idempotencyKey: 'idem-rem-pat-002',
    rollbackInstructions:
      'Issue scoped fine-grained GitHub App installation token limited to staging-ui repository.',
    beforePathCount: 1,
    afterPathCount: 0,
    preservationChecks: [],
    createdAt: '2026-12-19T08:45:00Z',
    updatedAt: '2026-12-19T09:05:00Z',
  },
];

export const SEED_INTEGRATIONS: IntegrationConnector[] = [
  {
    id: 'conn-okta',
    name: 'Okta Workforce & B2B Directory',
    category: 'Identity Providers',
    status: 'connected',
    requiredPermissions: ['okta.users.read', 'okta.groups.read', 'okta.apps.read'],
    availableScopes: ['users', 'groups', 'oauth_clients', 'session_logs'],
    lastSyncAt: '2026-12-19T09:42:00Z',
    coveragePct: 98,
    errorMessage: null,
    recordsSynced: 18,
    isDemoAdapter: true,
  },
  {
    id: 'conn-aws-iam',
    name: 'AWS IAM & EKS OIDC Federation',
    category: 'Cloud Platforms',
    status: 'connected',
    requiredPermissions: ['iam:GetAccountAuthorizationDetails', 'sts:GetCallerIdentity'],
    availableScopes: ['roles', 'policies', 'workloads', 'kms_grants'],
    lastSyncAt: '2026-12-19T09:41:00Z',
    coveragePct: 96,
    errorMessage: null,
    recordsSynced: 24,
    isDemoAdapter: true,
  },
  {
    id: 'conn-github',
    name: 'GitHub Enterprise Cloud',
    category: 'Development Platforms',
    status: 'connected',
    requiredPermissions: ['read:org', 'repo:status', 'admin:org_hook:read'],
    availableScopes: ['repos', 'pat_tokens', 'actions_oidc', 'copilot_agents'],
    lastSyncAt: '2026-12-19T09:40:00Z',
    coveragePct: 92,
    errorMessage: null,
    recordsSynced: 14,
    isDemoAdapter: true,
  },
  {
    id: 'conn-mcp-registry',
    name: 'Anthropic MCP Registry & Gateway',
    category: 'MCP Ecosystems',
    status: 'connected',
    requiredPermissions: ['mcp.servers.list', 'mcp.tools.inspect'],
    availableScopes: ['approved_servers', 'tool_bindings', 'role_mappings'],
    lastSyncAt: '2026-12-19T09:39:00Z',
    coveragePct: 88,
    errorMessage: null,
    recordsSynced: 9,
    isDemoAdapter: true,
  },
  {
    id: 'conn-openai-agents',
    name: 'AI Agent Runtime Mesh',
    category: 'AI Agent Frameworks',
    status: 'connected',
    requiredPermissions: ['agents.inventory.read', 'delegations.read'],
    availableScopes: ['agent_identities', 'sub_agents', 'tool_calls'],
    lastSyncAt: '2026-12-19T09:41:30Z',
    coveragePct: 94,
    errorMessage: null,
    recordsSynced: 11,
    isDemoAdapter: true,
  },
  {
    id: 'conn-snowflake',
    name: 'Snowflake Data Cloud',
    category: 'SaaS Applications',
    status: 'connected',
    requiredPermissions: ['ACCOUNTUSAGE.READ', 'GRANTS_TO_ROLES'],
    availableScopes: ['roles', 'warehouses', 'table_grants'],
    lastSyncAt: '2026-12-19T09:37:00Z',
    coveragePct: 95,
    errorMessage: null,
    recordsSynced: 10,
    isDemoAdapter: true,
  },
  {
    id: 'conn-slack-legacy',
    name: 'Slack Enterprise Grid',
    category: 'SaaS Applications',
    status: 'degraded',
    requiredPermissions: ['admin.apps:read', 'users:read'],
    availableScopes: ['oauth_apps', 'bot_tokens'],
    lastSyncAt: '2026-12-18T14:22:00Z',
    coveragePct: 61,
    errorMessage: 'OAuth refresh token expired (401 invalid_auth); partial snapshot retained — cannot certify full Slack app coverage.',
    recordsSynced: 5,
    isDemoAdapter: true,
  },
  {
    id: 'conn-datadog',
    name: 'Datadog Cloud SIEM',
    category: 'SIEM & Monitoring',
    status: 'connected',
    requiredPermissions: ['logs_read_data', 'security_monitoring_signals_read'],
    availableScopes: ['auth_signals', 'api_usage'],
    lastSyncAt: '2026-12-19T09:42:00Z',
    coveragePct: 99,
    errorMessage: null,
    recordsSynced: 16,
    isDemoAdapter: true,
  },
];

export function buildSeedEvidenceAndAudit(): {
  evidence: EvidenceRecord[];
  audit: AuditEvent[];
} {
  type RawEvidence = Omit<EvidenceRecord, 'hash' | 'prevHash' | 'chainPayload'>;
  type RawAudit = Omit<AuditEvent, 'hash' | 'prevHash' | 'chainPayload'>;

  // Canonical payload: any change to record metadata (summary, actor,
  // timestamp, scope, etc.) changes the recomputed digest during
  // verifyEvidenceChain / verifyAuditChain.
  const evidencePayload = (r: RawEvidence): string =>
    evidenceChainPayload(r as unknown as Record<string, unknown>);
  const auditPayload = (r: RawAudit): string =>
    auditChainPayload(r as unknown as Record<string, unknown>);

  const rawEvidence: RawEvidence[] = [
    {
      id: 'ev-001',
      category: 'observation',
      sourceSystem: 'AWS IAM',
      sourceObjectId: 'arn:aws:iam::northstar:role/etl-legacy-admin',
      snapshotId: NORTHSTAR_WORKSPACE.snapshotId,
      collectedAt: '2026-12-19T09:41:00Z',
      observedAt: '2026-12-19T09:40:12Z',
      normalizationVersion: 'norm.v2.4',
      redactionStatus: 'clean',
      confidence: 'confirmed',
      summary: 'Trust policy on svc-etl-legacy-sync permits sts:AssumeRole from MCP Warehouse Bridge workload principal.',
      relatedEntityId: 'edge-flagship-3-bridge',
      associatedFindingId: 'finding-nexus-reporting-agent-to-prod-customer-ledger',
    },
    {
      id: 'ev-002',
      category: 'observation',
      sourceSystem: 'AWS IAM / RDS',
      sourceObjectId: 'AKIA****9F2A',
      snapshotId: NORTHSTAR_WORKSPACE.snapshotId,
      collectedAt: '2026-12-19T09:41:00Z',
      observedAt: '2026-12-18T02:10:00Z',
      normalizationVersion: 'norm.v2.4',
      redactionStatus: 'redacted',
      confidence: 'confirmed',
      summary: 'Expired credential (rotation deadline 2026-05-01) attached to unowned svc-etl-legacy-sync still holds rds:ReadWrite(*) on prod-customer-ledger.',
      relatedEntityId: 'edge-flagship-4-ledger',
      associatedFindingId: 'finding-nexus-reporting-agent-to-prod-customer-ledger',
    },
    {
      id: 'ev-003',
      category: 'pathspec_run',
      sourceSystem: 'PathSpec Engine',
      sourceObjectId: 'deny-reporting-agent-prod-ledger@v2',
      snapshotId: NORTHSTAR_WORKSPACE.snapshotId,
      collectedAt: '2026-12-19T09:42:00Z',
      observedAt: '2026-12-19T09:42:00Z',
      normalizationVersion: 'pathspec.v1',
      redactionStatus: 'clean',
      confidence: 'confirmed',
      summary: 'Baseline PathSpec run FAILED: Nexus Reporting Agent reaches Production Customer Records in 3 hops via MCP Warehouse Bridge.',
      relatedEntityId: 'deny-reporting-agent-prod-ledger',
      associatedFindingId: 'finding-nexus-reporting-agent-to-prod-customer-ledger',
      associatedExecutionId: 'exec-baseline-001',
    },
    {
      id: 'ev-004',
      category: 'observation',
      sourceSystem: 'GitHub Enterprise',
      sourceObjectId: 'ghp_****441x',
      snapshotId: NORTHSTAR_WORKSPACE.snapshotId,
      collectedAt: '2026-12-19T09:40:00Z',
      observedAt: '2026-12-19T09:38:00Z',
      normalizationVersion: 'norm.v2.4',
      redactionStatus: 'redacted',
      confidence: 'confirmed',
      summary: 'Unowned classic PAT with admin:org_hook reachable from unapproved MCP Repo Indexer.',
      relatedEntityId: 'edge-contractor-3-pat',
      associatedFindingId: 'finding-liam-contractor-ui-to-prod-iam-control-plane',
    },
    {
      id: 'ev-005',
      category: 'observation',
      sourceSystem: 'Snowflake',
      sourceObjectId: 'BI_READ_REPLICA_ROLE',
      snapshotId: NORTHSTAR_WORKSPACE.snapshotId,
      collectedAt: '2026-12-19T09:37:00Z',
      observedAt: '2026-12-19T09:36:14Z',
      normalizationVersion: 'norm.v2.4',
      redactionStatus: 'clean',
      confidence: 'confirmed',
      summary: 'Legitimate reporting query grant: BI Read-Replica Proxy holds SELECT-only privileges on Staging Analytics Mart.',
      relatedEntityId: 'edge-legit-2',
    },
  ];

  const rawAudit: RawAudit[] = [
    {
      id: 'audit-001',
      actor: 'System Ingestion Pipeline',
      role: 'integration_admin',
      action: 'graph.snapshot.projected',
      targetType: 'graph_snapshot',
      targetId: NORTHSTAR_WORKSPACE.snapshotId,
      timestamp: '2026-12-19T09:42:00Z',
      details: 'Normalized 48 nodes and 62 typed edges from 7 healthy + 1 degraded connectors (synthetic demonstration dataset).',
    },
    {
      id: 'audit-002',
      actor: 'Elena Rostova (Staff SecEng)',
      role: 'engineer',
      action: 'pathspec.suite.executed',
      targetType: 'pathspec_rule',
      targetId: 'deny-reporting-agent-prod-ledger',
      timestamp: '2026-12-19T09:42:10Z',
      details: 'Executed 5 PathSpec invariants: 2 PASS, 3 FAIL (critical indirect exposure detected).',
    },
    {
      id: 'audit-003',
      actor: 'Elena Rostova (Staff SecEng)',
      role: 'engineer',
      action: 'remediation.plan.proposed',
      targetType: 'remediation_plan',
      targetId: 'rem-break-mcp-etl-bridge',
      timestamp: '2026-12-19T09:10:00Z',
      details: 'Proposed revoking sts:AssumeRole on MCP Warehouse Bridge -> svc-etl-legacy-sync (awaiting CISO/Owner approval).',
    },
  ];

  // Build oldest -> newest so each record commits to the previous digest.
  let prevEvidenceHash = 'GENESIS';
  const evidence: EvidenceRecord[] = rawEvidence.map((raw) => {
    const chainPayload = evidencePayload(raw);
    const hash = computeTamperEvidentHash(chainPayload, prevEvidenceHash);
    const record: EvidenceRecord = {
      ...raw,
      hash,
      prevHash: prevEvidenceHash,
      chainPayload,
    };
    prevEvidenceHash = hash;
    return record;
  });

  let prevAuditHash = 'GENESIS';
  const audit: AuditEvent[] = rawAudit.map((raw) => {
    const chainPayload = auditPayload(raw);
    const hash = computeTamperEvidentHash(chainPayload, prevAuditHash);
    const record: AuditEvent = {
      ...raw,
      hash,
      prevHash: prevAuditHash,
      chainPayload,
    };
    prevAuditHash = hash;
    return record;
  });

  // Canonical workspace storage order is newest-first (index 0 = chain head).
  return { evidence: evidence.reverse(), audit: audit.reverse() };
}
