import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Loader2,
  Palette,
  Plus,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  OPERATOR_PERSONAS,
  WorkspaceDensity,
  WorkspaceThemeAccent,
  useWorkspace,
} from '../context/WorkspaceContext';
import { browserStorage, resetPersistedWorkspace } from '../engine/persistence';
import { getPlanEntitlements } from '../engine/plans';
import { TenantWorkspace } from '../engine/types';
import { useFocusTrap } from '../components/FocusTrap';
import { TeamMembersPanel } from '../components/TeamMembersPanel';
import { isTypingTarget } from '../lib/dom';

export const AdministrationView: React.FC = () => {
  const {
    user,
    apiReachable,
    handleSignIn,
    handleSignOut,
    tenants,
    activeTenant,
    switchTenant,
    createOrganization,
    updateTenantSettings,
    activeOperator,
    setActiveOperatorById,
    auditLogs,
    workspaceThemeAccent,
    setWorkspaceThemeAccent,
    workspaceDensity,
    setWorkspaceDensity,
    showToast,
    hasPermission,
  } = useWorkspace();
  const canManageSettings = hasPermission('manage_members');
  const planEntitlements = getPlanEntitlements((activeTenant as any).effectivePlan ?? activeTenant.plan);
  const aiAnalystOn = planEntitlements.aiAnalyst && activeTenant.aiEnabled;

  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetConfirmWord, setResetConfirmWord] = useState('');
  const RESET_CONFIRM_WORD = 'RESET-LOCAL';

  const executeResetLocalState = () => {
    if (!canManageSettings) return;
    resetPersistedWorkspace(browserStorage());
    showToast('info', 'Local workspace state cleared. Reloading...');
    window.location.reload();
  };

  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgPlan, setNewOrgPlan] =
    useState<TenantWorkspace['plan']>('foundation');
  const [creating, setCreating] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [signingBusy, setSigningBusy] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const runSignAction = async (action: () => Promise<void>): Promise<void> => {
    if (signingBusy) return;
    setSigningBusy(true);
    try {
      await action();
    } finally {
      if (mountedRef.current) setSigningBusy(false);
    }
  };

  const handleToggleSetting = async (
    updates: Partial<Pick<TenantWorkspace, 'name' | 'plan' | 'retentionDays' | 'aiEnabled'>>,
  ): Promise<void> => {
    if (settingsBusy) return;
    setSettingsBusy(true);
    try {
      await updateTenantSettings(updates);
    } finally {
      if (mountedRef.current) setSettingsBusy(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const res = await createOrganization(newOrgName, newOrgPlan);
      if (!res.ok) {
        showToast('error', res.message || 'Organization workspace could not be created.');
      } else {
        setNewOrgName('');
      }
    } catch {
      // Cloud failures are reported by the workspace toast; keep the form usable.
    } finally {
      if (mountedRef.current) setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Workspace & Tenant Switcher */}
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
              <Building2 className="w-4 h-4 text-[#E99A65]" />
              Organization Workspaces
            </div>
            <span className="text-[11px] font-mono text-[#BCE4D3]">
              {apiReachable ? 'API Connected' : 'Offline Mode'}
            </span>
          </div>

          <div className="space-y-2">
            {tenants.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTenant(t.id)}
                className={`w-full text-left rounded-lg border p-3 flex items-center justify-between ${
                  t.id === activeTenant.id
                    ? 'border-[#E99A65] bg-[#182326]'
                    : 'border-[#293638] bg-[#0B1012]'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold text-[#E9E7DF]">
                    {t.name}
                  </div>
                  <div className="text-[11px] font-mono text-[#A3B1AC]">
                    {t.id} · {t.plan.toUpperCase()}
                  </div>
                </div>
                {t.id === activeTenant.id && (
                  <CheckCircle2 className="w-4 h-4 text-[#E99A65]" />
                )}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleCreateOrg}
            className="pt-3 border-t border-[#293638] space-y-2.5 text-xs"
          >
            <div className="font-medium text-[#E9E7DF]">
              Create Organization Workspace
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="Organization name..."
                className="flex-1 min-w-[160px] px-3 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
              />
              <select
                value={user ? 'foundation' : newOrgPlan}
                disabled={Boolean(user)}
                title={user ? 'Cloud workspaces start on Foundation; upgrade from Billing & Plan.' : undefined}
                onChange={(e) =>
                  setNewOrgPlan(e.target.value as TenantWorkspace['plan'])
                }
                aria-label="New organization plan"
                className="px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF] disabled:opacity-60"
              >
                <option value="foundation">Foundation</option>
                <option value="professional">Professional</option>
                <option value="enterprise">Enterprise</option>
              </select>
              <button
                type="submit"
                disabled={creating || newOrgName.trim().length < 2}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded bg-[#E99A65] text-[#0B1012] font-semibold disabled:opacity-40"
              >
                {creating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Creating…
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    Create
                  </>
                )}
              </button>
            </div>
            {user && (
              <div className="text-[11px] text-[#A3B1AC]">
                Cloud workspaces start on the Foundation plan. Professional and Enterprise upgrades are handled in
                Billing &amp; Plan with Paystack.
              </div>
            )}
          </form>
        </div>

        <TeamMembersPanel />

        {/* Auth & RBAC Operator Control */}
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
            <Users className="w-4 h-4 text-[#86C7CF]" />
            Operator Session & RBAC Role
          </div>

          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 flex items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-medium text-[#E9E7DF]">
                {user ? user.displayName || user.email : 'Synthetic Demo Session'}
              </div>
              <div className="text-[11px] font-mono text-[#A3B1AC]">
                {user
                  ? `UID: ${user.uid.slice(0, 12)}… · Cloud Persistence Active`
                  : 'Sign in to save workspaces & PathSpec rules to the cloud'}
              </div>
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => runSignAction(handleSignOut)}
                disabled={signingBusy}
                className="px-3 py-1.5 rounded border border-[#293638] text-[#A3B1AC] hover:text-[#E9E7DF] disabled:opacity-40"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => runSignAction(handleSignIn)}
                disabled={signingBusy}
                className="px-3 py-1.5 rounded bg-[#E99A65] text-[#0B1012] font-semibold shrink-0 whitespace-nowrap disabled:opacity-40"
              >
                Sign in
              </button>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-medium text-[#E9E7DF]">
              Active RBAC Persona (Tests Separation of Duties)
            </div>
            <div className="space-y-1.5">
              {OPERATOR_PERSONAS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveOperatorById(p.id)}
                  className={`w-full text-left rounded border p-2.5 flex items-center justify-between ${
                    activeOperator.id === p.id
                      ? 'border-[#86C7CF] bg-[#182326]'
                      : 'border-[#293638] bg-[#0B1012]'
                  }`}
                >
                  <div>
                    <div className="font-medium text-[#E9E7DF]">{p.name}</div>
                    <div className="text-[11px] text-[#A3B1AC]">{p.title}</div>
                  </div>
                  <span className="font-mono text-[11px] text-[#E99A65] uppercase">
                    {p.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* AI Governance & Retention Controls */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
        <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
          <Shield className="w-4 h-4 text-[#BCE4D3]" />
          Governance, AI Analyst & Retention Controls
        </div>
        {!canManageSettings && (
          <div className="rounded-lg border border-[#E8BF73]/50 bg-[#0B1012] px-3 py-2 text-[11px] text-[#E8BF73]">
            Active role "{activeOperator.role}" is read-only for workspace settings. Switch to an
            Owner or CISO persona to change governance controls.
          </div>
        )}

        <div className="grid md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-[#E9E7DF] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#E99A65]" />
                AI Security Analyst
              </div>
              <div className="text-[11px] text-[#A3B1AC] mt-0.5">
                Server-side Gemini reasoning with read-only graph tools
              </div>
            </div>
            <button
              type="button"
              disabled={settingsBusy || !canManageSettings || !planEntitlements.aiAnalyst}
              title={
                !planEntitlements.aiAnalyst
                  ? 'Available on Professional and Enterprise plans'
                  : !canManageSettings
                    ? 'Requires Owner or CISO role'
                    : undefined
              }
              onClick={() =>
                handleToggleSetting({ aiEnabled: planEntitlements.aiAnalyst && !activeTenant.aiEnabled })
              }
              className={`px-3 py-1.5 rounded font-mono text-[11px] font-semibold ${
                aiAnalystOn
                  ? 'bg-[#BCE4D3] text-[#0B1012]'
                  : 'border border-[#293638] text-[#A3B1AC]'
              } disabled:opacity-40`}
            >
              {planEntitlements.aiAnalyst ? (aiAnalystOn ? 'ENABLED' : 'DISABLED') : 'PRO+'}
            </button>
          </div>

          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 space-y-2">
            <div className="font-medium text-[#E9E7DF]">
              Evidence Retention Window
            </div>
            <select
              value={Math.min(activeTenant.retentionDays, planEntitlements.maxRetentionDays)}
              disabled={settingsBusy || !canManageSettings}
              title={!canManageSettings ? 'Requires Owner or CISO role' : undefined}
              onChange={(e) =>
                handleToggleSetting({ retentionDays: Number(e.target.value) })
              }
              aria-label="Evidence retention days"
              className="w-full px-2.5 py-1.5 rounded border border-[#293638] bg-[#11191B] text-[#E9E7DF] disabled:opacity-40"
            >
              <option value={90}>90 Days</option>
              <option value={180}>180 Days</option>
              <option value={365}>365 Days (Recommended)</option>
              <option value={730} disabled={planEntitlements.maxRetentionDays < 730}>
                730 Days {planEntitlements.maxRetentionDays < 730 ? '(Enterprise)' : ''}
              </option>
            </select>
          </div>

          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 space-y-1">
            <div className="font-medium text-[#E9E7DF]">Active Plan Tier</div>
            <div className="font-mono text-[#E99A65] uppercase">
              {planEntitlements.label}
            </div>
            <div className="text-[11px] text-[#A3B1AC] leading-relaxed">
              {planEntitlements.maxIdentities.toLocaleString()} identities ·{' '}
              {planEntitlements.maxPathSpecRules} PathSpec rules · {planEntitlements.maxMembers} members ·{' '}
              {planEntitlements.maxTenants} workspace{planEntitlements.maxTenants === 1 ? '' : 's'} ·{' '}
              {planEntitlements.maxRetentionDays}-day retention
            </div>
            <div className="text-[11px] text-[#A3B1AC] leading-relaxed">
              AI Analyst {planEntitlements.aiAnalyst ? 'enabled' : 'unavailable'} · Counterfactual{' '}
              {planEntitlements.counterfactualLab ? 'enabled' : 'unavailable'} · Remediation{' '}
              {planEntitlements.remediationStudio ? 'enabled' : 'unavailable'} · Evidence Vault{' '}
              {planEntitlements.evidenceVault ? 'enabled' : 'unavailable'}
            </div>
            <div className="text-[11px] text-[#A3B1AC]">
              {auditLogs.length} audit events recorded in active chain
            </div>
            <div className="text-[10px] text-[#A3B1AC]/80">
              Plan upgrades are provisioned by AI AZIMARA platform admins.
            </div>
          </div>
        </div>
      </div>

      {/* Workspace Theme Accent & Layout Density Preferences */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
            <Palette className="w-4 h-4 text-[#86C7CF]" />
            Operator Workspace Accent & Density
          </div>
          <span className="text-[11px] font-mono text-[#A3B1AC]">
            Auto-saved to this device
          </span>
        </div>

        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 space-y-2.5">
            <div className="font-medium text-[#E9E7DF]">Active Accent Palette</div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'copper', label: 'Copper Ember', swatch: 'bg-[#E99A65]' },
                  { id: 'cyan', label: 'Electric Cyan', swatch: 'bg-[#22D3EE]' },
                  { id: 'emerald', label: 'Signal Emerald', swatch: 'bg-[#34D399]' },
                ] as Array<{
                  id: WorkspaceThemeAccent;
                  label: string;
                  swatch: string;
                }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setWorkspaceThemeAccent(opt.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border whitespace-nowrap ${
                    workspaceThemeAccent === opt.id
                      ? 'border-[#E9E7DF] bg-[#182326] text-[#E9E7DF]'
                      : 'border-[#293638] bg-[#11191B] text-[#A3B1AC]'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${opt.swatch}`} />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 space-y-2.5">
            <div className="font-medium text-[#E9E7DF]">Workspace Density</div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'comfortable', label: 'Comfortable Spacing' },
                  { id: 'compact', label: 'Compact SOC Density' },
                ] as Array<{ id: WorkspaceDensity; label: string }>
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setWorkspaceDensity(d.id)}
                  className={`px-3 py-1.5 rounded border whitespace-nowrap ${
                    workspaceDensity === d.id
                      ? 'border-[#86C7CF] bg-[#182326] text-[#E9E7DF]'
                      : 'border-[#293638] bg-[#11191B] text-[#A3B1AC]'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-[#F07167]/40 bg-[#0B1012] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <div className="font-medium text-[#E9E7DF]">
              Reset Local Workspace Data
            </div>
            <div className="text-[11px] text-[#A3B1AC] mt-0.5">
              Clears locally persisted theme, mitigations, alert rules, snapshots, and the
              evidence chain on this browser. Cloud workspaces are not deleted.
            </div>
            {!canManageSettings && (
              <div className="text-[11px] text-[#E8BF73] mt-1.5">
                Reset requires the Owner or CISO persona.
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setResetConfirmWord('');
              setResetConfirmOpen(true);
            }}
            disabled={!canManageSettings}
            title={!canManageSettings ? 'Requires Owner or CISO role' : undefined}
            className="px-3.5 py-2 rounded-md border border-[#F07167]/60 text-[#F07167] hover:bg-[#F07167] hover:text-[#0B1012] transition-colors whitespace-nowrap shrink-0 font-medium disabled:opacity-40"
          >
            Reset Local State
          </button>
        </div>
      </div>

      {resetConfirmOpen && (
        <DestructiveResetConfirm
          confirmWord={RESET_CONFIRM_WORD}
          typedWord={resetConfirmWord}
          setTypedWord={setResetConfirmWord}
          onCancel={() => setResetConfirmOpen(false)}
          onConfirm={() => {
            setResetConfirmOpen(false);
            executeResetLocalState();
          }}
        />
      )}
    </div>
  );
};

const DestructiveResetConfirm: React.FC<{
  confirmWord: string;
  typedWord: string;
  setTypedWord: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ confirmWord, typedWord, setTypedWord, onCancel, onConfirm }) => {
  const trapRef = useFocusTrap(true, true);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isTypingTarget(event.target)) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const match = typedWord.trim().toUpperCase() === confirmWord;

  return (
    <div
      ref={trapRef}
      role="alertdialog"
      aria-modal="true"
      aria-label="Confirm reset local workspace state"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#F07167]/50 bg-[#11191B] p-6 shadow-2xl space-y-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#F07167]">
              <AlertTriangle className="w-3.5 h-3.5" />
              Destructive action
            </div>
            <h3 className="text-base font-display font-semibold text-[#E9E7DF] mt-1">
              Reset Local Workspace Data
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel reset"
            className="p-1 rounded-md text-[#A3B1AC] hover:text-[#E9E7DF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-[#A3B1AC] leading-relaxed">
          This clears all locally persisted THREADGLASS workspace state on this device: theme,
          mitigations, alert rules, snapshots, and the evidence chain. Cloud workspaces are not
          deleted. Type{' '}
          <span className="font-mono text-[#F07167]">{confirmWord}</span> to enable Reset Local
          State.
        </p>
        <input
          type="text"
          value={typedWord}
          onChange={(e) => setTypedWord(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && match) {
              event.preventDefault();
              onConfirm();
            }
          }}
          placeholder={`Type ${confirmWord}`}
          aria-label="Type the confirm word to enable reset"
          autoComplete="off"
          spellCheck="false"
          className="w-full px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] font-mono uppercase tracking-wider focus:outline-none focus:border-[#F07167]"
        />
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#293638]">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-md border border-[#293638] text-xs text-[#E9E7DF]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!match}
            className="px-3 py-1.5 rounded-md bg-[#F07167] text-[#0B1012] text-xs font-semibold disabled:opacity-40"
          >
            Reset Local State
          </button>
        </div>
      </div>
    </div>
  );
};
