import { computeTamperEvidentHash } from './security';

export interface ChainRecordLike {
  id: string;
  hash: string;
  prevHash: string;
  chainPayload?: string;
}

export interface ChainVerificationIssue {
  recordId: string;
  index: number;
  code:
    | 'missing_hash'
    | 'missing_prev_hash'
    | 'broken_link'
    | 'payload_mismatch'
    | 'duplicate_hash';
  message: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  recordsChecked: number;
  verifiedPayloads: number;
  linkageOnly: number;
  headHash: string | null;
  genesisHash: string | null;
  truncatedHead: boolean;
  issues: ChainVerificationIssue[];
}

export interface VerifyChainOptions {
  /**
   * Storage order of the provided array. THREADGLASS stores chains newest-first
   * (index 0 is the tip / head), so the walk starts from the oldest record at
   * the end of the array.
   */
  direction?: 'newest-first' | 'oldest-first';
  /**
   * Optional canonical payload builder derived from record content. When
   * supplied, the payload and digest are recomputed from the visible record
   * fields, so editing any covered field is detected. Without it, the stored
   * `chainPayload` (if present) is used.
   */
  payloadOf?: (record: ChainRecordLike) => string;
  /**
   * When history was trimmed by a retention cap, the oldest retained record's
   * prevHash references a dropped record. Accept that segment head and report
   * it separately instead of flagging the whole retained chain as broken.
   */
  allowTruncatedHead?: boolean;
}

/** Canonical payload for EvidenceRecord content (field order is stable). */
export function evidenceChainPayload(record: Record<string, unknown>): string {
  return JSON.stringify([
    record.id,
    record.category,
    record.sourceSystem,
    record.sourceObjectId,
    record.snapshotId,
    record.collectedAt,
    record.observedAt,
    record.normalizationVersion,
    record.redactionStatus,
    record.confidence,
    record.summary,
    record.relatedEntityId,
    record.associatedFindingId ?? '',
    record.associatedExecutionId ?? '',
  ]);
}

/** Canonical payload for AuditEvent content (field order is stable). */
export function auditChainPayload(record: Record<string, unknown>): string {
  return JSON.stringify([
    record.id,
    record.actor,
    record.role,
    record.action,
    record.targetType,
    record.targetId,
    record.timestamp,
    record.details,
  ]);
}

/**
 * Verifies a local tamper-evident hash chain.
 *
 * - Linkage check: every record's `prevHash` must equal the older neighbor's
 *   `hash` (or GENESIS for the oldest record).
 * - Payload check: when a record carries `chainPayload`, the digest is
 *   recomputed with `computeTamperEvidentHash(chainPayload, prevHash)` and must
 *   match the stored `hash`.
 *
 * Legacy records without `chainPayload` are still linkage-verified and counted
 * separately. This is deterministic local tamper-evidence, not third-party
 * ledger attestation.
 */
export function verifyTamperEvidentChain(
  records: ReadonlyArray<ChainRecordLike>,
  options: VerifyChainOptions = {},
): ChainVerificationResult {
  const list = Array.isArray(records) ? records.filter(Boolean) : [];
  const direction = options.direction ?? 'newest-first';
  const ordered = direction === 'newest-first' ? [...list].reverse() : [...list];
  const issues: ChainVerificationIssue[] = [];
  const seenHashes = new Set<string>();
  let expectedPrev = 'GENESIS';
  let truncatedHead = false;
  const oldest = ordered[0];
  if (
    options.allowTruncatedHead &&
    oldest &&
    typeof oldest.prevHash === 'string' &&
    oldest.prevHash.trim() &&
    oldest.prevHash !== 'GENESIS'
  ) {
    expectedPrev = oldest.prevHash;
    truncatedHead = true;
  }
  let verifiedPayloads = 0;
  let linkageOnly = 0;

  for (let i = 0; i < ordered.length; i++) {
    const record = ordered[i];
    const index = direction === 'newest-first' ? list.length - 1 - i : i;
    const id = typeof record.id === 'string' && record.id ? record.id : `record-${i}`;

    if (typeof record.hash !== 'string' || !record.hash.trim()) {
      issues.push({
        recordId: id,
        index,
        code: 'missing_hash',
        message: `Record "${id}" is missing its digest hash.`,
      });
    } else if (seenHashes.has(record.hash)) {
      issues.push({
        recordId: id,
        index,
        code: 'duplicate_hash',
        message: `Record "${id}" reuses a digest hash already present in the chain.`,
      });
    } else {
      seenHashes.add(record.hash);
    }

    if (typeof record.prevHash !== 'string' || !record.prevHash.trim()) {
      issues.push({
        recordId: id,
        index,
        code: 'missing_prev_hash',
        message: `Record "${id}" is missing its previous-hash link.`,
      });
    } else if (record.prevHash !== expectedPrev) {
      issues.push({
        recordId: id,
        index,
        code: 'broken_link',
        message: `Chain link broken at "${id}": expected prevHash ${expectedPrev}, found ${record.prevHash}.`,
      });
    }

    const payloadOf = options.payloadOf;
    const payloadFn = typeof payloadOf === 'function';
    const envelope = typeof record.chainPayload === 'string' ? record.chainPayload : null;
    if (payloadFn && envelope !== null) {
      const computedPayload = payloadOf(record);
      if (record.chainPayload !== computedPayload) {
        issues.push({
          recordId: id,
          index,
          code: 'payload_mismatch',
          message: `Tamper detected at "${id}": stored chain payload does not match record content.`,
        });
      }
      const recomputed = computeTamperEvidentHash(computedPayload, record.prevHash ?? 'GENESIS');
      if (recomputed !== record.hash) {
        issues.push({
          recordId: id,
          index,
          code: 'payload_mismatch',
          message: `Tamper detected at "${id}": record content digest does not match stored hash.`,
        });
      }
      verifiedPayloads += 1;
    } else if (payloadFn) {
      // The stored payload envelope was stripped (or legacy): still content-check
      // the record by recomputing its digest so deletion cannot bypass tamper checks.
      const computedPayload = payloadOf(record);
      const recomputed = computeTamperEvidentHash(computedPayload, record.prevHash ?? 'GENESIS');
      if (recomputed !== record.hash) {
        issues.push({
          recordId: id,
          index,
          code: 'payload_mismatch',
          message: `Tamper detected at "${id}": record content digest does not match stored hash (chain payload envelope missing).`,
        });
      }
      verifiedPayloads += 1;
    } else if (envelope !== null) {
      const recomputed = computeTamperEvidentHash(envelope, record.prevHash);
      if (recomputed !== record.hash) {
        issues.push({
          recordId: id,
          index,
          code: 'payload_mismatch',
          message: `Tamper detected at "${id}": payload digest does not match stored hash.`,
        });
      }
      verifiedPayloads += 1;
    } else {
      linkageOnly += 1;
    }

    // Advance the expected link from the observed hash so one broken record
    // does not cascade into false positives for every subsequent record.
    expectedPrev = typeof record.hash === 'string' && record.hash ? record.hash : expectedPrev;
  }

  const headHash = list.length > 0 && typeof list[0]?.hash === 'string' ? list[0].hash : null;
  const genesisHash =
    ordered.length > 0 && typeof ordered[0]?.hash === 'string' ? ordered[0].hash : null;

  return {
    valid: issues.length === 0,
    recordsChecked: list.length,
    verifiedPayloads,
    linkageOnly,
    headHash,
    genesisHash,
    truncatedHead,
    issues,
  };
}

export function verifyEvidenceChain(
  records: ReadonlyArray<ChainRecordLike>,
  options: Omit<VerifyChainOptions, 'payloadOf'> = {},
): ChainVerificationResult {
  return verifyTamperEvidentChain(records, {
    ...options,
    payloadOf: (record) => evidenceChainPayload(record as unknown as Record<string, unknown>),
  });
}

export function verifyAuditChain(
  records: ReadonlyArray<ChainRecordLike>,
  options: Omit<VerifyChainOptions, 'payloadOf'> = {},
): ChainVerificationResult {
  return verifyTamperEvidentChain(records, {
    ...options,
    payloadOf: (record) => auditChainPayload(record as unknown as Record<string, unknown>),
  });
}

export function summarizeChainVerification(result: ChainVerificationResult): string {
  if (result.recordsChecked === 0) {
    return 'Chain is empty; nothing to verify.';
  }
  if (result.valid) {
    const payloadNote =
      result.linkageOnly > 0
        ? ` (${result.verifiedPayloads} payload digest(s) recomputed, ${result.linkageOnly} legacy link(s) checked)`
        : ' (all payload digests recomputed)';
    const truncatedNote = result.truncatedHead
      ? ' Retained segment verified; older records were trimmed by the retention cap.'
      : '';
    return `Chain intact across ${result.recordsChecked} record(s)${payloadNote}.${truncatedNote}`.replace('..', '.');
  }
  const first = result.issues[0];
  return `Chain integrity failure: ${result.issues.length} issue(s) found. First: ${first?.message ?? 'unknown'}`;
}
