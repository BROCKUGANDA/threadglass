import { TenantRole } from './types';

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /system\s*:\s*/gi,
  /assistant\s*:\s*/gi,
  /<\|im_start\|>|<\|im_end\|>|<\|system\|>/gi,
  /\bexecute\s+shell\b|\brun\s+command\b|\bgrant\s+admin\b/gi,
];

const SECRET_PATTERNS = [
  /(AIza[0-9A-Za-z\-_]{20,})/g,
  /(sk-[0-9A-Za-z]{16,})/g,
  /(ghp_[0-9A-Za-z]{20,})/g,
  /(AKIA[0-9A-Z]{16})/g,
  /(Bearer\s+[A-Za-z0-9\-._~+/]+=*)/gi,
];

export function sanitizeUntrustedMetadata(input: string, maxLength = 320): string {
  if (!input) return '';
  let clean = input.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').trim();
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, '[FILTERED_DIRECTIVE]');
  }
  const capRaw = typeof maxLength === 'number' ? Math.floor(maxLength) : 320;
  const cap = Math.max(0, capRaw);
  if (clean.length > cap) {
    // Truncate on code-point boundaries so surrogate pairs are never split.
    let cut = cap;
    while (cut > 0 && (clean.charCodeAt(cut - 1) & 0xfc00) === 0xd800) cut -= 1;
    clean = `${clean.slice(0, cut)}…`;
  }
  return clean;
}

export function redactSensitiveTokens(text: string): {
  redactedText: string;
  wasRedacted: boolean;
} {
  let result = text ?? '';
  let wasRedacted = false;
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(result)) {
      wasRedacted = true;
      result = result.replace(pattern, '[REDACTED_CREDENTIAL]');
    }
  }
  return { redactedText: result, wasRedacted };
}

export function computeTamperEvidentHash(payload: string, prevHash = 'GENESIS'): string {
  // Deterministic 64-bit FNV-1a double-pass hex digest suitable for local chain verification
  // (Explicitly documented as local tamper-evidence, not an independently certified ledger).
  const combined = `${prevHash ?? 'GENESIS'}::${payload ?? ''}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < combined.length; i++) {
    const c = combined.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `tg-${part1}${part2}`;
}

export type WorkspacePermission =
  | 'view_workspace'
  | 'run_simulation'
  | 'author_pathspec'
  | 'propose_remediation'
  | 'approve_remediation'
  | 'manage_integrations'
  | 'manage_members'
  | 'export_reports';

const ROLE_PERMISSIONS: Record<TenantRole, WorkspacePermission[]> = {
  owner: [
    'view_workspace',
    'run_simulation',
    'author_pathspec',
    'propose_remediation',
    'approve_remediation',
    'manage_integrations',
    'manage_members',
    'export_reports',
  ],
  ciso: [
    'view_workspace',
    'run_simulation',
    'author_pathspec',
    'propose_remediation',
    'approve_remediation',
    'manage_integrations',
    'manage_members',
    'export_reports',
  ],
  analyst: [
    'view_workspace',
    'run_simulation',
    'author_pathspec',
    'propose_remediation',
    'export_reports',
  ],
  engineer: [
    'view_workspace',
    'run_simulation',
    'author_pathspec',
    'propose_remediation',
    'export_reports',
  ],
  integration_admin: [
    'view_workspace',
    'manage_integrations',
    'export_reports',
  ],
  auditor: ['view_workspace', 'export_reports'],
  observer: ['view_workspace'],
};

export function canPerformAction(
  role: TenantRole,
  permission: WorkspacePermission,
): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function canApproveRemediation(
  approverUid: string,
  approverRole: TenantRole,
  proposedByUid: string,
): { allowed: boolean; reason?: string } {
  if (!canPerformAction(approverRole, 'approve_remediation')) {
    return {
      allowed: false,
      reason: `Role "${approverRole}" lacks approval authority. Requires CISO or Organization Owner.`,
    };
  }
  if (approverUid === proposedByUid) {
    return {
      allowed: false,
      reason: 'Separation of duties violation: proposer cannot self-approve their own remediation.',
    };
  }
  return { allowed: true };
}
