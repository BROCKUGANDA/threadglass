import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPathSpecYamlFromTemplate,
  computeWizardReadinessScore,
  createInitialWizardState,
  slugifyOrganization,
  validateWizardStep,
} from './wizard';
import { NORTHSTAR_WORKSPACE, SEED_INTEGRATIONS } from './seed';
import { parseAndValidatePathSpecYaml } from './pathspec';

test('slugifyOrganization produces clean DNS-safe slug', () => {
  assert.equal(slugifyOrganization('Northstar Global AI Labs!'), 'northstar-global-ai-labs');
  assert.equal(slugifyOrganization('  ACME Corp 2026  '), 'acme-corp-2026');
});

test('validateWizardStep 1 validates name, slug, and domain strictly', () => {
  const base = createInitialWizardState(NORTHSTAR_WORKSPACE, SEED_INTEGRATIONS);
  assert.equal(validateWizardStep(1, base, SEED_INTEGRATIONS).valid, true);

  const invalid = {
    ...base,
    organizationName: 'A',
    organizationSlug: 'Invalid Slug!',
    primaryDomain: 'not-a-domain',
  };
  const res = validateWizardStep(1, invalid, SEED_INTEGRATIONS);
  assert.equal(res.valid, false);
  assert.equal(res.fields.organizationName.valid, false);
  assert.equal(res.fields.organizationSlug.valid, false);
  assert.equal(res.fields.primaryDomain.valid, false);
});

test('validateWizardStep 2 enforces >= 2 connectors and Identity/Cloud anchor', () => {
  const base = createInitialWizardState(NORTHSTAR_WORKSPACE, SEED_INTEGRATIONS);
  assert.equal(validateWizardStep(2, base, SEED_INTEGRATIONS).valid, true);

  const tooFew = { ...base, selectedConnectorIds: [SEED_INTEGRATIONS[0].id] };
  assert.equal(validateWizardStep(2, tooFew, SEED_INTEGRATIONS).valid, false);

  const noRootAnchor = {
    ...base,
    selectedConnectorIds: ['conn-slack-legacy', 'conn-datadog'],
  };
  const anchorCheck = validateWizardStep(2, noRootAnchor, SEED_INTEGRATIONS);
  assert.equal(anchorCheck.valid, false);
  assert.equal(anchorCheck.fields.categoryMix.valid, false);
});

test('validateWizardStep 3 validates hop bounds, threshold, and starter rules', () => {
  const base = createInitialWizardState(NORTHSTAR_WORKSPACE, SEED_INTEGRATIONS);
  assert.equal(validateWizardStep(3, base, SEED_INTEGRATIONS).valid, true);

  const badThreshold = { ...base, riskAlertThreshold: 120, starterRuleTemplateIds: [] };
  const res = validateWizardStep(3, badThreshold, SEED_INTEGRATIONS);
  assert.equal(res.valid, false);
  assert.equal(res.fields.riskAlertThreshold.valid, false);
  assert.equal(res.fields.starterRules.valid, false);
});

test('buildPathSpecYamlFromTemplate produces valid PathSpec YAML accepted by parser', () => {
  const yaml = buildPathSpecYamlFromTemplate('tpl-ai-prod-db', 6);
  assert.ok(yaml);
  const parsed = parseAndValidatePathSpecYaml(yaml!);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.rule?.condition.maximum_hops, 6);
  assert.equal(parsed.rule?.subject.identity, 'nexus-reporting-agent');
});

test('computeWizardReadinessScore reaches 100 for maximally hardened profile', () => {
  const base = createInitialWizardState(NORTHSTAR_WORKSPACE, SEED_INTEGRATIONS);
  const hardened = {
    ...base,
    selectedConnectorIds: SEED_INTEGRATIONS.slice(0, 6).map((c) => c.id),
    enforceSeparationOfDuties: true,
    autoFlagUnownedAgents: true,
    aiEnabled: true,
  };
  assert.equal(computeWizardReadinessScore(hardened, SEED_INTEGRATIONS), 100);
});
