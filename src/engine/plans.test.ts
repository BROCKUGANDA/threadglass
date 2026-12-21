import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NEW_TENANT_PLAN,
  PLAN_ENTITLEMENTS,
  getPlanEntitlements,
  isTenantPlan,
} from './plans';

test('plan catalog defaults unknown values to Foundation and is monotonic', () => {
  assert.equal(DEFAULT_NEW_TENANT_PLAN, 'foundation');
  assert.equal(getPlanEntitlements('unknown').id, 'foundation');
  assert.equal(getPlanEntitlements('enterprise').id, 'enterprise');
  assert.equal(isTenantPlan('professional'), true);
  assert.equal(isTenantPlan('free'), false);
  assert.equal(PLAN_ENTITLEMENTS.foundation.aiAnalyst, false);
  assert.equal(PLAN_ENTITLEMENTS.professional.aiAnalyst, true);
  assert.ok(PLAN_ENTITLEMENTS.enterprise.maxIdentities >= PLAN_ENTITLEMENTS.professional.maxIdentities);
  assert.ok(PLAN_ENTITLEMENTS.enterprise.maxMembers >= PLAN_ENTITLEMENTS.foundation.maxMembers);
  assert.equal(PLAN_ENTITLEMENTS.foundation.counterfactualLab, false);
  assert.equal(PLAN_ENTITLEMENTS.foundation.remediationStudio, false);
  assert.equal(PLAN_ENTITLEMENTS.foundation.evidenceVault, false);
  assert.equal(PLAN_ENTITLEMENTS.foundation.multiWorkspaceCloud, false);
  assert.equal(PLAN_ENTITLEMENTS.professional.counterfactualLab, true);
  assert.equal(PLAN_ENTITLEMENTS.professional.remediationStudio, true);
  assert.equal(PLAN_ENTITLEMENTS.professional.evidenceVault, true);
  assert.equal(PLAN_ENTITLEMENTS.enterprise.maxRetentionDays, 730);
  assert.equal(PLAN_ENTITLEMENTS.professional.maxRetentionDays, 365);
  assert.equal(PLAN_ENTITLEMENTS.professional.priceMonthlyCents, 49900);
  assert.equal(PLAN_ENTITLEMENTS.enterprise.priceAnnualCents, 2499000);
  assert.ok(PLAN_ENTITLEMENTS.professional.features.some((feature) => feature.includes('AI Security Analyst')));
  assert.ok(PLAN_ENTITLEMENTS.foundation.features.some((feature) => feature.includes('1 workspace')));
});
