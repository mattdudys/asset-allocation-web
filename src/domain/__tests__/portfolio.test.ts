import { describe, expect, it } from 'vitest';
import { LeafAssetClass } from '../assetClass.ts';
import { Holding } from '../holding.ts';
import { Portfolio, computeBuyPlan } from '../portfolio.ts';
import { flattenAssetClassSnapshots } from '../snapshot.ts';
import { parsePortfolioYaml } from '../yaml.ts';
import golden from './fixtures/golden-parity.json';

describe('Portfolio and golden Python parity', () => {
  it('test_portfolio_rejectsEmptyChildrenInvalidWeightSumAndNegativeCash', () => {
    const validLeaf = new LeafAssetClass('US', 1.0, [new Holding('VTI', 1, 100)]);
    expect(() => new Portfolio({ children: [] })).toThrow(
      'Portfolio must have at least one asset class or category',
    );
    expect(
      () =>
        new Portfolio({
          children: [new LeafAssetClass('US', 0.4, [new Holding('VTI', 1, 100)])],
        }),
    ).toThrow('Sum of target weights must be 1.0');
    expect(
      () =>
        new Portfolio({
          cashValue: -1,
          children: [validLeaf],
        }),
    ).toThrow('cashValue must be non-negative and finite');
    expect(
      () =>
        new Portfolio({
          cashValue: 100,
          cashTarget: -5,
          children: [validLeaf],
        }),
    ).toThrow('cashTarget must be null or non-negative and finite');
  });

  it('test_portfolio_rejectsDuplicateTickersAcrossLeaves_tsHardening', () => {
    expect(
      () =>
        new Portfolio({
          children: [
            new LeafAssetClass('A', 0.5, [new Holding('VTI', 1, 100)]),
            new LeafAssetClass('B', 0.5, [new Holding('VTI', 2, 100)]),
          ],
        }),
    ).toThrow('Duplicate ticker in portfolio: VTI');
  });

  it('test_portfolio_excessCash_handlesAboveBelowAndNullTarget', () => {
    const leaf = () => new LeafAssetClass('US', 1.0, [new Holding('VTI', 10, 100)]);

    const above = new Portfolio({ cashValue: 1000, cashTarget: 500, children: [leaf()] });
    expect(above.excessCash).toBe(500);
    expect(above.investibleValue).toBe(1500);

    const below = new Portfolio({ cashValue: 300, cashTarget: 500, children: [leaf()] });
    expect(below.excessCash).toBe(0);

    const noTarget = new Portfolio({ cashValue: 1000, cashTarget: null, children: [leaf()] });
    expect(noTarget.excessCash).toBe(1000);
  });

  it('test_portfolio_investExcessCash_conservesTotalValue', () => {
    const portfolio = new Portfolio({
      cashValue: 1000,
      cashTarget: 500,
      children: [new LeafAssetClass('US', 1.0, [new Holding('VTI', 10, 100)])],
    });

    const txs = portfolio.investExcessCash();

    expect(txs).toHaveLength(5);
    expect(portfolio.cashValue).toBe(500);
    expect(portfolio.investments.value).toBe(1500);
    expect(portfolio.value).toBe(2000);
    expect(portfolio.holding('VTI')?.shares).toBe(15);
  });

  it('test_computeBuyPlan_matchesGoldenPythonFixtureExactly', () => {
    const parsed = parsePortfolioYaml(golden.yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const config = { ...parsed.config, cashValue: golden.cashOverride };
    const result = computeBuyPlan(config, golden.prices);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { plan } = result;
    expect(plan.beforeSnapshot.value).toBeCloseTo(golden.expected.before_value, 2);
    expect(plan.beforeSnapshot.investibleValue).toBeCloseTo(golden.expected.before_investible, 2);
    expect(plan.beforeSnapshot.excessCash).toBeCloseTo(golden.expected.before_excess, 2);
    expect(plan.remainingCash).toBeCloseTo(golden.expected.after_cash, 2);
    expect(plan.remainingExcessCash).toBeCloseTo(golden.expected.after_excess, 2);

    expect(
      plan.orders.map((o) => ({
        ticker: o.ticker,
        shares: o.shares,
        price: o.unitPrice,
        amount: o.estimatedAmount,
      })),
    ).toEqual(golden.expected.grouped);

    const flatAfter = flattenAssetClassSnapshots(plan.afterSnapshot.root);
    expect(flatAfter).toHaveLength(golden.expected.after_asset_classes.length);

    golden.expected.after_asset_classes.forEach((expectedAc, idx) => {
      const actualAc = flatAfter[idx];
      expect(actualAc).toBeDefined();
      if (!actualAc) return;
      expect(actualAc.name).toBe(expectedAc.name);
      expect(actualAc.value).toBeCloseTo(expectedAc.value, 2);
      expect(actualAc.actualWeight).toBeCloseTo(expectedAc.actual_weight, 5);
      expect(actualAc.underweight).toBe(expectedAc.underweight);
      expect(actualAc.overweight).toBe(expectedAc.overweight);
    });
  });
});
