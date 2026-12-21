import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Cloud,
  FileCode2,
  Loader2,
  Lock,
  Plug,
  Rocket,
  Shield,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { friendlyErrorMessage } from '../components/ui';
import {
  buildPathSpecYamlFromTemplate,
  computeWizardReadinessScore,
  createInitialWizardState,
  DeploymentRegion,
  DiscoveryScopeMode,
  slugifyOrganization,
  STARTER_PATHSPEC_TEMPLATES,
  SyncCadence,
  validateWizardStep,
  WizardConfigState,
} from '../engine/wizard';
import { TenantWorkspace } from '../engine/types';
import {
  PLAN_ENTITLEMENTS,
  PLAN_ORDER,
  formatPlanUsd,
} from '../engine/plans';

const WIZARD_STEPS = [
  {
    id: 1,
    title: 'Tenant & Identity',
    subtitle: 'Workspace scope, domain & residency',
    Icon: Building2,
  },
  {
    id: 2,
    title: 'Telemetry Sources',
    subtitle: 'IdP, Cloud, AI Agent & MCP connectors',
    Icon: Plug,
  },
  {
    id: 3,
    title: 'Guardrail Policies',
    subtitle: 'Hop bounds, PathSpec & governance',
    Icon: Sliders,
  },
  {
    id: 4,
    title: 'Verify & Provision',
    subtitle: 'Review manifest & commit workspace',
    Icon: Rocket,
  },
];

export const ConfigurationWizardView: React.FC = () => {
  const {
    user,
    activeTenant,
    integrations,
    applyWizardConfiguration,
    navigate,
    appliedWizardConfig,
    showToast,
    hasPermission,
  } = useWorkspace();
  const canProvision = hasPermission('manage_integrations');

  const [config, setConfig] = useState<WizardConfigState>(() =>
    appliedWizardConfig
      ? { ...appliedWizardConfig }
      : createInitialWizardState(activeTenant, integrations),
  );
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [slideDirection, setSlideDirection] = useState<'next' | 'prev'>('next');
  const [provisioning, setProvisioning] = useState(false);
  const [provisionComplete, setProvisionComplete] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );
  const [previewRuleTplId, setPreviewRuleTplId] = useState<string>(
    STARTER_PATHSPEC_TEMPLATES[0].id,
  );

  const step1Validation = useMemo(() => validateWizardStep(1, config, integrations), [config, integrations]);
  const step2Validation = useMemo(() => validateWizardStep(2, config, integrations), [config, integrations]);
  const step3Validation = useMemo(() => validateWizardStep(3, config, integrations), [config, integrations]);
  const step4Validation = useMemo(() => validateWizardStep(4, config, integrations), [config, integrations]);

  const displayedPlan = user && config.mode === 'create' ? 'foundation' : config.plan;
  const activePlanEntitlements = PLAN_ENTITLEMENTS[displayedPlan];
  const planLocked = Boolean(user);
  const stepValidations: Record<number, ReturnType<typeof validateWizardStep>> = {
    1: step1Validation,
    2: step2Validation,
    3: step3Validation,
    4: step4Validation,
  };

  const activeValidation = stepValidations[currentStep];
  const readinessScore = useMemo(
    () => computeWizardReadinessScore(config, integrations),
    [config, integrations],
  );

  const goToStep = (targetStep: number) => {
    if (targetStep === currentStep) return;
    if (targetStep > currentStep) {
      // Check intermediate steps before jumping forward
      for (let s = 1; s < targetStep; s++) {
        if (!stepValidations[s].valid) return;
      }
      setSlideDirection('next');
    } else {
      setSlideDirection('prev');
    }
    setProvisionComplete(false);
    setCurrentStep(targetStep);
  };

  const handleNext = () => {
    if (!activeValidation.valid || currentStep >= 4) return;
    setSlideDirection('next');
    setCurrentStep((s) => Math.min(4, s + 1));
  };

  const handlePrev = () => {
    if (currentStep <= 1) return;
    setSlideDirection('prev');
    setProvisionComplete(false);
    setCurrentStep((s) => Math.max(1, s - 1));
  };

  const toggleConnector = (connectorId: string) => {
    setConfig((prev) => {
      const exists = prev.selectedConnectorIds.includes(connectorId);
      const next = exists
        ? prev.selectedConnectorIds.filter((id) => id !== connectorId)
        : [...prev.selectedConnectorIds, connectorId];
      return { ...prev, selectedConnectorIds: next };
    });
  };

  const toggleStarterTemplate = (tplId: string) => {
    setConfig((prev) => {
      const exists = prev.starterRuleTemplateIds.includes(tplId);
      const next = exists
        ? prev.starterRuleTemplateIds.filter((id) => id !== tplId)
        : [...prev.starterRuleTemplateIds, tplId];
      return { ...prev, starterRuleTemplateIds: next };
    });
  };

  const handleProvision = async () => {
    if (!step4Validation.valid || provisioning) return;
    setProvisioning(true);
    try {
      const res = await applyWizardConfiguration(config);
      if (res.ok) {
        setProvisionComplete(true);
        // Subsequent applies update the provisioned workspace instead of
        // creating duplicate tenants.
        setConfig((prev) => ({ ...prev, mode: 'update' }));
      } else {
        showToast('error', res.message || 'Workspace provisioning could not complete.');
      }
    } catch (err) {
      showToast('error', friendlyErrorMessage(err, 'Workspace provisioning could not complete.'));
    } finally {
      if (mountedRef.current) setProvisioning(false);
    }
  };

  const previewYaml = useMemo(
    () =>
      buildPathSpecYamlFromTemplate(previewRuleTplId, config.maxHopDepth) ??
      '',
    [previewRuleTplId, config.maxHopDepth],
  );

  const renderFieldStatus = (
    field: { valid: boolean; tone: 'ok' | 'warning' | 'error'; message: string } | undefined,
  ) => {
    if (!field) return null;
    const toneClass =
      field.tone === 'ok'
        ? 'text-[#34D399]'
        : field.tone === 'warning'
          ? 'text-[#FBBF24]'
          : 'text-[#FB7185]';
    const Icon = field.valid ? CheckCircle2 : AlertCircle;
    return (
      <div className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${toneClass}`}>
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{field.message}</span>
      </div>
    );
  };

  return (
    <div className="relative rounded-2xl p-4 sm:p-6 lg:p-8 tg-wizard-aurora border border-[#293638] bg-[#070B0E] overflow-hidden">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Header + Live Readiness Gauge */}
        <div className="tg-glass-panel rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#22D3EE]">
              Guided Zero-Trust Onboarding · Multi-Step Configuration Wizard
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-semibold text-[#E9E7DF]">
              Configure Workspace, Telemetry Mesh & PathSpec Guardrails
            </h2>
            <p className="text-xs text-[#A3B1AC] max-w-2xl">
              Instant validation evaluates tenant DNS syntax, identity root coverage, and PathSpec invariants before writing configuration changes.
            </p>
          </div>

          <div className="tg-glass-subcard rounded-xl px-4 py-3 flex items-center gap-4 shrink-0">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#A3B1AC]">
                Config Readiness
              </div>
              <div className="text-xl font-display font-semibold tabular-nums text-[#22D3EE]">
                {readinessScore}%
              </div>
            </div>
            <div className="h-9 w-px bg-[#293638]" />
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#A3B1AC]">
                Active Stage
              </div>
              <div className="text-xs font-mono text-[#E9E7DF]">
                Step {currentStep} / 4
              </div>
            </div>
          </div>
        </div>

        {/* Multi-Step Interactive Progress Indicator */}
        <div className="tg-glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {WIZARD_STEPS.map(({ id, title, subtitle, Icon }) => {
              const validation = stepValidations[id];
              const isCurrent = currentStep === id;
              const isCompleted = id < currentStep && validation.valid;
              const isReachable =
                id <= currentStep ||
                Array.from({ length: id - 1 }, (_, i) => i + 1).every(
                  (prevId) => stepValidations[prevId].valid,
                );

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => goToStep(id)}
                  disabled={!isReachable}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`text-left rounded-xl border p-3 transition-all duration-200 disabled:opacity-45 disabled:cursor-not-allowed ${
                    isCurrent
                      ? 'border-[#22D3EE] bg-[#10242A]/90 shadow-[0_0_24px_rgba(34,211,238,0.14)]'
                      : isCompleted
                        ? 'border-[#34D399]/50 bg-[#0B171A]/75 hover:border-[#34D399]'
                        : 'border-[#293638] bg-[#0B1012]/65 hover:border-[#86C7CF]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-md font-mono text-xs font-semibold ${
                        isCurrent
                          ? 'bg-[#22D3EE] text-[#061014]'
                          : isCompleted
                            ? 'bg-[#34D399]/20 text-[#34D399]'
                            : 'bg-[#182326] text-[#A3B1AC]'
                      }`}
                    >
                      {isCompleted ? <Check className="w-3.5 h-3.5" /> : id}
                    </span>
                    <Icon
                      className={`w-4 h-4 ${
                        isCurrent
                          ? 'text-[#22D3EE]'
                          : isCompleted
                            ? 'text-[#34D399]'
                            : 'text-[#A3B1AC]'
                      }`}
                    />
                  </div>
                  <div className="mt-2.5 text-xs font-display font-semibold text-[#E9E7DF] truncate">
                    {title}
                  </div>
                  <div className="text-[11px] text-[#A3B1AC] truncate">
                    {subtitle}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Smooth Compositor ScaleX Progress Rail */}
          <div className="space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-[#0B1012] overflow-hidden border border-[#293638]">
              <div
                className="h-full w-full origin-left bg-gradient-to-r from-[#22D3EE] via-[#34D399] to-[#E99A65] transition-transform duration-300 ease-out"
                style={{ transform: `scaleX(${currentStep / 4})` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span
                className={
                  activeValidation.valid ? 'text-[#34D399]' : 'text-[#FB7185]'
                }
              >
                {activeValidation.valid ? 'Step Validated' : 'Validation Required'} ·{' '}
                {activeValidation.summary}
              </span>
              <span className="text-[#A3B1AC]">{Math.round((currentStep / 4) * 100)}%</span>
            </div>
          </div>
        </div>

        {/* Animated Slide Viewport for Active Wizard Step */}
        <div className="overflow-hidden">
          <div
            key={currentStep}
            data-testid={`wizard-step-${currentStep}`}
            className={`tg-glass-panel rounded-2xl p-5 sm:p-7 space-y-6 ${
              slideDirection === 'next' ? 'tg-slide-next' : 'tg-slide-prev'
            }`}
          >
            {/* STEP 1: Tenant & Environment */}
            {currentStep === 1 && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#293638] pb-4">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                      1. Organization Workspace & Data Residency
                    </h3>
                    <p className="text-xs text-[#A3B1AC]">
                      Update the current workspace or provision a dedicated isolated tenant environment.
                    </p>
                  </div>

                  <div
                    className="inline-flex rounded-lg border border-[#293638] bg-[#0B1012] p-1 text-xs"
                    role="group"
                    aria-label="Workspace provisioning mode"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          mode: 'update',
                          organizationName: activeTenant.name,
                          organizationSlug: activeTenant.slug,
                        }))
                      }
                      className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                        config.mode === 'update'
                          ? 'bg-[#22D3EE] text-[#061014]'
                          : 'text-[#A3B1AC] hover:text-[#E9E7DF]'
                      }`}
                    >
                      Update Active
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          mode: 'create',
                          organizationName:
                            prev.organizationName === activeTenant.name
                              ? 'Northstar Production EU'
                              : prev.organizationName,
                          organizationSlug:
                            prev.organizationSlug === activeTenant.slug
                              ? 'northstar-prod-eu'
                              : prev.organizationSlug,
                        }))
                      }
                      className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                        config.mode === 'create'
                          ? 'bg-[#22D3EE] text-[#061014]'
                          : 'text-[#A3B1AC] hover:text-[#E9E7DF]'
                      }`}
                    >
                      Create New Tenant
                    </button>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-5">
                  <div className="tg-glass-subcard rounded-xl p-4">
                    <label
                      htmlFor="wiz-org-name"
                      className="block text-xs font-medium text-[#E9E7DF]"
                    >
                      Organization Display Name
                    </label>
                    <input
                      id="wiz-org-name"
                      type="text"
                      value={config.organizationName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfig((prev) => ({
                          ...prev,
                          organizationName: val,
                          organizationSlug: slugManuallyEdited
                            ? prev.organizationSlug
                            : slugifyOrganization(val),
                        }));
                      }}
                      placeholder="e.g. Northstar Industries Global"
                      className={`mt-2 w-full px-3.5 py-2.5 rounded-lg border bg-[#06090D] text-xs text-[#E9E7DF] focus:outline-none focus:ring-2 ${
                        step1Validation.fields.organizationName.valid
                          ? 'border-[#34D399]/50 focus:ring-[#22D3EE]/50'
                          : 'border-[#FB7185] focus:ring-[#FB7185]/40'
                      }`}
                    />
                    {renderFieldStatus(step1Validation.fields.organizationName)}
                  </div>

                  <div className="tg-glass-subcard rounded-xl p-4">
                    <label
                      htmlFor="wiz-org-slug"
                      className="block text-xs font-medium text-[#E9E7DF]"
                    >
                      Tenant Slug Identifier
                    </label>
                    <input
                      id="wiz-org-slug"
                      type="text"
                      value={config.organizationSlug}
                      onChange={(e) => {
                        setSlugManuallyEdited(true);
                        setConfig((prev) => ({
                          ...prev,
                          organizationSlug: e.target.value.toLowerCase(),
                        }));
                      }}
                      placeholder="northstar-prod"
                      className={`mt-2 w-full px-3.5 py-2.5 rounded-lg border bg-[#06090D] font-mono text-xs text-[#E9E7DF] focus:outline-none focus:ring-2 ${
                        step1Validation.fields.organizationSlug.valid
                          ? 'border-[#34D399]/50 focus:ring-[#22D3EE]/50'
                          : 'border-[#FB7185] focus:ring-[#FB7185]/40'
                      }`}
                    />
                    {renderFieldStatus(step1Validation.fields.organizationSlug)}
                  </div>

                  <div className="tg-glass-subcard rounded-xl p-4">
                    <label
                      htmlFor="wiz-primary-domain"
                      className="block text-xs font-medium text-[#E9E7DF]"
                    >
                      Primary Identity Federation Domain
                    </label>
                    <input
                      id="wiz-primary-domain"
                      type="text"
                      value={config.primaryDomain}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          primaryDomain: e.target.value,
                        }))
                      }
                      placeholder="auth.northstar.io"
                      className={`mt-2 w-full px-3.5 py-2.5 rounded-lg border bg-[#06090D] font-mono text-xs text-[#E9E7DF] focus:outline-none focus:ring-2 ${
                        step1Validation.fields.primaryDomain.valid
                          ? 'border-[#34D399]/50 focus:ring-[#22D3EE]/50'
                          : 'border-[#FB7185] focus:ring-[#FB7185]/40'
                      }`}
                    />
                    {renderFieldStatus(step1Validation.fields.primaryDomain)}
                  </div>

                  <div className="tg-glass-subcard rounded-xl p-4 space-y-3">
                    <div>
                      <label
                        htmlFor="wiz-region"
                        className="block text-xs font-medium text-[#E9E7DF]"
                      >
                        Control Plane Residency Region
                      </label>
                      <select
                        id="wiz-region"
                        value={config.region}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            region: e.target.value as DeploymentRegion,
                          }))
                        }
                        className="mt-2 w-full px-3 py-2.5 rounded-lg border border-[#293638] bg-[#06090D] text-xs text-[#E9E7DF]"
                      >
                        <option value="us-east-1">US East (Virginia · FIPS Enclave)</option>
                        <option value="eu-central-1">EU Central (Frankfurt · GDPR Strict)</option>
                        <option value="ap-southeast-1">Asia Pacific (Singapore · Low Latency)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Tier Selection Cards */}
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#E9E7DF]">
                    Security Assurance Plan Tier
                  </div>
                  <div className="grid sm:grid-cols-3 gap-3">
                    {PLAN_ORDER.map((planId) => {
                      const tier = PLAN_ENTITLEMENTS[planId];
                      const active = displayedPlan === planId;
                      const detail =
                        planId === 'foundation'
                          ? `Up to ${tier.maxIdentities.toLocaleString()} identities · ${tier.maxPathSpecRules} invariants · ${tier.maxTenants} workspace`
                          : planId === 'professional'
                            ? `Up to ${tier.maxIdentities.toLocaleString()} identities · Counterfactual Lab · AI Analyst`
                            : `Up to ${tier.maxIdentities.toLocaleString()} identities · Counterfactual Lab · AI Analyst · ${tier.maxRetentionDays}-day retention`;
                      return (
                        <button
                          key={planId}
                          type="button"
                          disabled={planLocked}
                          title={planLocked ? 'Cloud plan changes are managed through Billing & Plan.' : undefined}
                          onClick={() =>
                            setConfig((prev) => ({ ...prev, plan: planId }))
                          }
                          className={`text-left rounded-xl border p-3.5 transition-all disabled:cursor-not-allowed ${
                            active
                              ? 'border-[#22D3EE] bg-[#10242A]/90'
                              : 'border-[#293638] bg-[#0B1012]/60 hover:border-[#86C7CF]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-display font-semibold text-[#E9E7DF]">
                              {tier.label}
                            </span>
                            {active && (
                              <CheckCircle2 className="w-4 h-4 text-[#22D3EE]" />
                            )}
                          </div>
                          <div className="mt-1 text-[11px] text-[#A3B1AC]">
                            {detail}
                          </div>
                          <div className="mt-1 text-[10px] font-mono text-[#86C7CF]">
                            {tier.priceMonthlyCents === 0
                              ? 'Free'
                              : `${formatPlanUsd(tier.priceMonthlyCents)}/mo · ${tier.trialDays}-day trial`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {user && (
                    <div className="text-[11px] text-[#A3B1AC] rounded-lg border border-[#293638] bg-[#0B1012]/60 p-3">
                      {config.mode === 'create'
                        ? 'New cloud workspaces start on the Foundation plan. Upgrade the workspace from Billing & Plan after provisioning.'
                        : 'Cloud plan changes are managed from Billing & Plan; workspace settings below cannot alter the plan tier.'}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 2: Telemetry Sources */}
            {currentStep === 2 && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#293638] pb-4">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                      2. Select Identity, Cloud, AI & MCP Telemetry Connectors
                    </h3>
                    <p className="text-xs text-[#A3B1AC]">
                      Choose at least two telemetry streams including one root Identity Provider or Cloud IAM source.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label="Synchronization cadence"
                      value={config.syncCadence}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          syncCadence: e.target.value as SyncCadence,
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg border border-[#293638] bg-[#06090D] text-[#E9E7DF]"
                    >
                      <option value="5m">Sync every 5 min (Real-Time)</option>
                      <option value="15m">Sync every 15 min (Balanced)</option>
                      <option value="60m">Sync hourly (Low Footprint)</option>
                    </select>
                    <select
                      aria-label="Discovery depth scope"
                      value={config.scopeMode}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          scopeMode: e.target.value as DiscoveryScopeMode,
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg border border-[#293638] bg-[#06090D] text-[#E9E7DF]"
                    >
                      <option value="deep_graph_evidence">Deep Graph + Cryptographic Evidence</option>
                      <option value="read_only_metadata">Read-Only Metadata Projection</option>
                    </select>
                  </div>
                </div>

                {/* Live Validation Summary Banner for Step 2 */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="tg-glass-subcard rounded-xl px-4 py-2.5">
                    {renderFieldStatus(step2Validation.fields.connectorsCount)}
                  </div>
                  <div className="tg-glass-subcard rounded-xl px-4 py-2.5">
                    {renderFieldStatus(step2Validation.fields.categoryMix)}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {integrations.map((conn) => {
                    const selected = config.selectedConnectorIds.includes(conn.id);
                    return (
                      <button
                        key={conn.id}
                        type="button"
                        onClick={() => toggleConnector(conn.id)}
                        className={`text-left rounded-xl border p-4 transition-all ${
                          selected
                            ? 'border-[#22D3EE] bg-[#10242A]/80'
                            : 'border-[#293638] bg-[#0B1012]/60 hover:border-[#86C7CF]/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-[#86C7CF]">
                              {conn.category}
                            </div>
                            <div className="mt-0.5 text-xs font-display font-semibold text-[#E9E7DF] truncate">
                              {conn.name}
                            </div>
                          </div>
                          <span
                            className={`inline-flex items-center justify-center w-5 h-5 rounded border shrink-0 ${
                              selected
                                ? 'bg-[#22D3EE] border-[#22D3EE] text-[#061014]'
                                : 'border-[#293638] bg-[#06090D]'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono">
                          <span
                            className={
                              conn.status === 'degraded'
                                ? 'text-[#FBBF24]'
                                : 'text-[#34D399]'
                            }
                          >
                            {conn.status === 'degraded'
                              ? `Degraded (${conn.coveragePct}% · Auto-repairs on provision)`
                              : `Healthy (${conn.coveragePct}% coverage)`}
                          </span>
                          <span className="text-[#A3B1AC]">
                            {conn.recordsSynced} records
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 3: PathSpec & Guardrails */}
            {currentStep === 3 && (
              <div className="space-y-6">
                <div className="border-b border-[#293638] pb-4">
                  <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                    3. Guardrail Thresholds, Separation of Duties & Baseline PathSpecs
                  </h3>
                  <p className="text-xs text-[#A3B1AC]">
                    Calibrate traversal depth, risk escalation sensitivity, and starter CI/CD PathSpec invariants.
                  </p>
                </div>

                <div className="grid md:grid-cols-2 gap-5">
                  <div className="tg-glass-subcard rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="wiz-hop-depth" className="font-medium text-[#E9E7DF]">
                        Maximum Transitive Hop Depth
                      </label>
                      <span className="font-mono text-[#22D3EE] tabular-nums">
                        {config.maxHopDepth} hops
                      </span>
                    </div>
                    <input
                      id="wiz-hop-depth"
                      type="range"
                      min={2}
                      max={8}
                      value={config.maxHopDepth}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          maxHopDepth: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#22D3EE]"
                    />
                    {renderFieldStatus(step3Validation.fields.maxHopDepth)}
                  </div>

                  <div className="tg-glass-subcard rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="wiz-risk-threshold" className="font-medium text-[#E9E7DF]">
                        Risk Escalation Threshold
                      </label>
                      <span className="font-mono text-[#E99A65] tabular-nums">
                        {config.riskAlertThreshold} / 100
                      </span>
                    </div>
                    <input
                      id="wiz-risk-threshold"
                      type="range"
                      min={40}
                      max={95}
                      step={5}
                      value={config.riskAlertThreshold}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          riskAlertThreshold: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#E99A65]"
                    />
                    {renderFieldStatus(step3Validation.fields.riskAlertThreshold)}
                  </div>
                </div>

                {/* Hardening Switches */}
                <div className="grid sm:grid-cols-3 gap-3">
                  {[
                    {
                      key: 'enforceSeparationOfDuties' as const,
                      label: 'Enforce Separation of Duties',
                      desc: 'Requires CISO/Owner peer sign-off before simulated changes apply.',
                      Icon: Lock,
                      disabled: !activePlanEntitlements.remediationStudio,
                    },
                    {
                      key: 'autoFlagUnownedAgents' as const,
                      label: 'Flag Unowned AI & MCP Nodes',
                      desc: 'Automatically elevates orphaned AI sub-agents reaching crown assets.',
                      Icon: Shield,
                    },
                    {
                      key: 'aiEnabled' as const,
                      label: 'Enable AI Security Analyst',
                      desc: 'Allow read-only tool-grounded Gemini reasoning in this tenant.',
                      Icon: Sparkles,
                      disabled: !activePlanEntitlements.aiAnalyst,
                    },
                  ].map(({ key, label, desc, Icon, disabled }) => {
                    const enabled = config[key] && !disabled;
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={disabled}
                        title={disabled ? `Unavailable on the ${activePlanEntitlements.label} plan` : undefined}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        className={`text-left rounded-xl border p-4 transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                          enabled
                            ? 'border-[#34D399]/60 bg-[#0D1E22]/85'
                            : 'border-[#293638] bg-[#0B1012]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Icon
                            className={`w-4 h-4 ${
                              enabled ? 'text-[#34D399]' : 'text-[#A3B1AC]'
                            }`}
                          />
                          <span
                            className={`font-mono text-[10px] font-semibold ${
                              enabled ? 'text-[#34D399]' : 'text-[#A3B1AC]'
                            }`}
                          >
                            {enabled ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <div className="mt-2 text-xs font-semibold text-[#E9E7DF]">
                          {label}
                        </div>
                        <div className="mt-1 text-[11px] text-[#A3B1AC]">{desc}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Starter PathSpec Rules + Live YAML Preview */}
                <div className="grid lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#E9E7DF]">
                        Starter PathSpec Reachability Invariants
                      </span>
                      <span className="text-[11px] font-mono text-[#A3B1AC]">
                        {config.starterRuleTemplateIds.length} active
                      </span>
                    </div>
                    {STARTER_PATHSPEC_TEMPLATES.map((tpl) => {
                      const active = config.starterRuleTemplateIds.includes(tpl.id);
                      return (
                        <div
                          key={tpl.id}
                          className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 transition-colors ${
                            active
                              ? 'border-[#22D3EE]/70 bg-[#10242A]/75'
                              : 'border-[#293638] bg-[#0B1012]/60'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              toggleStarterTemplate(tpl.id);
                              setPreviewRuleTplId(tpl.id);
                            }}
                            className="text-left flex-1 min-w-0"
                          >
                            <div className="text-xs font-semibold text-[#E9E7DF]">
                              {tpl.name}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#A3B1AC]">
                              {tpl.summary}
                            </div>
                            <div className="mt-1 text-[10px] font-mono text-[#86C7CF]">
                              {tpl.subjectIdentity} → {tpl.targetResource} ({tpl.conditionType})
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStarterTemplate(tpl.id)}
                            aria-label={`Toggle ${tpl.name}`}
                            className={`px-2.5 py-1 rounded text-[11px] font-mono shrink-0 ${
                              active
                                ? 'bg-[#22D3EE] text-[#061014] font-semibold'
                                : 'border border-[#293638] text-[#A3B1AC]'
                            }`}
                          >
                            {active ? 'Selected' : 'Add'}
                          </button>
                        </div>
                      );
                    })}
                    {renderFieldStatus(step3Validation.fields.starterRules)}
                  </div>

                  <div className="lg:col-span-5 tg-glass-subcard rounded-xl p-4 flex flex-col">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[#22D3EE]">
                        <FileCode2 className="w-3.5 h-3.5" />
                        Generated PathSpec YAML
                      </span>
                      <span className="font-mono text-[10px] text-[#A3B1AC]">
                        {config.maxHopDepth}-hop bound
                      </span>
                    </div>
                    <pre className="flex-1 rounded-lg bg-[#06090D] border border-[#293638] p-3 font-mono text-[11px] text-[#BCE4D3] overflow-x-auto leading-relaxed">
                      {previewYaml}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 4: Review & Provision */}
            {currentStep === 4 && (
              <div className="space-y-6">
                <div className="border-b border-[#293638] pb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                      4. Configuration Review & Provisioning Commit
                    </h3>
                    <p className="text-xs text-[#A3B1AC]">
                      Confirm your tenant architecture, telemetry sources, and automated PathSpec policy baseline.
                    </p>
                  </div>
                  {renderFieldStatus(step4Validation.fields.readiness)}
                </div>

                {provisionComplete ? (
                  <div
                    data-testid="wizard-provisioned-banner"
                    className="rounded-2xl border border-[#34D399]/60 bg-[#0B1F1D]/85 p-6 space-y-4"
                  >
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-6 h-6 text-[#34D399] shrink-0" />
                      <div>
                        <h4 className="text-base font-display font-semibold text-[#E9E7DF]">
                          Workspace Provisioned & PathSpec Baseline Armed
                        </h4>
                        <p className="text-xs text-[#A3B1AC]">
                          {config.organizationName} ({config.region}) is live with{' '}
                          {config.selectedConnectorIds.length} active telemetry connectors and{' '}
                          {config.starterRuleTemplateIds.length} executable PathSpec rules.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => navigate('telemetry-3d')}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#38e0fa]"
                      >
                        <Activity className="w-4 h-4" />
                        Open 3D Spatial Telemetry Hub
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('pathspec')}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#E9E7DF] hover:border-[#22D3EE]"
                      >
                        Inspect PathSpec Studio
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid md:grid-cols-3 gap-4">
                    <div className="tg-glass-subcard rounded-xl p-4 space-y-2 text-xs">
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#22D3EE]">
                        <Cloud className="w-3.5 h-3.5" />
                        Tenant Identity
                      </div>
                      <div className="font-semibold text-[#E9E7DF]">
                        {config.organizationName}
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        Slug: {config.organizationSlug}
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        Domain: {config.primaryDomain}
                      </div>
                      <div className="font-mono text-[11px] text-[#E99A65] uppercase">
                        {displayedPlan} · {config.region}
                      </div>
                    </div>

                    <div className="tg-glass-subcard rounded-xl p-4 space-y-2 text-xs">
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#34D399]">
                        <Plug className="w-3.5 h-3.5" />
                        Telemetry Ingestion
                      </div>
                      <div className="font-semibold text-[#E9E7DF] tabular-nums">
                        {config.selectedConnectorIds.length} Connectors Armed
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        Cadence: Every {config.syncCadence}
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        Mode:{' '}
                        {config.scopeMode === 'deep_graph_evidence'
                          ? 'Deep Graph + Evidence'
                          : 'Metadata Only'}
                      </div>
                    </div>

                    <div className="tg-glass-subcard rounded-xl p-4 space-y-2 text-xs">
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#E99A65]">
                        <Shield className="w-3.5 h-3.5" />
                        PathSpec & Controls
                      </div>
                      <div className="font-semibold text-[#E9E7DF] tabular-nums">
                        {config.starterRuleTemplateIds.length} Starter Rules ·{' '}
                        {config.maxHopDepth}-Hop Limit
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        Alert Threshold: {config.riskAlertThreshold}/100
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        SoD Enforced:{' '}
                        {config.enforceSeparationOfDuties ? 'YES' : 'NO'} · AI Analyst:{' '}
                        {config.aiEnabled ? 'ON' : 'OFF'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Wizard Footer Navigation */}
            <div className="pt-4 border-t border-[#293638] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handlePrev}
                disabled={currentStep === 1}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF] disabled:opacity-40 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Previous Step
              </button>

              {currentStep < 4 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={!activeValidation.valid}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#38e0fa] disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  Continue to Step {currentStep + 1}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="space-y-2">
                  {!canProvision && (
                    <div className="rounded-lg border border-[#FB7185]/50 bg-[#FB7185]/10 px-3 py-2 text-[11px] text-[#FB7185]">
                      Provisioning requires the Integration Admin, CISO, or Owner persona. Switch the active operator in Administration or Remediation Studio to apply.
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleProvision}
                    disabled={!step4Validation.valid || provisioning || !canProvision}
                    title={!canProvision ? 'Insufficient role permission' : undefined}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    {!provisioning && <Rocket className="w-3.5 h-3.5" />}
                    {provisioning ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Provisioning Workspace…
                      </>
                    ) : provisionComplete ? (
                      'Re-Apply Configuration'
                    ) : (
                      'Provision Workspace'
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
