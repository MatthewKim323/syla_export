import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANS, limitsFor, realisticCost, tierCost } from './plans';

test('tiers define non-negative spend caps and query caps', () => {
  for (const tier of Object.keys(PLANS) as Array<keyof typeof PLANS>) {
    const limits = limitsFor(tier as any);
    assert(typeof limits.monthlySpendCapUsd === 'number' && limits.monthlySpendCapUsd >= 0, `${tier} monthlySpendCapUsd`);
    assert(typeof limits.monthlyQueryCapUsd === 'number' && limits.monthlyQueryCapUsd >= 0, `${tier} monthlyQueryCapUsd`);
    // The overall monthly spend cap should at least cover the query-only cap.
    assert(limits.monthlySpendCapUsd >= limits.monthlyQueryCapUsd, `${tier} spend cap >= query cap`);
  }
});

test('realisticCost preserves plan query cap as spendCeilingUsd', () => {
  const tiers = Object.keys(PLANS) as Array<keyof typeof PLANS>;
  for (const tier of tiers) {
    const limits = limitsFor(tier as any);
    const real = realisticCost(tier as any);
    assert.strictEqual(real.spendCeilingUsd, limits.monthlyQueryCapUsd, `${tier} realistic spendCeilingUsd matches plan`);
  }
});

test('tierCost returns finite numeric values for pro', () => {
  const pro = tierCost('pro');
  assert(Number.isFinite(pro.ingestUsd), 'pro.ingestUsd finite');
  assert(Number.isFinite(pro.worstCaseMonthlyUsd), 'pro.worstCaseMonthlyUsd finite');
  assert(Number.isFinite(pro.holdingUsdPerMonth), 'pro.holdingUsdPerMonth finite');
});
