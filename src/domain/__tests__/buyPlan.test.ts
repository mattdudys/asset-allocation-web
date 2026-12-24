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

  it('test_computeBuyPlan_buysLargeOneDollarMoneyMarketOrdersWithoutHittingCap', () => {
    const config: PortfolioConfig = {
      cashValue: 25_000,
      cashTarget: 0,
      holdings: { VUSXX: 0 },
      assetClasses: [{ name: 'Money Market', targetWeight: 1.0, holdings: ['VUSXX'] }],
    };

    const result = computeBuyPlan(config, { VUSXX: 1.0 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.orders).toHaveLength(1);
    expect(result.plan.orders[0]?.side).toBe('buy');
    expect(result.plan.orders[0]?.shares).toBe(25_000);
    expect(result.plan.totalEstimatedSpend).toBe(25_000);
    expect(result.plan.totalEstimatedSellProceeds).toBe(0);
    expect(result.plan.remainingCash).toBe(0);
  });

  it('test_computeBuyPlan_asymmetricRebalance_sellsOverweightVusxxAndBuysExactVtiOnDrop', () => {
    const config: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 300, VUSXX: 16_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };
    const prices = { VTI: 280, VUSXX: 1 };

    const buyOnly = computeBuyPlan(config, prices, { rebalance: false });
    expect(buyOnly.ok).toBe(true);
    if (buyOnly.ok) {
      expect(buyOnly.plan.orders).toEqual([]);
    }

    const rebal = computeBuyPlan(config, prices, { rebalance: true });
    expect(rebal.ok).toBe(true);
    if (!rebal.ok) return;
    expect(
      rebal.plan.orders.map((o) => ({ side: o.side, ticker: o.ticker, shares: o.shares })),
    ).toEqual([
      { side: 'sell', ticker: 'VUSXX', shares: 5_880 },
      { side: 'buy', ticker: 'VTI', shares: 21 },
    ]);
    expect(rebal.plan.orders[0]?.targetSharesAfter).toBe(10_120);
    expect(rebal.plan.orders[1]?.targetSharesAfter).toBe(321);
    expect(rebal.plan.totalEstimatedSellProceeds).toBe(5_880);
    expect(rebal.plan.totalEstimatedSpend).toBe(5_880);
    expect(rebal.plan.remainingCash).toBe(0);
  });

  it('test_computeBuyPlan_asymmetricRebalance_neverSellsNonSellableEquitiesOnRally', () => {
    const base: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 470, VUSXX: 6_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };
    const prices = { VTI: 200, VUSXX: 1 };

    const noCash = computeBuyPlan(base, prices, { rebalance: true });
    expect(noCash.ok).toBe(true);
    if (noCash.ok) {
      expect(noCash.plan.orders).toEqual([]);
      expect(noCash.plan.totalEstimatedSellProceeds).toBe(0);
    }

    const withCash = computeBuyPlan({ ...base, cashValue: 1_000 }, prices, { rebalance: true });
    expect(withCash.ok).toBe(true);
    if (!withCash.ok) return;
    expect(
      withCash.plan.orders.map((o) => ({ side: o.side, ticker: o.ticker, shares: o.shares })),
    ).toEqual([{ side: 'buy', ticker: 'VUSXX', shares: 1_000 }]);
    expect(withCash.plan.totalEstimatedSellProceeds).toBe(0);
  });

  it('test_computeBuyPlan_asymmetricRebalance_netsIncomingCashBeforeSelling', () => {
    const config: PortfolioConfig = {
      cashValue: 40_000,
      cashTarget: 0,
      holdings: { VTI: 430, VUSXX: 14_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };

    const result = computeBuyPlan(config, { VTI: 200, VUSXX: 1 }, { rebalance: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.orders.map((o) => ({ side: o.side, ticker: o.ticker, shares: o.shares })),
    ).toEqual([{ side: 'buy', ticker: 'VTI', shares: 200 }]);
    expect(result.plan.totalEstimatedSellProceeds).toBe(0);
    expect(result.plan.remainingCash).toBe(0);
  });

  it('test_computeBuyPlan_asymmetricRebalance_trimsSellsWhenCombiningWithExcessCashAndTarget', () => {
    const config: PortfolioConfig = {
      cashValue: 500,
      cashTarget: 200,
      holdings: { VTI: 300, VUSXX: 16_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };

    const result = computeBuyPlan(config, { VTI: 280, VUSXX: 1 }, { rebalance: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Investible = 100,300 -> target VUSXX = 10,030 -> tentative sell 5,970 -> buys 22 VTI ($6,160) -> needs 5,860 from sells.
    expect(
      result.plan.orders.map((o) => ({ side: o.side, ticker: o.ticker, shares: o.shares })),
    ).toEqual([
      { side: 'sell', ticker: 'VUSXX', shares: 5_860 },
      { side: 'buy', ticker: 'VTI', shares: 22 },
    ]);
    expect(result.plan.remainingCash).toBe(200);
    expect(result.plan.remainingExcessCash).toBe(0);
  });

  it('test_computeBuyPlan_asymmetricRebalance_doesNotSellToBuyOverweightNonSellableSibling', () => {
    const config: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 453, VXUS: 89, VUSXX: 10_200 },
      assetClasses: [
        {
          name: 'Equity',
          assetClasses: [
            { name: 'US', targetWeight: 0.45, holdings: ['VTI'] },
            { name: 'Intl', targetWeight: 0.45, holdings: ['VXUS'] },
          ],
        },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };

    const result = computeBuyPlan(config, { VTI: 100, VXUS: 500, VUSXX: 1 }, { rebalance: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.orders).toEqual([]);
    expect(result.plan.totalEstimatedSellProceeds).toBe(0);
  });

  it('test_computeBuyPlan_asymmetricRebalance_sellsSecondaryBeforePrimaryAndPreservesFractionalShares', () => {
    const config: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 420, VUSXX: 12_000.67, SGOV: 40 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        {
          name: 'Cash Equivalent',
          targetWeight: 0.1,
          holdings: ['VUSXX', 'SGOV'],
          allowSell: true,
        },
      ],
    };

    const result = computeBuyPlan(config, { VTI: 200, VUSXX: 1, SGOV: 100 }, { rebalance: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.orders.map((o) => ({
        side: o.side,
        ticker: o.ticker,
        shares: o.shares,
        after: o.targetSharesAfter,
      })),
    ).toEqual([
      { side: 'sell', ticker: 'SGOV', shares: 40, after: 0 },
      { side: 'sell', ticker: 'VUSXX', shares: 2_000, after: 10_000.67 },
      { side: 'buy', ticker: 'VTI', shares: 30, after: 450 },
    ]);
    expect(result.plan.remainingCash).toBe(0);
  });

  it('test_computeBuyPlan_symmetricRebalance_sellsOverweightEquityAndBuysBonds', () => {
    const config: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 70, BND: 30 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.6, holdings: ['VTI'], allowSell: true },
        { name: 'Bonds', targetWeight: 0.4, holdings: ['BND'], allowSell: true },
      ],
    };

    const result = computeBuyPlan(config, { VTI: 100, BND: 100 }, { rebalance: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.orders.map((o) => ({ side: o.side, ticker: o.ticker, shares: o.shares })),
    ).toEqual([
      { side: 'sell', ticker: 'VTI', shares: 10 },
      { side: 'buy', ticker: 'BND', shares: 10 },
    ]);
    expect(result.plan.remainingCash).toBe(0);
  });
});
