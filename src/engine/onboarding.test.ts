import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOnboardingChecklist,
  computeOnboardingProgress,
  GUIDED_TOUR_STAGES,
  ONBOARDING_ROLE_PROFILES,
  STARTER_PLAYBOOKS,
  validateTeamInviteEmail,
} from './onboarding';
import { SEED_INTEGRATIONS, SEED_REMEDIATIONS } from './seed';

test('onboarding catalog exposes 5 role personas, 7 tour stages, and 4 starter playbooks', () => {
  assert.equal(ONBOARDING_ROLE_PROFILES.length, 5);
  assert.equal(GUIDED_TOUR_STAGES.length, 7);
  assert.equal(STARTER_PLAYBOOKS.length, 4);
});

test('validateTeamInviteEmail validates corporate emails strictly', () => {
  assert.equal(validateTeamInviteEmail('').valid, false);
  assert.equal(validateTeamInviteEmail('not-an-email').valid, false);
  assert.equal(validateTeamInviteEmail('alex.rivera@northstar.io').valid, true);
  assert.equal(validateTeamInviteEmail('a@b..com').valid, false);
  assert.equal(validateTeamInviteEmail('a@-b.com').valid, false);
  assert.equal(validateTeamInviteEmail('a@b-.com').valid, false);
  assert.equal(validateTeamInviteEmail('.a@b.com').valid, false);
  assert.equal(validateTeamInviteEmail('a..b@c.com').valid, false);
  assert.equal(validateTeamInviteEmail('a@b.c').valid, false);
  assert.equal(validateTeamInviteEmail(`${'a'.repeat(65)}@b.com`).valid, false);
  assert.equal(validateTeamInviteEmail('a@b.com').valid, true);
});

test('computeOnboardingProgress nextStep honors explicit step order', () => {
  const steps = [
    { ...buildOnboardingChecklist({
      appliedWizardConfig: null,
      visitedPages: [],
      integrations: SEED_INTEGRATIONS,
      mitigatedEdgeIds: [],
      executionHistory: [],
      remediations: SEED_REMEDIATIONS,
      manualCompletedIds: [],
      alertRulesCount: 3,
      snapshotsCount: 1,
      teamInvitesCount: 0,
    })[0], order: 2, id: 'second', completed: false },
    { ...buildOnboardingChecklist({
      appliedWizardConfig: null,
      visitedPages: [],
      integrations: SEED_INTEGRATIONS,
      mitigatedEdgeIds: [],
      executionHistory: [],
      remediations: SEED_REMEDIATIONS,
      manualCompletedIds: [],
      alertRulesCount: 3,
      snapshotsCount: 1,
      teamInvitesCount: 0,
    })[1], order: 1, id: 'first', completed: false },
  ];
  assert.equal(computeOnboardingProgress(steps).nextStep?.id, 'first');
});

test('buildOnboardingChecklist auto-detects progress and advances milestoneTier', () => {
  const baselineSteps = buildOnboardingChecklist({
    appliedWizardConfig: null,
    visitedPages: [],
    integrations: SEED_INTEGRATIONS,
    mitigatedEdgeIds: [],
    executionHistory: [],
    remediations: SEED_REMEDIATIONS,
    manualCompletedIds: [],
    alertRulesCount: 3,
    snapshotsCount: 1,
    teamInvitesCount: 0,
  });

  const baselineProgress = computeOnboardingProgress(baselineSteps);
  assert.equal(baselineProgress.totalCount, 10);
  assert.equal(baselineProgress.completedCount, 0);
  assert.equal(baselineProgress.milestoneTier, 'Starter');

  // Simulate wizard done, 3D + thread-map visited, slack fixed, cut simulated, snapshot captured
  const connectedIntegrations = SEED_INTEGRATIONS.map((c) => ({
    ...c,
    status: 'connected' as const,
  }));
  const midSteps = buildOnboardingChecklist({
    appliedWizardConfig: {
      mode: 'update',
      organizationName: 'Northstar',
      organizationSlug: 'northstar',
      primaryDomain: 'northstar.io',
      plan: 'enterprise',
      region: 'us-east-1',
      selectedConnectorIds: ['conn-okta', 'conn-aws'],
      syncCadence: '15m',
      scopeMode: 'deep_graph_evidence',
      maxHopDepth: 5,
      riskAlertThreshold: 75,
      retentionDays: 365,
      aiEnabled: true,
      enforceSeparationOfDuties: true,
      autoFlagUnownedAgents: true,
      starterRuleTemplateIds: ['wiz-deny-ai-prod-records'],
    },
    visitedPages: ['telemetry-3d', 'thread-map', 'evidence'],
    integrations: connectedIntegrations,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
    executionHistory: Array.from({ length: 6 }, () => ({ outcome: 'PASS' })) as never,
    remediations: SEED_REMEDIATIONS.map((r, idx) =>
      idx === 0 ? { ...r, status: 'verified' as const } : r,
    ),
    manualCompletedIds: [],
    alertRulesCount: 4,
    snapshotsCount: 2,
    teamInvitesCount: 1,
  });

  const fullProgress = computeOnboardingProgress(midSteps);
  assert.equal(fullProgress.completedCount, 10);
  assert.equal(fullProgress.percentComplete, 100);
  assert.equal(fullProgress.milestoneTier, 'Zero-Trust Certified');
});

test('edge cases: nullish invite email, checklist params, and progress steps stay safe', () => {
  const nullEmail = validateTeamInviteEmail(null as unknown as string);
  assert.equal(nullEmail.valid, false);
  assert.equal(typeof nullEmail.error, 'string');

  const nullSteps = buildOnboardingChecklist(null as unknown as Parameters<typeof buildOnboardingChecklist>[0]);
  assert.equal(nullSteps.length, 10);
  assert.equal(nullSteps.filter((s) => s.completed).length, 0);

  const nullProgress = computeOnboardingProgress(null as unknown as Parameters<typeof computeOnboardingProgress>[0]);
  assert.equal(nullProgress.totalCount, 0);
  assert.equal(nullProgress.milestoneTier, 'Starter');
});
