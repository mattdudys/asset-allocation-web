import { describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../demoPortfolio.ts';
import { buildPortfolio } from '../portfolio.ts';
import { getRequiredTickers } from '../requiredTickers.ts';
import { validatePortfolioConfig } from '../validation.ts';
import { DEMO_MOCK_PRICES } from '../../quotes/mockProvider.ts';

describe('snapshot, requiredTickers, and demoPortfolio', () => {
  it('test_requiredTickers_excludesUnheldSecondariesAndIncludesHeldOrPrimary', () => {
    const required = getRequiredTickers(DEMO_PORTFOLIO);

    // 7 primary [0] holdings + held secondary VTI = 8 required tickers.
    expect(required).toEqual(['SUB', 'VGIT', 'VIOV', 'VOO', 'VSS', 'VTEB', 'VTI', 'VYMI']);
  });

  it('test_demoPortfolio_isValidAndEveryRequiredTickerHasMockPrice', () => {
    expect(validatePortfolioConfig(DEMO_PORTFOLIO)).toEqual([]);
    for (const ticker of getRequiredTickers(DEMO_PORTFOLIO)) {
      expect(DEMO_MOCK_PRICES[ticker]).toBeGreaterThan(0);
    }
  });

  it('test_snapshot_reattachesUnheldSecondaryHoldingWithNullPrice', () => {
    const portfolio = buildPortfolio(DEMO_PORTFOLIO, DEMO_MOCK_PRICES);
    const snapshot = portfolio.snapshot(DEMO_PORTFOLIO);

    const equity = snapshot.root.children.find((c) => c.name === 'Equity');
    const usEquity = equity?.children.find((c) => c.name === 'US Equity');
    const smallCapValue = usEquity?.children.find((c) => c.name === 'US Small Cap Value');

    expect(smallCapValue?.holdings).toHaveLength(2);
    expect(smallCapValue?.holdings[0]?.ticker).toBe('VIOV');
    expect(smallCapValue?.holdings[0]?.isPrimaryBuyTarget).toBe(true);
    expect(smallCapValue?.holdings[1]?.ticker).toBe('IJS');
    expect(smallCapValue?.holdings[1]?.isPrimaryBuyTarget).toBe(false);
    expect(smallCapValue?.holdings[1]?.price).toBeNull();
    expect(smallCapValue?.holdings[1]?.value).toBe(0);
  });
});
