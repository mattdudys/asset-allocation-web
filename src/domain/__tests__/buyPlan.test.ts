import { describe, expect, it } from 'vitest';
import { computeBuyPlan } from '../portfolio.ts';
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
});
