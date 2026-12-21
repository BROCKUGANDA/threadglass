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
});
