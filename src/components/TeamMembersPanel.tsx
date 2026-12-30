import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldCheck, Trash2, Users } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { NORTHSTAR_WORKSPACE } from '../engine/seed';
import type { TenantRole } from '../engine/types';
import { friendlyErrorMessage } from './ui';
import {
  listTenantMembers,
  removeTenantMember,
  updateTenantMemberRole,
  type TenantMemberRecord,
} from '../lib/workspaceApi';

const ROLE_OPTIONS: TenantRole[] = [
  'owner',
  'ciso',
  'analyst',
  'engineer',
  'integration_admin',
  'auditor',
  'observer',
];

const isLocalTenantId = (id: string): boolean =>
  id === NORTHSTAR_WORKSPACE.id || id.startsWith('local-') || id.startsWith('wiz-');

export const TeamMembersPanel: React.FC = () => {
  const { activeTenant, user, showToast, hasPermission } = useWorkspace();
  const [members, setMembers] = useState<TenantMemberRecord[]>([]);
  const [callerRole, setCallerRole] = useState<string>('observer');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const canManage = hasPermission('manage_members');
  const isLocal = isLocalTenantId(activeTenant.id);

  const load = useCallback(
    async (silent = false) => {
      if (!user || isLocal) {
        setMembers([]);
        setError(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const data = await listTenantMembers(activeTenant.id);
        // Ignore stale responses after a tenant switch.
        if (data && Array.isArray(data.members)) {
          setMembers(data.members);
          setCallerRole(data.callerRole ?? 'observer');
        }
        setError(null);
      } catch (err) {
        if (!silent) setError(friendlyErrorMessage(err, 'Could not load workspace members.'));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeTenant.id, isLocal, user],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const handleRoleChange = async (member: TenantMemberRecord, role: TenantRole) => {
    if (busyUid) return;
    setBusyUid(member.uid);
    try {
      await updateTenantMemberRole(activeTenant.id, member.uid, role);
      setMembers((prev) =>
        prev.map((m) => (m.uid === member.uid ? { ...m, role } : m)),
      );
      showToast('success', `${member.displayName || member.email || 'Member'} is now ${role}.`);
    } catch (err) {
      showToast('error', friendlyErrorMessage(err, 'Could not change member role.'));
    } finally {
      setBusyUid(null);
    }
  };

  const handleRemove = async (member: TenantMemberRecord) => {
    if (busyUid) return;
    const label = member.displayName || member.email || member.uid;
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Remove ${label} from ${activeTenant.name}? They will lose access to this workspace immediately.`);
    if (!confirmed) return;
    setBusyUid(member.uid);
    try {
      await removeTenantMember(activeTenant.id, member.uid);
      setMembers((prev) => prev.filter((m) => m.uid !== member.uid));
      showToast('success', `${label} was removed from the workspace.`);
    } catch (err) {
      showToast('error', friendlyErrorMessage(err, 'Could not remove member.'));
    } finally {
      setBusyUid(null);
    }
  };

  if (isLocal) return null;

  return (
    <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
          <Users className="w-4 h-4 text-[#86C7CF]" />
          Workspace Members
        </div>
        <button
          type="button"
          onClick={() => void load(false)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#293638] px-2.5 py-1.5 text-[11px] text-[#A3B1AC] hover:text-[#E9E7DF] disabled:opacity-40"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {!canManage && (
        <p className="text-[11px] text-[#A3B1AC]">
          Only workspace owners and CISOs can change roles or remove members.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-[#F07167]/40 bg-[#F07167]/10 px-3 py-2 text-xs text-[#F07167]"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading && members.length === 0 ? (
        <div className="space-y-2" aria-hidden="true">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="tg-skeleton h-10 rounded-md" />
          ))}
        </div>
      ) : members.length === 0 ? (
        <p className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 text-xs text-[#A3B1AC]">
          {user
            ? 'No active members found for this workspace yet.'
            : 'Sign in to view and manage workspace members.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {members.map((member) => {
            const isSelf = user?.uid === member.uid;
            const isOwnerMember = member.role === 'owner';
            const canEditOwner = callerRole === 'owner';
            const roleOptions = ROLE_OPTIONS.filter(
              (role) => role !== 'owner' || canEditOwner || isOwnerMember,
            );
            const busy = busyUid === member.uid;
            return (
              <li
                key={member.uid}
                className="rounded-lg border border-[#293638] bg-[#0B1012] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#E9E7DF] truncate">
                    {member.displayName || member.email || member.uid}
                    {isSelf && (
                      <span className="rounded-full border border-[#86C7CF]/40 px-1.5 py-0.5 text-[9px] font-mono uppercase text-[#86C7CF]">
                        you
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[#A3B1AC] truncate">
                    {member.email ?? member.uid}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {canManage ? (
                    <>
                      <select
                        aria-label={`Role for ${member.displayName || member.uid}`}
                        value={member.role}
                        disabled={busy || (isOwnerMember && !canEditOwner)}
                        onChange={(event) =>
                          void handleRoleChange(member, event.target.value as TenantRole)
                        }
                        className="rounded-md border border-[#293638] bg-[#11191B] px-2 py-1.5 text-[11px] text-[#E9E7DF] disabled:opacity-40"
                      >
                        {roleOptions.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleRemove(member)}
                        disabled={busy || isSelf || (isOwnerMember && !canEditOwner)}
                        aria-label={`Remove ${member.displayName || member.uid}`}
                        title={isSelf ? 'You cannot remove yourself' : 'Remove member'}
                        className="inline-flex items-center gap-1 rounded-md border border-[#293638] px-2 py-1.5 text-[11px] text-[#A3B1AC] hover:text-[#F07167] hover:border-[#F07167]/50 disabled:opacity-30"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase text-[#A3B1AC]">
                      <ShieldCheck className="w-3 h-3" />
                      {member.role}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
