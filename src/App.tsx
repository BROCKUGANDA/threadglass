import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Box,
  CheckCircle2,
  Compass,
  CreditCard,
  FileBarChart2,
  FileCode2,
  GitBranch,
  Home,
  Keyboard,
  Layers,
  Lock,
  Menu,
  Network,
  Plug,
  Route,
  Search,
  Settings,
  ShieldAlert,
  Sliders,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  WorkspacePageId,
  WorkspaceProvider,
  WorkspaceThemeAccent,
  useWorkspace,
} from './context/WorkspaceContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ensureInitialised, getCurrentUser } from './lib/authClient';
import { LandingPage } from './components/LandingPage';
import { ThreadglassLogo } from './components/ThreadglassLogo';
import { AiAnalystPanel } from './components/AiAnalystPanel';
import { PlanFeatureGate } from './components/PlanFeatureGate';
import { getPlanEntitlements } from './engine/plans';
import { CAPABILITY_META, roleCapabilities } from './engine/rbac';
import type { Capability } from './engine/rbac';
import type { TenantRole } from './engine/types';
import { OnboardingTourOverlay } from './components/OnboardingTourOverlay';
import { AuthModal } from './components/AuthModal';
import { useFocusTrap } from './components/FocusTrap';
import { AsyncBoundary, PageSkeleton, TopProgressBar } from './components/AsyncBoundary';
import { isTypingTarget } from './lib/dom';
import { GlobalErrorListeners } from './components/GlobalErrorListeners';

// Workspace views are code-split so the landing page and first paint stay light;
// each view renders inside a themed Suspense + ErrorBoundary (AsyncBoundary).
const CommandOverviewView = React.lazy(() =>
  import('./views/CommandOverviewView').then((m) => ({ default: m.CommandOverviewView })),
);
const OnboardingHubView = React.lazy(() =>
  import('./views/OnboardingHubView').then((m) => ({ default: m.OnboardingHubView })),
);
const CapabilitiesSuiteView = React.lazy(() =>
  import('./views/CapabilitiesSuiteView').then((m) => ({ default: m.CapabilitiesSuiteView })),
);
const IdentityUniverseView = React.lazy(() =>
  import('./views/IdentityUniverseView').then((m) => ({ default: m.IdentityUniverseView })),
);
const ThreadMapView = React.lazy(() =>
  import('./views/ThreadMapView').then((m) => ({ default: m.ThreadMapView })),
);
const ExposurePathsFindingsView = React.lazy(() =>
  import('./views/ExposurePathsFindingsView').then((m) => ({ default: m.ExposurePathsFindingsView })),
);
const CounterfactualLabView = React.lazy(() =>
  import('./views/CounterfactualLabView').then((m) => ({ default: m.CounterfactualLabView })),
);
const PathSpecView = React.lazy(() =>
  import('./views/PathSpecView').then((m) => ({ default: m.PathSpecView })),
);
const RemediationStudioView = React.lazy(() =>
  import('./views/RemediationStudioView').then((m) => ({ default: m.RemediationStudioView })),
);
const EvidenceVaultView = React.lazy(() =>
  import('./views/EvidenceVaultView').then((m) => ({ default: m.EvidenceVaultView })),
);
const IntegrationsView = React.lazy(() =>
  import('./views/IntegrationsView').then((m) => ({ default: m.IntegrationsView })),
);
const ReportsView = React.lazy(() =>
  import('./views/ReportsView').then((m) => ({ default: m.ReportsView })),
);
const BillingView = React.lazy(() =>
  import('./views/BillingView').then((m) => ({ default: m.BillingView })),
);
const AdministrationView = React.lazy(() =>
  import('./views/AdministrationView').then((m) => ({ default: m.AdministrationView })),
);
const Telemetry3DDashboardView = React.lazy(() =>
  import('./views/Telemetry3DDashboardView').then((m) => ({ default: m.Telemetry3DDashboardView })),
);
const ReadOnlyRestrictedView = React.lazy(() =>
  import('./views/ReadOnlyRestrictedView').then((m) => ({ default: m.ReadOnlyRestrictedView })),
);
const ConfigurationWizardView = React.lazy(() =>
  import('./views/ConfigurationWizardView').then((m) => ({ default: m.ConfigurationWizardView })),
);
import {
  PLATFORM_CAPABILITY_CATALOG,
  PRESET_THREAT_HUNTS,
} from './engine/capabilities';

const ACCENT_STYLES: Record<
  WorkspaceThemeAccent,
  {
    activeNav: string;
    ctaBg: string;
    highlightText: string;
  }
> = {
  copper: {
    activeNav: 'bg-[#182326] text-[#E99A65] border border-[#E99A65]/40',
    ctaBg: 'bg-[#E99A65] text-[#0B1012] hover:bg-[#e58a4d]',
    highlightText: 'text-[#E99A65]',
  },
  cyan: {
    activeNav: 'bg-[#122229] text-[#22D3EE] border border-[#22D3EE]/45',
    ctaBg: 'bg-[#22D3EE] text-[#06090D] hover:bg-[#06B6D4]',
    highlightText: 'text-[#22D3EE]',
  },
  emerald: {
    activeNav: 'bg-[#11241E] text-[#34D399] border border-[#34D399]/45',
    ctaBg: 'bg-[#34D399] text-[#06090D] hover:bg-[#10B981]',
    highlightText: 'text-[#34D399]',
  },
};

const NAV_ITEMS: Array<{
  id: WorkspacePageId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Command Overview', Icon: Activity },
  { id: 'onboarding', label: 'Onboarding Hub', Icon: Compass },
  { id: 'capabilities', label: 'Capabilities Suite', Icon: Layers },
  { id: 'telemetry-3d', label: '3D Telemetry Hub', Icon: Box },
  { id: 'config-wizard', label: 'Setup Wizard', Icon: Sliders },
  { id: 'identities', label: 'Identity Universe', Icon: Users },
  { id: 'thread-map', label: 'Thread Map', Icon: Network },
  { id: 'exposure-paths', label: 'Exposure Paths', Icon: Route },
  { id: 'counterfactual', label: 'Counterfactual Lab', Icon: GitBranch },
  { id: 'pathspec', label: 'PathSpec Studio', Icon: FileCode2 },
  { id: 'findings', label: 'Findings', Icon: ShieldAlert },
  { id: 'remediation', label: 'Remediation Studio', Icon: Wrench },
  { id: 'evidence', label: 'Evidence Vault', Icon: Lock },
  { id: 'integrations', label: 'Integrations', Icon: Plug },
  { id: 'reports', label: 'Reports', Icon: FileBarChart2 },
  { id: 'billing', label: 'Billing & Plan', Icon: CreditCard },
  { id: 'admin', label: 'Administration', Icon: Settings },
];

// Role-aware routing: every workspace page demands one capability from the RBAC
// matrix (src/engine/rbac.ts). Unauthorized deep links redirect to the role
// home instead of rendering a blank 403 page.
const PAGE_CAPABILITY: Record<WorkspacePageId, Capability> = {
  overview: 'read_graphs',
  onboarding: 'read_graphs',
  capabilities: 'audit_read',
  'telemetry-3d': 'read_graphs',
  'config-wizard': 'read_graphs',
  identities: 'read_graphs',
  'thread-map': 'read_graphs',
  'exposure-paths': 'read_graphs',
  counterfactual: 'remediate',
  pathspec: 'remediate',
  findings: 'read_graphs',
  remediation: 'remediate',
  evidence: 'audit_read',
  integrations: 'manage_integrations',
  reports: 'audit_read',
  // Billing is readable by every tenant role; write actions (checkout, plan
  // changes) remain owner-only on the server and in BillingView's canManageBilling.
  billing: 'read_graphs',
  admin: 'invite_members',
};

const ROLE_HOME: Record<TenantRole, WorkspacePageId> = {
  owner: 'overview',
  ciso: 'overview',
  analyst: 'counterfactual',
  engineer: 'pathspec',
  integration_admin: 'integrations',
  auditor: 'evidence',
  observer: 'overview',
};

const WorkspaceShell: React.FC = () => {
  const {
    enteredWorkspace,
    exitToLanding,
    activePage,
    navigate,
    activeTenant,
    activeOperator,
    user,
    authLoading,
    hydratingTenant,
    verificationRequired,
    resendVerificationEmail,
    handleSignIn,
    setAnalystOpen,
    analystPrompt,
    openAnalystWithPrompt,
    nodes,
    rules,
    findings,
    toastMessage,
    dismissToast,
    showToast,
    onboardingProgress,
    alertNotifications,
    acknowledgeAlert,
    resolveAlert,
    workspaceThemeAccent,
    setWorkspaceThemeAccent,
    workspaceDensity,
    runAllPathSpecRules,
    captureSnapshot,
    resetMitigations,
    startGuidedTour,
  } = useWorkspace();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const cmdTrapRef = useFocusTrap(cmdOpen, true);
  const shortcutsTrapRef = useFocusTrap(shortcutsOpen, true);
  const alertsTrapRef = useFocusTrap(alertsDrawerOpen, false);

  const openAlerts = useMemo(
    () => alertNotifications.filter((a) => a.status === 'open'),
    [alertNotifications],
  );

  const quickActions = useMemo(
    () => [
      {
        id: 'run-suite',
        label: 'Run PathSpec Suite',
        hint: 'Execute all invariants',
        keywords: 'run pathspec suite test invariants',
        run: () => runAllPathSpecRules(),
      },
      {
        id: 'snapshot',
        label: 'Capture Posture Snapshot',
        hint: 'Append to evidence chain',
        keywords: 'snapshot capture posture evidence',
        run: () => captureSnapshot(`Quick Snapshot · ${findings.length} findings`),
      },
      {
        id: 'reset-mitigations',
        label: 'Reset Counterfactual Mitigations',
        hint: 'Restore baseline graph',
        keywords: 'reset mitigation counterfactual baseline',
        run: () => resetMitigations(),
      },
      {
        id: 'cycle-accent',
        label: 'Cycle Workspace Accent Palette',
        hint: 'Copper → Cyan → Emerald',
        keywords: 'theme accent color palette appearance',
        run: () =>
          setWorkspaceThemeAccent(
            workspaceThemeAccent === 'copper'
              ? 'cyan'
              : workspaceThemeAccent === 'cyan'
                ? 'emerald'
                : 'copper',
          ),
      },
      {
        id: 'tour',
        label: 'Start Guided Tour',
        hint: 'Seven-stage walkthrough',
        keywords: 'tour onboarding guide walkthrough',
        run: () => startGuidedTour(1),
      },
      {
        id: 'analyst',
        label: 'Ask AI Security Analyst',
        hint: 'Open grounded analyst drawer',
        keywords: 'ai analyst ask gemini assistant',
        run: () => openAnalystWithPrompt(''),
      },
      {
        id: 'reports',
        label: 'Open Reports Studio',
        hint: 'CSV, JSON & printable reports',
        keywords: 'reports export print csv json',
        run: () => navigate('reports'),
      },
    ],
    [
      runAllPathSpecRules,
      captureSnapshot,
      findings.length,
      resetMitigations,
      setWorkspaceThemeAccent,
      workspaceThemeAccent,
      startGuidedTour,
      openAnalystWithPrompt,
      navigate,
    ],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        setAlertsDrawerOpen(false);
      }
      if (!isTyping && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        setAlertsDrawerOpen(false);
      }
      // Escape closes overlays unless focus is inside a text control mid-input
      // (command palette query, drawer editors), so typed text is never lost.
      if (!isTypingTarget(e.target) && e.key === 'Escape') {
        setCmdOpen(false);
        setMobileNavOpen(false);
        setAlertsDrawerOpen(false);
        setShortcutsOpen(false);
        setAnalystOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setAnalystOpen]);

  const cmdMatches = useMemo(() => {
    const q = cmdQuery.toLowerCase().trim();
    const matchedNodes = nodes
      .filter(
        (n) =>
          !q ||
          n.displayName.toLowerCase().includes(q) ||
          n.id.toLowerCase().includes(q),
      )
      .slice(0, 5);
    const matchedRules = rules
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q),
      )
      .slice(0, 3);
    const matchedFindings = findings
      .filter((f) => !q || f.title.toLowerCase().includes(q))
      .slice(0, 3);
    const matchedCapabilities = PLATFORM_CAPABILITY_CATALOG.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.pillar.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q),
    ).slice(0, 6);
    const matchedHunts = PRESET_THREAT_HUNTS.filter(
      (h) =>
        !q ||
        h.name.toLowerCase().includes(q) ||
        h.description.toLowerCase().includes(q),
    ).slice(0, 3);
    const matchedActions = quickActions.filter(
      (a) =>
        !q ||
        a.label.toLowerCase().includes(q) ||
        a.keywords.includes(q) ||
        a.hint.toLowerCase().includes(q),
    );
    return {
      matchedNodes,
      matchedRules,
      matchedFindings,
      matchedCapabilities,
      matchedHunts,
      matchedActions,
    };
  }, [cmdQuery, nodes, rules, findings, quickActions]);

  // Role-aware routing: an unauthorized page redirects (replace) to the role
  // home instead of rendering a blank 403 shell.
  const roleCaps = roleCapabilities(activeOperator.role);
  const pageCap = PAGE_CAPABILITY[activePage];
  const pageAllowed = pageCap ? roleCaps.includes(pageCap) : false;
  const roleHome = ROLE_HOME[activeOperator.role as TenantRole] ?? 'overview';
  const effectivePage: WorkspacePageId = pageAllowed ? activePage : roleHome;
  const handleUpgradeBilling = () => {
    if (roleCaps.includes('billing_admin')) {
      navigate('billing');
      return;
    }
    if (!user) {
      handleSignIn();
      return;
    }
    showToast(
      'error',
      'Upgrade and billing need the Owner or Billing admin role. Ask your workspace owner, or switch persona in Administration.',
    );
  };
  const redirectNotified = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    void ensureInitialised().finally(() => {
      if (cancelled) return;
      if (!pageAllowed && effectivePage !== activePage) {
      const pageLabel = NAV_ITEMS.find((n) => n.id === activePage)?.label ?? activePage;
      const homeLabel = NAV_ITEMS.find((n) => n.id === roleHome)?.label ?? roleHome;
      if (redirectNotified.current !== activePage) {
        redirectNotified.current = activePage;
        const cap = PAGE_CAPABILITY[activePage];
        const capLabel = cap ? CAPABILITY_META[cap]?.label ?? cap : '';
        const effectiveUser = user ?? getCurrentUser();
        if (!effectiveUser) {
          showToast(
            'info',
            `Sign in to open “${pageLabel}”. Redirected to ${homeLabel} — your role may need the ${capLabel || 'right'} permission.`,
          );
        } else {
          showToast(
            'info',
            `“${pageLabel}” needs the ${capLabel || 'required'} permission, which your role does not have. Redirected to ${homeLabel}.`,
          );
        }
      }
        navigate(roleHome, { replace: true });
        redirectNotified.current = null;
      }
    });
  }, [pageAllowed, effectivePage, activePage, roleHome, navigate, user, showToast]);

  if (!enteredWorkspace) {
    return (
      <>
        <ErrorBoundary name="landing">
          <LandingPage />
        </ErrorBoundary>
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] mx-4 rounded-lg border border-[#293638] bg-[#182326] px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2">
              {toastMessage.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-[#F07167] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#BCE4D3] shrink-0" />
              )}
              <span className="text-[#E9E7DF]">{toastMessage.text}</span>
            </div>
            <button type="button" onClick={dismissToast} className="text-[#A3B1AC] hover:text-[#E9E7DF]">
              Dismiss
            </button>
          </div>
        )}
      </>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === effectivePage) ?? NAV_ITEMS[0];
  const accentStyle = ACCENT_STYLES[workspaceThemeAccent];

  const planEntitlements = getPlanEntitlements((activeTenant as any).effectivePlan ?? activeTenant.plan);
  const gatedFeature =
    effectivePage === 'counterfactual'
      ? 'counterfactualLab'
      : effectivePage === 'remediation'
        ? 'remediationStudio'
        : effectivePage === 'evidence'
          ? 'evidenceVault'
          : null;
  if (gatedFeature && !planEntitlements[gatedFeature]) {
    return (
      <PlanFeatureGate
        feature={gatedFeature}
        plan={(activeTenant as any).effectivePlan ?? activeTenant.plan}
        onUpgrade={handleUpgradeBilling}
      />
    );
  }

  const renderPage = () => {
    switch (effectivePage) {
      case 'overview':
        return activeOperator.role === 'observer' ? <ReadOnlyRestrictedView /> : <CommandOverviewView />;
      case 'onboarding':
        return <OnboardingHubView />;
      case 'capabilities':
        return <CapabilitiesSuiteView />;
      case 'telemetry-3d':
        return <Telemetry3DDashboardView />;
      case 'config-wizard':
        return <ConfigurationWizardView />;
      case 'identities':
        return <IdentityUniverseView />;
      case 'thread-map':
        return <ThreadMapView />;
      case 'exposure-paths':
        return <ExposurePathsFindingsView mode="exposure-paths" />;
      case 'counterfactual':
        return <CounterfactualLabView />;
      case 'pathspec':
        return <PathSpecView />;
      case 'findings':
        return <ExposurePathsFindingsView mode="findings" />;
      case 'remediation':
        return <RemediationStudioView />;
      case 'evidence':
        return <EvidenceVaultView />;
      case 'integrations':
        return <IntegrationsView />;
      case 'reports':
        return <ReportsView />;
      case 'billing':
        return <BillingView />;
      case 'admin':
        return <AdministrationView />;
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1012] text-[#E9E7DF] flex">
      <TopProgressBar
        active={authLoading || hydratingTenant}
        label={hydratingTenant ? 'Syncing workspace' : 'Checking session'}
      />
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-r border-[#293638] bg-[#11191B] lg:sticky lg:top-0 lg:h-screen">
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#293638]">
          <button
            type="button"
            onClick={exitToLanding}
            title="Return to landing overview"
            className="text-left"
          >
            <ThreadglassLogo size="sm" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Workspace navigation">
          {NAV_ITEMS.filter((item) => {
            const cap = PAGE_CAPABILITY[item.id];
            return cap ? roleCaps.includes(cap) : false;
          }).map(({ id, label, Icon }, index) => {
            const active = effectivePage === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                style={{ animationDelay: `${index * 35}ms` }}
                className={`tg-nav-in w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-all duration-200 whitespace-nowrap hover:translate-x-0.5 ${
                  active
                    ? accentStyle.activeNav
                    : 'text-[#A3B1AC] hover:text-[#E9E7DF] hover:bg-[#182326]/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-[#293638] space-y-2.5 text-[11px]">
          <button
            type="button"
            onClick={() => navigate('onboarding')}
            className="w-full text-left rounded-md border border-[#293638] bg-[#0B1012] px-2.5 py-2 hover:border-[#86C7CF] space-y-1.5"
          >
            <div className="flex items-center justify-between font-mono text-[10px]">
              <span className="text-[#A3B1AC]">ONBOARDING</span>
              <span className={`${accentStyle.highlightText} tabular-nums`}>
                {onboardingProgress.completedCount}/{onboardingProgress.totalCount} (
                {onboardingProgress.percentComplete}%)
              </span>
            </div>
            <div className="h-1 rounded bg-[#182326] overflow-hidden">
              <div
                className="h-full bg-[#86C7CF] transition-all"
                style={{ width: `${onboardingProgress.percentComplete}%` }}
              />
            </div>
          </button>

          <div className="font-mono text-[#E9E7DF] truncate">
            {activeTenant.name}
          </div>
          <div className="font-mono text-[#A3B1AC] truncate">
            {activeTenant.isDemo ? 'Synthetic Demo Dataset' : 'Cloud Workspace'} ·{' '}
            {activeOperator.role.toUpperCase()}
          </div>
          <button
            type="button"
            onClick={exitToLanding}
            className="inline-flex items-center gap-1.5 text-[#86C7CF] hover:underline"
          >
            <Home className="w-3 h-3" />
            Overview Landing
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-black/65">
          <div className="w-64 h-full bg-[#11191B] border-r border-[#293638] flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#293638]">
              <ThreadglassLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-[#A3B1AC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.filter((item) => {
                const cap = PAGE_CAPABILITY[item.id];
                return cap ? roleCaps.includes(cap) : false;
              }).map(({ id, label, Icon }, index) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    navigate(id);
                    setMobileNavOpen(false);
                  }}
                  style={{ animationDelay: `${index * 35}ms` }}
                  className={`tg-nav-in w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-all duration-200 hover:translate-x-0.5 ${
                    effectivePage === id ? accentStyle.activeNav : 'text-[#A3B1AC]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
            {!user && (
              <div className="p-3 border-t border-[#293638]">
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void handleSignIn();
                  }}
                  className="w-full px-3 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
                >
                  Sign in
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Bar */}
        <header className="h-16 border-b border-[#293638] bg-[#0B1012]/95 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-md border border-[#293638] text-[#E9E7DF]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-display font-semibold text-[#E9E7DF] truncate">
                {currentNav.label}
              </h1>
              <div className="text-[11px] font-mono text-[#A3B1AC] truncate">
                {activeTenant.name} · {activeTenant.snapshotId}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              onClick={() => {
                setCmdOpen(true);
                setAlertsDrawerOpen(false);
              }}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-[#293638] bg-[#11191B] text-xs text-[#A3B1AC] hover:text-[#E9E7DF] whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick Jump</span>
              <span className="font-mono text-[10px] opacity-75">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShortcutsOpen((v) => !v);
                setAlertsDrawerOpen(false);
              }}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden md:inline-flex items-center justify-center w-8 h-8 rounded-md border border-[#293638] bg-[#11191B] text-[#A3B1AC] hover:text-[#E9E7DF]"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setAlertsDrawerOpen((v) => !v)}
              aria-label="Open alert notifications"
              aria-expanded={alertsDrawerOpen}
              aria-haspopup="dialog"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#293638] bg-[#11191B] text-xs text-[#E9E7DF] hover:border-[#E8BF73] whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-[#E8BF73]" />
              <span className="font-mono tabular-nums">{openAlerts.length}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                openAnalystWithPrompt(analystPrompt);
                setAlertsDrawerOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${accentStyle.ctaBg}`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask Analyst</span>
            </button>

            {!user && (
              <button
                type="button"
                onClick={handleSignIn}
                className="hidden sm:inline-flex px-3 py-1.5 rounded-md border border-[#293638] bg-[#11191B] text-xs text-[#E9E7DF] hover:border-[#86C7CF] whitespace-nowrap"
              >
                Sign in
              </button>
            )}

            {user && verificationRequired && (
              <button
                type="button"
                onClick={() => {
                  void resendVerificationEmail().then((result) =>
                    showToast(result.ok ? 'success' : 'error', result.message),
                  );
                }}
                className="inline-flex px-3 py-1.5 rounded-md border border-[#E8BF73]/50 bg-[#E8BF73]/10 text-xs text-[#E8BF73] hover:bg-[#E8BF73]/20 whitespace-nowrap"
                title="Your email address is not verified yet. Click to resend the verification email."
              >
                Verify email
              </button>
            )}

            {/* Live Header Alert Drawer Popover */}
            {alertsDrawerOpen && (
              <div
                ref={alertsTrapRef}
                role="dialog"
                aria-label="Live alert queue"
                className="absolute right-0 top-11 w-[340px] sm:w-[380px] rounded-xl border border-[#293638] bg-[#11191B] shadow-2xl p-4 space-y-3 z-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-display font-semibold text-[#E9E7DF]">
                    Triggered Workspace Alerts ({openAlerts.length} Open)
                  </div>
                  <button
                    type="button"
                    onClick={() => setAlertsDrawerOpen(false)}
                    aria-label="Close alerts drawer"
                    className="text-[#A3B1AC] hover:text-[#E9E7DF]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {alertNotifications.length === 0 ? (
                  <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 text-xs text-[#BCE4D3]">
                    No posture alert thresholds currently tripped.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
                    {alertNotifications.slice(0, 6).map((a) => (
                      <div
                        key={a.id}
                        className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#E9E7DF] truncate">
                            {a.title}
                          </span>
                          <span className="font-mono text-[10px] uppercase text-[#E8BF73] shrink-0">
                            {a.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#A3B1AC]">{a.message}</div>
                        <div className="flex items-center gap-2 pt-0.5">
                          {a.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => acknowledgeAlert(a.id)}
                              className="px-2 py-1 rounded border border-[#293638] text-[10px] text-[#86C7CF] hover:border-[#86C7CF]"
                            >
                              Acknowledge
                            </button>
                          )}
                          {a.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() => resolveAlert(a.id)}
                              className="px-2 py-1 rounded border border-[#293638] text-[10px] text-[#BCE4D3] hover:border-[#BCE4D3]"
                            >
                              Resolve
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-2 border-t border-[#293638] flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      navigate('capabilities', { capTab: 'alerts' });
                    }}
                    className="text-xs font-medium text-[#86C7CF] hover:underline"
                  >
                    Open Alert Rules & SOAR Tester →
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Toast Notification */}
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="mx-4 lg:mx-6 mt-4 rounded-lg border border-[#293638] bg-[#182326] px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2">
              {toastMessage.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-[#F07167] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#BCE4D3] shrink-0" />
              )}
              <span className="text-[#E9E7DF]">{toastMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={dismissToast}
              className="text-[#A3B1AC] hover:text-[#E9E7DF]"
            >
              Dismiss
            </button>
          </div>
        )}

        <main
          className={`flex-1 tg-cartographic-grid ${
            workspaceDensity === 'compact' ? 'p-3 lg:p-4' : 'p-4 lg:p-6'
          }`}
        >
          <div className="max-w-[1440px] mx-auto">
            <AsyncBoundary
              key={activePage}
              name={activePage}
              variant="page"
              fallback={<PageSkeleton />}
            >
              {renderPage()}
            </AsyncBoundary>
          </div>
        </main>
      </div>

      {/* Command Palette Modal */}
      {cmdOpen && (
        <div
          ref={cmdTrapRef}
          className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-black/65"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-xl border border-[#293638] bg-[#11191B] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#293638]">
              <Search className="w-4 h-4 text-[#E99A65]" />
              <input
                type="text"
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Jump to identity, finding, PathSpec rule, or run an action..."
                className="flex-1 bg-transparent text-xs text-[#E9E7DF] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="text-xs text-[#A3B1AC]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-3 space-y-3 text-xs">
              {cmdMatches.matchedActions.length > 0 && (
                <div>
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC] mb-1">
                    Quick Actions
                  </div>
                  {cmdMatches.matchedActions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        action.run();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#182326] flex justify-between gap-2"
                    >
                      <span className="text-[#E9E7DF] truncate">{action.label}</span>
                      <span className="font-mono text-[#BCE4D3] shrink-0">
                        {action.hint}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <div className="text-[10px] font-mono uppercase text-[#A3B1AC] mb-1">
                  Capabilities & Platform Tools
                </div>
                {cmdMatches.matchedCapabilities.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      navigate(c.targetPage, c.targetTab ? { capTab: c.targetTab } : undefined);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#182326] flex justify-between gap-2"
                  >
                    <span className="text-[#E9E7DF] truncate">{c.name}</span>
                    <span className="font-mono text-[#BCE4D3] shrink-0">{c.pillar}</span>
                  </button>
                ))}
              </div>

              <div>
                <div className="text-[10px] font-mono uppercase text-[#A3B1AC] mb-1">
                  Identities & Resources
                </div>
                {cmdMatches.matchedNodes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      navigate('thread-map', { focusNodeId: n.id });
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#182326] flex justify-between"
                  >
                    <span className="text-[#E9E7DF]">{n.displayName}</span>
                    <span className="font-mono text-[#86C7CF]">{n.category}</span>
                  </button>
                ))}
              </div>

              <div>
                <div className="text-[10px] font-mono uppercase text-[#A3B1AC] mb-1">
                  PathSpec Rules
                </div>
                {cmdMatches.matchedRules.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      navigate('pathspec', { ruleId: r.id });
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#182326] flex justify-between"
                  >
                    <span className="text-[#E9E7DF] truncate">{r.name}</span>
                    <span className="font-mono text-[#E99A65]">Rule</span>
                  </button>
                ))}
              </div>

              {cmdMatches.matchedFindings.length > 0 && (
                <div>
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC] mb-1">
                    Exposure Findings
                  </div>
                  {cmdMatches.matchedFindings.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        navigate('findings', { findingId: f.id });
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#182326] flex justify-between gap-2"
                    >
                      <span className="text-[#E9E7DF] truncate">{f.title}</span>
                      <span className="font-mono text-[#F07167] shrink-0">
                        {f.severity} · {f.risk.totalScore}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {cmdMatches.matchedHunts.length > 0 && (
                <div>
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC] mb-1">
                    Threat Hunt Playbooks
                  </div>
                  {cmdMatches.matchedHunts.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        navigate('capabilities', { capTab: 'hunts' });
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#182326] flex justify-between"
                    >
                      <span className="text-[#E9E7DF] truncate">{h.name}</span>
                      <span className="font-mono text-[#22D3EE]">Hunt</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          ref={shortcutsTrapRef}
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/65"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <div className="w-full max-w-md rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-display font-semibold text-[#E9E7DF]">
                Workspace Keyboard Shortcuts
              </div>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts dialog"
                className="text-[#A3B1AC] hover:text-[#E9E7DF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-[#293638]/70">
                <span className="text-[#A3B1AC]">Open Global Quick Jump</span>
                <kbd className="px-2 py-0.5 rounded bg-[#0B1012] border border-[#293638] font-mono text-[#E99A65]">
                  ⌘K / Ctrl+K
                </kbd>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#293638]/70">
                <span className="text-[#A3B1AC]">Toggle Keyboard Shortcuts</span>
                <kbd className="px-2 py-0.5 rounded bg-[#0B1012] border border-[#293638] font-mono text-[#E99A65]">
                  ?
                </kbd>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#293638]/70">
                <span className="text-[#A3B1AC]">Close Modals, Drawers & Analyst</span>
                <kbd className="px-2 py-0.5 rounded bg-[#0B1012] border border-[#293638] font-mono text-[#E99A65]">
                  ESC
                </kbd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-[#A3B1AC]">3D Mesh Orbit / Zoom</span>
                <span className="font-mono text-[#86C7CF]">Drag / Scroll</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <OnboardingTourOverlay />
      <ErrorBoundary name="ai-analyst" variant="section">
        <AiAnalystPanel />
      </ErrorBoundary>
    </div>
  );
};

export default function App({ initialPath }: { initialPath?: string } = {}) {
  return (
    <ErrorBoundary variant="fullscreen">
      <WorkspaceProvider initialPath={initialPath}>
        <WorkspaceShell />
        <AuthModal />
        <GlobalErrorListeners />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
