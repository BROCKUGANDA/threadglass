import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Keyboard,
  Play,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  GUIDED_TOUR_STAGES,
  ONBOARDING_ROLE_PROFILES,
  OnboardingChecklistStep,
  STARTER_PLAYBOOKS,
  validateTeamInviteEmail,
} from '../engine/onboarding';
import { TenantRole } from '../engine/types';
import { CAPABILITY_META, roleCapabilities, ROLE_LABEL, TENANT_ROLES } from '../engine/rbac';

export const OnboardingHubView: React.FC = () => {
  const {
    onboardingPersona,
    setOnboardingPersona,
    onboardingChecklist,
    onboardingProgress,
    toggleChecklistStepManual,
    startGuidedTour,
    teamInvites,
    inviteTeamMember,
    toggleTeamInviteStatus,
    removeTeamInvite,
    navigate,
    activeTenant,
    activeOperator,
    hasPermission,
    showToast,
  } = useWorkspace();
  const canInvite = hasPermission('manage_members');
  const canInviteOwner = activeOperator.role === 'owner';
  const INVITEABLE_ROLES = TENANT_ROLES.filter((r) => r !== 'owner' || canInviteOwner);

  const [categoryFilter, setCategoryFilter] = useState<
    'All' | OnboardingChecklistStep['category']
  >('All');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TenantRole>('engineer');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [revealIds, setRevealIds] = useState<Record<string, boolean>>({});
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const activeProfile = useMemo(
    () =>
      ONBOARDING_ROLE_PROFILES.find((p) => p.id === onboardingPersona) ??
      ONBOARDING_ROLE_PROFILES[0],
    [onboardingPersona],
  );

  const filteredSteps = useMemo(() => {
    if (categoryFilter === 'All') return onboardingChecklist;
    return onboardingChecklist.filter((s) => s.category === categoryFilter);
  }, [onboardingChecklist, categoryFilter]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inviteBusy) return;
    const check = validateTeamInviteEmail(inviteEmail);
    if (!check.valid) {
      setInviteError(check.error);
      return;
    }
    setInviteBusy(true);
    try {
      const res = await inviteTeamMember(inviteEmail, inviteRole);
      if (!res.ok) {
        setInviteError(res.message);
        return;
      }
      setInviteError(null);
      setInviteEmail('');
    } finally {
      setInviteBusy(false);
    }
  };

  const copyShareableLink = (id: string, email: string) => {
    const record = teamInvites.find((invite) => invite.id === id);
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://threadglass.aiazimara.com';
    const url =
      record?.inviteUrl ??
      `${origin}/?tenant=${encodeURIComponent(activeTenant.slug)}&invite=${encodeURIComponent(email)}`;
    navigator.clipboard?.writeText(url).catch(() => {
      showToast('error', 'Clipboard copy failed. Copy the invite link manually or allow clipboard access.');
    });
    setCopiedInviteId(id);
    window.setTimeout(() => {
      if (mountedRef.current) setCopiedInviteId(null);
    }, 2000);
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Top Personalized Welcome & Readiness Card */}
      <div className="rounded-2xl border border-[#293638] bg-[#11191B] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#22D3EE]">
            New User Onboarding Center · {activeTenant.name}
          </div>
          <h2 className="text-xl sm:text-2xl font-display font-semibold text-[#E9E7DF]">
            Day-1 Launchpad &amp; Role-Tailored Walkthrough
          </h2>
          <p className="text-xs text-[#A3B1AC] leading-relaxed">
            {activeProfile.summary}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => startGuidedTour(1)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              Start 7-Stage Guided Tour
            </button>
            <button
              type="button"
              onClick={() => navigate(activeProfile.recommendedFirstRoute)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg border border-[#22D3EE]/45 bg-[#06090D] text-xs font-medium text-[#22D3EE] hover:border-[#22D3EE] whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {activeProfile.recommendedActionLabel}
            </button>
            <button
              type="button"
              onClick={() => navigate('config-wizard')}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5 text-[#86C7CF]" />
              Setup Wizard
            </button>
          </div>
        </div>

        {/* Live Progress Readout Box */}
        <div className="rounded-xl border border-[#22D3EE]/30 bg-[#0B1012] p-4 min-w-[260px] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono text-[#A3B1AC]">ONBOARDING PROGRESS</span>
            <span className="font-mono font-semibold text-[#22D3EE] tabular-nums">
              {onboardingProgress.completedCount}/{onboardingProgress.totalCount} (
              {onboardingProgress.percentComplete}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#182326] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#22D3EE] via-[#34D399] to-[#E99A65] transition-transform duration-300 origin-left"
              style={{
                transform: `scaleX(${Math.max(0.04, onboardingProgress.percentComplete / 100)})`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="inline-flex items-center gap-1.5 text-[#34D399]">
              <Award className="w-3.5 h-3.5" />
              Tier: {onboardingProgress.milestoneTier}
            </span>
            {onboardingProgress.nextStep && (
              <button
                type="button"
                onClick={() => navigate(onboardingProgress.nextStep!.targetPage)}
                className="inline-flex items-center min-h-[44px] px-2 py-2 text-[#E99A65] hover:underline whitespace-nowrap"
              >
                Resume Next →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Step 1: Select Day-1 Role Persona */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              Choose Your Role Profile
            </h3>
            <p className="text-xs text-[#A3B1AC]">
              Adapts recommended entry routes, RBAC operator simulation, and Day-1 focus guidance.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#86C7CF]">
            Active Role: {activeProfile.roleTitle}
          </span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 tg-flip-cards">
          {ONBOARDING_ROLE_PROFILES.map((profile, index) => {
            const active = profile.id === onboardingPersona;
            const roleCaps = roleCapabilities(profile.mappedTenantRole);
            return (
              <div
                key={profile.id}
                className={`tg-flip-card ${flippedIds[profile.id] ? 'is-flipped' : ''}`}
                style={{ animationDelay: `${index * 70}ms` }}
                onMouseEnter={() => setRevealIds((prev) => ({ ...prev, [profile.id]: true }))}
                onMouseLeave={() => setRevealIds((prev) => ({ ...prev, [profile.id]: false }))}
              >
                <button
                  type="button"
                  onClick={() => {
                    setOnboardingPersona(profile.id);
                    setFlippedIds((prev) => ({ ...prev, [profile.id]: !prev[profile.id] }));
                  }}
                  onFocus={() => setRevealIds((prev) => ({ ...prev, [profile.id]: true }))}
                  onBlur={() => setRevealIds((prev) => ({ ...prev, [profile.id]: false }))}
                  className={`tg-flip-inner w-full text-left rounded-xl border p-3.5 transition-colors space-y-1.5 ${
                    active
                      ? 'border-[#22D3EE] bg-[#15242B]'
                      : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/50'
                  }`}
                >
                  <div className="tg-flip-front" aria-hidden={flippedIds[profile.id] || revealIds[profile.id] ? true : undefined}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E9E7DF]">
                        {profile.label}
                      </span>
                      {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />}
                    </div>
                    <div className="mt-1 text-[10px] font-mono text-[#86C7CF] uppercase tracking-wide truncate">
                      {profile.roleTitle}
                    </div>
                    <div className="text-[11px] text-[#A3B1AC] line-clamp-2 mt-1.5">
                      {profile.focusAreas[0]}
                    </div>
                    <div className="mt-2 text-[10px] font-mono text-[#E99A65]">
                      → {profile.mappedTenantRole.toUpperCase()}
                    </div>
                  </div>
                  <div className="tg-flip-back" aria-hidden={flippedIds[profile.id] || revealIds[profile.id] ? undefined : true}>
                    <div className="text-[10px] font-mono uppercase tracking-wide text-[#22D3EE] mb-1.5">
                      Capability badges
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {roleCaps.map((cap, capIndex) => (
                        <span
                          key={cap}
                          style={{ animationDelay: `${capIndex * 60}ms` }}
                          className={`tg-badge inline-flex items-center gap-1 rounded-full border border-[#22D3EE]/30 bg-[#0B1012] px-1.5 py-0.5 text-[9px] font-mono text-[#A3B1AC] ${
                            active ? 'text-[#22D3EE] border-[#22D3EE]/60' : ''
                          }`}
                        >
                          {CAPABILITY_META[cap].short}
                        </span>
                      ))}
                    </div>
                    <div className="mt-2 text-[9px] text-[#A3B1AC] line-clamp-3">
                      {profile.summary.slice(0, 110)}
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Split: 10-Step Interactive Checklist (7 cols) + Quick-Start Playbooks & Team Invites (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* 10-Step Checklist */}
        <div className="min-w-0 lg:col-span-7 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                10-Step Launch Checklist
              </h3>
              <p className="text-xs text-[#A3B1AC]">
                Automatically detects workspace actions as you explore, or check items manually.
              </p>
            </div>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter checklist category">
              {(['All', 'Setup', 'Discovery', 'Governance', 'Automation'] as const).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={categoryFilter === cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={`inline-flex items-center min-h-[44px] px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      categoryFilter === cat
                        ? 'bg-[#22D3EE] text-[#061014] font-semibold'
                        : 'bg-[#0B1012] text-[#A3B1AC] border border-[#293638] hover:text-[#E9E7DF]'
                    }`}
                  >
                    {cat}
                  </button>
                ),
              )}
            </div>
          </div>

          <div className="divide-y divide-[#293638]">
            {filteredSteps.map((step) => (
              <div
                key={step.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleChecklistStepManual(step.id)}
                    aria-label={`Toggle "${step.title}" completion`}
                    className={`mt-0.5 w-11 h-11 min-w-[44px] min-h-[44px] rounded border flex items-center justify-center shrink-0 transition-colors ${
                      step.completed
                        ? 'bg-[#34D399] border-[#34D399] text-[#061014]'
                        : 'border-[#293638] bg-[#0B1012] text-transparent hover:border-[#22D3EE]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          step.completed
                            ? 'text-[#BCE4D3] line-through opacity-80'
                            : 'text-[#E9E7DF]'
                        }`}
                      >
                        {step.order}. {step.title}
                      </span>
                      <span className="font-mono text-[10px] text-[#86C7CF]">
                        {step.category}
                      </span>
                      {step.autoDetected && (
                        <span className="font-mono text-[10px] text-[#34D399]">
                          · Auto-Verified
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#A3B1AC]">{step.description}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(step.targetPage)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-[11px] font-medium text-[#E9E7DF] hover:border-[#22D3EE] shrink-0 self-start sm:self-center whitespace-nowrap"
                >
                  <span>{step.ctaLabel}</span>
                  <ArrowRight className="w-3 h-3 text-[#22D3EE]" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: First 5 Minutes Playbooks + Team Onboarding Invites + Tour Stages */}
        <div className="min-w-0 lg:col-span-5 space-y-5">
          {/* First 5 Minutes Starter Missions */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              First 5 Minutes Interactive Missions
            </h3>
            <div className="space-y-2.5">
              {STARTER_PLAYBOOKS.map((pb) => (
                <div
                  key={pb.id}
                  className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E9E7DF]">
                      {pb.title}
                    </span>
                    <span className="text-[10px] font-mono text-[#E99A65] shrink-0">
                      {pb.durationLabel} · {pb.difficulty}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A3B1AC]">{pb.description}</p>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(pb.targetPage, {
                        focusNodeId: pb.focusNodeId,
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE] hover:underline"
                  >
                    <Play className="w-3 h-3" />
                    {pb.actionButtonText}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Team Member Onboarding & Invitations */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
                <UserPlus className="w-4 h-4 text-[#22D3EE]" />
                <span>Invite Collaborators &amp; Assign RBAC</span>
              </div>
              <span className="text-[11px] font-mono text-[#A3B1AC] tabular-nums">
                {teamInvites.length} invited
              </span>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => {
                    setInviteEmail(e.target.value);
                    if (inviteError) setInviteError(null);
                  }}
                  placeholder="teammate@company.io"
                  aria-label="Teammate email address"
                  className="flex-1 min-w-[160px] min-h-[44px] px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] focus:outline-none focus:border-[#22D3EE]"
                />
                <div className="flex-1 min-w-[200px] flex flex-wrap gap-1.5">
                  {INVITEABLE_ROLES.map((role) => {
                    const picked = inviteRole === role;
                    const caps = roleCapabilities(role);
                    const ownerLocked = role === 'owner' && activeOperator.role !== 'owner';
                    return (
                      <div
                        key={role}
                        className={`tg-flip-card shrink-0 ${flippedIds[role] ? 'is-flipped' : ''}`}
                        onMouseEnter={() => setRevealIds((prev) => ({ ...prev, [role]: true }))}
                        onMouseLeave={() => setRevealIds((prev) => ({ ...prev, [role]: false }))}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setInviteRole(role);
                            setFlippedIds((prev) => ({ ...prev, [role]: !prev[role] }));
                          }}
                          disabled={!canInvite || ownerLocked}
                          title={ownerLocked ? 'Only the workspace owner may invite a co-owner' : ROLE_LABEL[role]}
                          onFocus={() => setRevealIds((prev) => ({ ...prev, [role]: true }))}
                          onBlur={() => setRevealIds((prev) => ({ ...prev, [role]: false }))}
                          className={`tg-flip-inner w-[104px] min-h-[44px] text-left rounded-lg border p-2 transition-colors ${
                            picked && canInvite
                              ? 'border-[#22D3EE] bg-[#15242B]'
                              : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/50'
                          } ${!canInvite || ownerLocked ? 'opacity-45 cursor-not-allowed' : ''}`}
                        >
                          <div className="tg-flip-front space-y-0.5" aria-hidden={flippedIds[role] || revealIds[role] ? true : undefined}>
                            <div className="text-[10px] font-semibold text-[#E9E7DF] truncate">
                              {ROLE_LABEL[role]}
                            </div>
                            <div className="text-[8px] font-mono text-[#86C7CF] truncate">
                              {role.toUpperCase()}
                            </div>
                          </div>
                          <div className="tg-flip-back space-y-1" aria-hidden={flippedIds[role] || revealIds[role] ? undefined : true}>
                            <div className="flex flex-wrap gap-0.5">
                              {caps.slice(0, 5).map((cap) => (
                                <span
                                  key={cap}
                                  className="tg-badge rounded-full border border-[#22D3EE]/30 px-1 py-0.5 text-[7px] font-mono text-[#A3B1AC]"
                                >
                                  {CAPABILITY_META[cap].short}
                                </span>
                              ))}
                            </div>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="submit"
                  disabled={!canInvite || inviteBusy}
                  title={!canInvite ? 'Requires Owner or CISO persona' : inviteBusy ? 'Sending invite…' : undefined}
                  className="inline-flex items-center justify-center min-h-[44px] px-4 py-2.5 rounded-md bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#67e8f9] disabled:opacity-40 whitespace-nowrap"
                >
                  {inviteBusy ? 'Sending…' : 'Send Invite'}
                </button>
              </div>
              {!canInvite && (
                <div className="text-[11px] text-[#E8BF73]">
                  Inviting teammates requires the Owner or CISO persona. Switch persona in
                  Administration or Remediation Studio.
                </div>
              )}
              {inviteError && (
                <div className="text-[11px] text-[#FB7185]">{inviteError}</div>
              )}
            </form>

            {teamInvites.length === 0 ? (
              <div className="text-[11px] text-[#A3B1AC] rounded-lg border border-[#293638] bg-[#0B1012] p-3">
                No pending collaborator invites yet. Invite an owner or CISO to practice Separation of Duties peer reviews.
              </div>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {teamInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-lg border border-[#293638] bg-[#0B1012] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#E9E7DF] truncate">
                        {inv.email}
                      </div>
                      <div className="text-[10px] font-mono text-[#A3B1AC]">
                        {inv.role.toUpperCase()} · {inv.status.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyShareableLink(inv.id, inv.email)}
                        title="Copy invite link"
                        aria-label={`Copy invite link for ${inv.email}`}
                        className="inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] p-2 rounded border border-[#293638] text-[#86C7CF] hover:border-[#22D3EE]"
                      >
                        {copiedInviteId === inv.id ? (
                          <Check className="w-3.5 h-3.5 text-[#34D399]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleTeamInviteStatus(inv.id)}
                        title="Toggle accepted status"
                        aria-label={`Mark ${inv.email} status`}
                        className="inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] p-2 rounded border border-[#293638] text-[#34D399] hover:border-[#34D399]"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTeamInvite(inv.id)}
                        title="Revoke invite"
                        aria-label={`Revoke invite for ${inv.email}`}
                        className="inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] p-2 rounded border border-[#293638] text-[#FB7185] hover:border-[#FB7185]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 7-Stage Tour Quick Directory + Keyboard Shortcuts */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-display font-semibold text-[#E9E7DF] inline-flex items-center gap-1.5">
                <Keyboard className="w-3.5 h-3.5 text-[#E99A65]" />
                Jump to Any Guided Tour Stage
              </span>
              <span className="font-mono text-[#A3B1AC]">⌘K Jump · ? Keys</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {GUIDED_TOUR_STAGES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => startGuidedTour(st.stage)}
                  aria-label={`${st.title}, stage ${st.stage} of ${GUIDED_TOUR_STAGES.length}`}
                  className="text-left inline-flex items-center min-h-[44px] px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] hover:border-[#22D3EE] text-xs text-[#E9E7DF] truncate"
                >
                  <span className="font-mono text-[#22D3EE] mr-1.5" aria-hidden="true">
                    0{st.stage}
                  </span>
                  {st.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
