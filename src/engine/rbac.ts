/**
 * Single role-capability matrix for THREADGLASS tenant RBAC.
 *
 * Every TenantRole maps to a closed set of capabilities below. Enforcement is
 * default-deny: anything not listed here (unknown roles, platform privileges
 * outside the explicit platform grant list) is denied. Server routes, views
 * and navigation all read from this module so no role logic is scattered.
 */
import type { TenantRole } from './types';

export type Capability =
  | 'read_graphs'
  | 'remediate'
  | 'approve'
  | 'audit_read'
  | 'audit_append'
  | 'billing_admin'
  | 'manage_integrations'
  | 'invite_members';

export const TENANT_ROLES: readonly TenantRole[] = [
  'owner',
  'ciso',
  'analyst',
  'engineer',
  'integration_admin',
  'auditor',
  'observer',
];

/** Every capability a role carries, front to back, in badge order. */
export const ROLE_CAPABILITIES: Record<TenantRole, readonly Capability[]> = {
  owner: [
    'read_graphs',
    'remediate',
    'approve',
    'audit_read',
    'audit_append',
    'billing_admin',
    'manage_integrations',
    'invite_members',
  ],
  ciso: [
    'read_graphs',
    'remediate',
    'approve',
    'audit_read',
    'audit_append',
    'manage_integrations',
    'invite_members',
  ],
  analyst: ['read_graphs', 'remediate', 'audit_read', 'audit_append'],
  engineer: ['read_graphs', 'remediate', 'audit_read', 'audit_append'],
  integration_admin: ['read_graphs', 'audit_read', 'manage_integrations'],
  auditor: ['read_graphs', 'audit_read'],
  observer: ['read_graphs'],
};

/**
 * Platform administration is separate from tenant roles and fails closed: a
 * platform admin only carries the grants below, never tenant-role rows, and an
 * unknown privilege flag grants nothing.
 */
export const PLATFORM_ADMIN_CAPABILITIES: readonly Capability[] = [
  'read_graphs',
  'remediate',
  'approve',
  'audit_read',
  'audit_append',
  'billing_admin',
  'manage_integrations',
  'invite_members',
];

export const CAPABILITY_META: Record<Capability, { label: string; short: string }> = {
  read_graphs: { label: 'Read graphs', short: 'read' },
  remediate: { label: 'Remediate', short: 'remediate' },
  approve: { label: 'Approve', short: 'approve' },
  audit_read: { label: 'Audit read', short: 'audit read' },
  audit_append: { label: 'Audit append', short: 'audit append' },
  billing_admin: { label: 'Billing admin', short: 'billing' },
  manage_integrations: { label: 'Integrations', short: 'integrations' },
  invite_members: { label: 'Invite members', short: 'invite' },
};

export const ROLE_LABEL: Record<TenantRole, string> = {
  owner: 'Workspace Owner',
  ciso: 'CISO',
  analyst: 'Analyst',
  engineer: 'Engineer',
  integration_admin: 'Integration Admin',
  auditor: 'Auditor',
  observer: 'Observer',
};

export function isTenantRole(value: unknown): value is TenantRole {
  return (
    typeof value === 'string' &&
    (TENANT_ROLES as readonly string[]).includes(value)
  );
}

/** Default-deny capability lookup: unknown roles carry no capabilities. */
export function roleCapabilities(role: unknown): readonly Capability[] {
  if (!isTenantRole(role)) return [];
  const caps = ROLE_CAPABILITIES[role];
  return Array.isArray(caps) ? caps : [];
}

export function hasCapability(role: unknown, capability: Capability): boolean {
  const caps = roleCapabilities(role);
  return caps.includes(capability);
}

export function platformAdminHasCapability(
  platformAdmin: unknown,
  capability: Capability,
): boolean {
  if (platformAdmin !== true) return false;
  return PLATFORM_ADMIN_CAPABILITIES.includes(capability);
}

/**
 * Combined tenant decision: platform grant first (separate, fail-closed), then
 * active membership with a known role, then the matrix row. Default deny.
 */
export function effectiveHasCapability(
  role: unknown,
  membershipActive: unknown,
  platformAdmin: unknown,
  capability: Capability,
): boolean {
  if (platformAdmin === true && PLATFORM_ADMIN_CAPABILITIES.includes(capability)) {
    return true;
  }
  if (membershipActive !== true) return false;
  return hasCapability(role, capability);
}

export interface RoleVerdict {
  allowed: boolean;
  status: number;
  code: string;
  error: string;
}

const CAPABILITY_DEFAULT_CODE: Record<Capability, string> = {
  read_graphs: 'tenant_membership_required',
  remediate: 'insufficient_privilege',
  approve: 'insufficient_privilege',
  audit_read: 'insufficient_privilege',
  audit_append: 'audit_append_not_allowed',
  billing_admin: 'billing_admin_required',
  manage_integrations: 'insufficient_privilege',
  invite_members: 'tenant_admin_required',
};

const CAPABILITY_DEFAULT_ERROR: Record<Capability, string> = {
  read_graphs: 'Active tenant membership is required.',
  remediate: 'Your role does not allow remediation work.',
  approve: 'Your role does not allow approval authority.',
  audit_read: 'Your role does not allow audit reads.',
  audit_append: 'Your role is not allowed to append audit or evidence records.',
  billing_admin: 'Workspace owner membership is required to manage billing.',
  manage_integrations: 'Your role does not allow integration management.',
  invite_members: 'Owner or CISO membership is required to invite teammates.',
};

const UNKNOWN_ROLE_CODE = 'unknown_role';
const UNKNOWN_ROLE_ERROR = 'Unknown tenant role.';

export function tenantRoleVerdict(
  role: unknown,
  membershipStatus: unknown,
  platformAdmin: unknown,
  capability: Capability,
  overrides?: { code?: string; error?: string },
): RoleVerdict {
  const code = overrides?.code ?? CAPABILITY_DEFAULT_CODE[capability];
  const error = overrides?.error ?? CAPABILITY_DEFAULT_ERROR[capability];
  const deny = (verdictCode: string, verdictError: string): RoleVerdict => ({
    allowed: false,
    status: 403,
    code: verdictCode,
    error: verdictError,
  });

  if (platformAdmin === true) {
    if (PLATFORM_ADMIN_CAPABILITIES.includes(capability)) {
      return { allowed: true, status: 200, code, error };
    }
    return deny(code, error);
  }
  if (!isTenantRole(role)) {
    return deny(UNKNOWN_ROLE_CODE, UNKNOWN_ROLE_ERROR);
  }
  if (membershipStatus !== 'active') {
    return deny('tenant_membership_required', 'Active tenant membership is required.');
  }
  if (!hasCapability(role, capability)) {
    return deny(code, error);
  }
  return { allowed: true, status: 200, code, error };
}
