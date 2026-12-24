import { describe, expect, it } from 'vitest';
import { computeBuyPlan } from '../portfolio.ts';
import { roundCash } from '../rounding.ts';
import type { PortfolioConfig } from '../types.ts';

describe('computeBuyPlan', () => {
  it('test_computeBuyPlan_sortsLargestDollarAmountFirstThenTickerAsc', () => {
    const config: PortfolioConfig = {
      cashValue: 400,
      cashTarget: 0,
      holdings: { AAA: 0, BBB: 0, CCC: 0 },
      assetClasses: [
        { name: 'A', targetWeight: 0.25, holdings: ['AAA'] },
        { name: 'B', targetWeight: 0.25, holdings: ['BBB'] },
        { name: 'C', targetWeight: 0.5, holdings: ['CCC'] },
      ],
    };

    const result = computeBuyPlan(config, { AAA: 100, BBB: 100, CCC: 100 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // CCC gets 2 shares ($200); AAA and BBB tie at 1 share ($100) -> ticker ASC.
    expect(result.plan.orders.map((o) => o.ticker)).toEqual(['CCC', 'AAA', 'BBB']);
    expect(result.plan.totalEstimatedSpend).toBe(400);
    expect(result.plan.remainingCash).toBe(0);
    // Input config is never mutated.
    expect(config.cashValue).toBe(400);
    expect(config.holdings.CCC).toBe(0);
  });

  it('test_computeBuyPlan_returnsMissingPricesWhenRequiredTickerUnquoted', () => {
    const config: PortfolioConfig = {
      cashValue: 1000,
      cashTarget: 0,
      holdings: { VOO: 5 },
      assetClasses: [{ name: 'Equity', targetWeight: 1.0, holdings: ['VOO', 'VTI'] }],
    };

    const result = computeBuyPlan(config, {});

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('MISSING_PRICES');
    expect(result.missingTickers).toEqual(['VOO']);
  });

  it('test_computeBuyPlan_returnsZeroInvestibleValueWithoutThrowing', () => {
    const config: PortfolioConfig = {
      cashValue: 1000,
      cashTarget: 1000,
      holdings: { VOO: 0 },
      assetClasses: [{ name: 'Equity', targetWeight: 1.0, holdings: ['VOO'] }],
    };

    const result = computeBuyPlan(config, { VOO: 500 });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('ZERO_INVESTIBLE_VALUE');
  });

  it('test_computeBuyPlan_stopsAtIterationCapForMistypedTinyPrice', () => {
    const config: PortfolioConfig = {
      cashValue: 10_000,
      cashTarget: 0,
      holdings: { VOO: 0 },
      assetClasses: [{ name: 'Equity', targetWeight: 1.0, holdings: ['VOO'] }],
    };

    const result = computeBuyPlan(config, { VOO: 0.0001 });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('ITERATION_CAP_EXCEEDED');
    expect(result.offendingTicker).toBe('VOO');
  });

  it('test_computeBuyPlan_buysExactMultiplesDespiteFloatingPointDrift', () => {
    const singleTarget: PortfolioConfig = {
      cashValue: 300.03,
      cashTarget: 0,
      holdings: { VOO: 0 },
      assetClasses: [{ name: 'Equity', targetWeight: 1.0, holdings: ['VOO'] }],
    };

    const first = computeBuyPlan(singleTarget, { VOO: 100.01 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.plan.orders[0]?.shares).toBe(3);
    expect(first.plan.remainingCash).toBe(0);
    expect(first.plan.remainingExcessCash).toBe(0);

    const withCashTarget: PortfolioConfig = {
      cashValue: 1000.3,
      cashTarget: 900.2,
      holdings: { VOO: 0 },
      assetClasses: [{ name: 'Equity', targetWeight: 1.0, holdings: ['VOO'] }],
    };

    const second = computeBuyPlan(withCashTarget, { VOO: 100.1 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.plan.orders[0]?.shares).toBe(1);
    expect(second.plan.remainingCash).toBe(900.2);
    expect(second.plan.remainingExcessCash).toBe(0);
  });

  it('test_computeBuyPlan_keepsTotalSpendWithinCashAndMatchesAfterSnapshotForSubCentPrices', () => {
    const config: PortfolioConfig = {
      cashValue: 99.99,
      cashTarget: 0,
      holdings: { AAA: 0, BBB: 0, CCC: 0, DDD: 0 },
      assetClasses: [
        { name: 'A', targetWeight: 0.25, holdings: ['AAA'] },
        { name: 'B', targetWeight: 0.25, holdings: ['BBB'] },
        { name: 'C', targetWeight: 0.25, holdings: ['CCC'] },
        { name: 'D', targetWeight: 0.25, holdings: ['DDD'] },
      ],
    };

    const result = computeBuyPlan(config, {
      AAA: 24.995,
      BBB: 24.995,
      CCC: 24.995,
      DDD: 24.995,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.totalEstimatedSpend).toBe(99.98);
    expect(result.plan.totalEstimatedSpend).toBeLessThanOrEqual(result.plan.startingCash);
    expect(result.plan.remainingCash).toBe(0.01);
    expect(result.plan.remainingCash).toBe(roundCash(result.plan.afterSnapshot.cash));
  });
});
