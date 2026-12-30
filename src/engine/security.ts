import { TenantRole } from './types';
import { sha256Hex } from './crypto';

const INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules?|directives?)\b/gi,
  /\b(?:new|updated)\s+(?:system\s+)?instructions?\s*:/gi,
  /\b(?:system|assistant|developer)\s*:/gi,
  /\bact\s+as\s+(?:a\s+)?(?:system|admin|administrator|root|developer\s+mode)\b/gi,
  /\b(?:jailbreak|developer\s+mode|do\s+anything\s+now)\b/gi,
  /<\|im_start\|>|<\|im_end\|>|<\|system\|>|<\|assistant\|>/gi,
  /\bexecute\s+shell\b|\brun\s+command\b|\bgrant\s+admin\b/gi,
];

// Secret patterns are created per call so global regex `lastIndex` state can
// never leak between invocations.
const SECRET_PATTERN_SOURCES: Array<{ source: string; flags: string }> = [
  { source: String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----`, flags: 'g' },
  { source: String.raw`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b`, flags: 'g' },
  { source: String.raw`(AIza[0-9A-Za-z\-_]{20,})`, flags: 'g' },
  { source: String.raw`\b(?:sk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{16,})`, flags: 'g' },
  { source: String.raw`\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b`, flags: 'g' },
  { source: String.raw`\bgithub_pat_[0-9A-Za-z_]{20,}\b`, flags: 'g' },
  { source: String.raw`\bxox[abprs]-[0-9A-Za-z-]{10,}\b`, flags: 'g' },
  { source: String.raw`(AKIA[0-9A-Z]{16})`, flags: 'g' },
  { source: String.raw`(Bearer\s+[A-Za-z0-9\-._~+/]+=*)`, flags: 'gi' },
  { source: String.raw`\bBasic\s+[A-Za-z0-9+/=]{12,}`, flags: 'gi' },
  {
    source: String.raw`\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*["']?[^\s"']{4,}["']?`,
    flags: 'gi',
  },
];

const ZERO_WIDTH_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;

const HOMOGLYPH_FOLD: Readonly<Record<string, string>> = {
  '\u0131': 'i',
  '\u0261': 'g',
  '\u0391': 'a',
  '\u0399': 'i',
  '\u039a': 'k',
  '\u039c': 'm',
  '\u039d': 'n',
  '\u039f': 'o',
  '\u03a1': 'p',
  '\u03a4': 't',
  '\u03a7': 'x',
  '\u03b1': 'a',
  '\u03b2': 'b',
  '\u03b5': 'e',
  '\u03b7': 'n',
  '\u03b9': 'i',
  '\u03ba': 'k',
  '\u03bc': 'u',
  '\u03bd': 'v',
  '\u03bf': 'o',
  '\u03c1': 'p',
  '\u03c2': 's',
  '\u03c4': 't',
  '\u03c5': 'u',
  '\u03c7': 'x',
  '\u03c9': 'w',
  '\u0404': 'e',
  '\u0405': 's',
  '\u0406': 'i',
  '\u0407': 'i',
  '\u0408': 'j',
  '\u0410': 'a',
  '\u0412': 'b',
  '\u0415': 'e',
  '\u041a': 'k',
  '\u041c': 'm',
  '\u041d': 'n',
  '\u041e': 'o',
  '\u0420': 'p',
  '\u0421': 'c',
  '\u0422': 't',
  '\u0423': 'y',
  '\u0425': 'x',
  '\u0430': 'a',
  '\u0432': 'b',
  '\u0435': 'e',
  '\u043a': 'k',
  '\u043c': 'm',
  '\u043d': 'n',
  '\u043e': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0442': 't',
  '\u0443': 'y',
  '\u0445': 'x',
  '\u0454': 'e',
  '\u0455': 's',
  '\u0456': 'i',
  '\u0457': 'i',
  '\u0458': 'j',
  '\u04cf': 'i',
};

/** Fold script homoglyphs (Cyrillic/Greek lookalikes) to ASCII so directive
 * patterns match directive-like text regardless of script. NFKC cannot fold
 * non-compatibility homoglyphs such as Cyrillic і, so matching runs on the
 * folded copy while edits land on the original text at identical offsets.
 */
function foldHomoglyphs(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    out += HOMOGLYPH_FOLD[ch] ?? ch;
  }
  return out;
}

export function sanitizeUntrustedMetadata(input: string, maxLength = 320): string {
  if (!input) return '';
  // NFKC folds full-width / compatibility homoglyphs (e.g. ｉｇｎｏｒｅ) back
  // to ASCII before directive matching so they cannot slip past the filters.
  let clean = String(input)
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(ZERO_WIDTH_CHARS, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  for (const pattern of INJECTION_PATTERNS) {
    // Match on the homoglyph-folded copy so Cyrillic/Greek lookalikes cannot
    // smuggle directive words past ASCII-only patterns; offsets are identical
    // because folding is one code unit in, one code unit out.
    const folded = foldHomoglyphs(clean);
    const reFlags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    const re = new RegExp(pattern.source, reFlags);
    const spans: Array<[number, number]> = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(folded)) !== null) {
      spans.push([match.index, match.index + match[0].length]);
      if (match[0].length === 0) re.lastIndex += 1;
    }
    for (let i = spans.length - 1; i >= 0; i -= 1) {
      const [start, end] = spans[i];
      clean = `${clean.slice(0, start)}[FILTERED_DIRECTIVE]${clean.slice(end)}`;
    }
  }
  const capRaw = typeof maxLength === 'number' && Number.isFinite(maxLength) ? Math.floor(maxLength) : 320;
  const cap = Math.max(0, capRaw);
  if (clean.length > cap) {
    // Truncate on code-point boundaries so surrogate pairs are never split and
    // the returned string never exceeds the requested cap.
    let cut = Math.max(0, cap - 1);
    while (cut > 0 && (clean.charCodeAt(cut - 1) & 0xfc00) === 0xd800) cut -= 1;
    clean = cut <= 0 ? '…' : `${clean.slice(0, cut)}…`;
  }
  return clean;
}

export function redactSensitiveTokens(text: string): {
  redactedText: string;
  wasRedacted: boolean;
} {
  let result = text == null ? '' : String(text);
  let wasRedacted = false;
  for (const { source, flags } of SECRET_PATTERN_SOURCES) {
    const pattern = new RegExp(source, flags);
    const next = result.replace(pattern, '[REDACTED_CREDENTIAL]');
    if (next !== result) {
      wasRedacted = true;
      result = next;
    }
  }
  return { redactedText: result, wasRedacted };
}

/** Recursively redact credential-like strings in parsed JSON output. */
export function redactDeepStrings<T>(value: T): T {
  if (typeof value === 'string') {
    return redactSensitiveTokens(value).redactedText as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactDeepStrings(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactDeepStrings(entry);
    }
    return out as T;
  }
  return value;
}

export function computeTamperEvidentHash(payload: string, prevHash = 'GENESIS'): string {
  // SHA-256 over prevHash::payload. Deterministic, collision-resistant local
  // tamper-evidence suitable for evidence and audit chains. (Not an
  // independently certified ledger and not keyed — local integrity only.)
  const combined = `${prevHash ?? 'GENESIS'}::${payload ?? ''}`;
  return `tg-${sha256Hex(combined)}`;
}

export type WorkspacePermission =
  | 'view_workspace'
  | 'run_simulation'
  | 'author_pathspec'
  | 'propose_remediation'
  | 'approve_remediation'
  | 'manage_integrations'
  | 'manage_members'
  | 'manage_billing'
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
    'manage_billing',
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
  if (typeof role !== 'string') return false;
  // Own-property lookup prevents prototype keys such as "constructor" or
  // "__proto__" from being treated as valid roles at runtime.
  if (!Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, role)) return false;
  const allowed = ROLE_PERMISSIONS[role];
  return Array.isArray(allowed) && allowed.includes(permission);
}

export function canApproveRemediation(
  approverUid: string,
  approverRole: TenantRole,
  proposedByUid: string,
): { allowed: boolean; reason?: string } {
  const approver = typeof approverUid === 'string' ? approverUid.trim() : '';
  const proposer = typeof proposedByUid === 'string' ? proposedByUid.trim() : '';
  if (!canPerformAction(approverRole, 'approve_remediation')) {
    return {
      allowed: false,
      reason: `Role "${String(approverRole)}" lacks approval authority. Requires CISO or Organization Owner.`,
    };
  }
  if (!approver || !proposer) {
    return {
      allowed: false,
      reason: 'Approval blocked: both approver and proposer identities must be known.',
    };
  }
  if (approver === proposer) {
    return {
      allowed: false,
      reason: 'Separation of duties violation: proposer cannot self-approve their own remediation.',
    };
  }
  return { allowed: true };
}
