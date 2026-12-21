# THREADGLASS Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Multi-Tenant Isolation**: Every workspace collection (`pathspecRules`, `simulations`, `remediations`, `evidence`, `auditLogs`, `members`) lives inside `/tenants/{tenantId}/...` and requires verified membership in `/tenants/{tenantId}/members/{request.auth.uid}` with `status == 'active'`.
2. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}/private/{docId}`, readable and writable only by the owner (`request.auth.uid == userId`).
3. **Zero Self-Escalation**: Users cannot write arbitrary `role` values on existing memberships without being the tenant `owner` or `ciso` (or platform admin). On tenant creation, the creator is bound as `ownerId == request.auth.uid` and can bootstrap their own `owner` member record atomically.
4. **Separation of Duties on Remediation Approval**: The approver (`approvedBy`) of a `RemediationPlanRecord` cannot be the original proposer (`proposedBy`) unless the user is a verified platform admin.
5. **Append-Only Evidence & Audit Logs**: Documents in `/tenants/{tenantId}/evidence` and `/tenants/{tenantId}/auditLogs` cannot be updated or deleted after creation.
6. **Temporal & Structural Integrity**: All `createdAt` and `updatedAt` fields must match `request.time` on creation/update, all IDs must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all strings/arrays have explicit `.size()` caps.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated read/write**: Unauthenticated client attempts `get(/tenants/northstar/pathspecRules/r1)` -> `PERMISSION_DENIED`.
2. **Cross-tenant read**: Authenticated member of Tenant A attempts `list(/tenants/tenantB/pathspecRules)` -> `PERMISSION_DENIED`.
3. **PII blanket scrape**: Authenticated User A attempts `get(/users/userB/private/profile)` -> `PERMISSION_DENIED`.
4. **Shadow field injection on create**: Creating a tenant with extra field `isEnterpriseOverride: true` -> `PERMISSION_DENIED`.
5. **Identity spoofing**: Creating a PathSpec rule with `createdBy: "victim-uid"` -> `PERMISSION_DENIED`.
6. **ID poisoning (Denial of Wallet)**: Creating a rule at `/tenants/t1/pathspecRules/<1500-char-junk>` -> `PERMISSION_DENIED`.
7. **Timestamp forgery**: Creating an evidence record with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
8. **Self-approval conflict of interest**: Proposer of remediation attempts to update `status: "approved"` with `approvedBy: request.auth.uid` -> `PERMISSION_DENIED`.
9. **Audit log tampering**: Tenant owner attempts `update` or `delete` on `/tenants/t1/auditLogs/log1` -> `PERMISSION_DENIED`.
10. **Evidence record deletion**: Security analyst attempts `delete` on `/tenants/t1/evidence/ev1` -> `PERMISSION_DENIED`.
11. **Unverified email write**: User with `email_verified: false` attempts to create a tenant -> `PERMISSION_DENIED`.
12. **Role escalation on membership update**: An `observer` attempts to update their own `/tenants/t1/members/{uid}` role to `owner` -> `PERMISSION_DENIED`.
