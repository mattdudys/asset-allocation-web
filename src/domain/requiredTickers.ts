import { isCompositeConfig, type AssetClassConfig, type PortfolioConfig } from './types.ts';

/**
 * Returns sorted unique tickers required for buy-only valuation and execution:
 * - holdings[0] of every leaf (always needed because buying only targets position [0])
 * - any ticker with shares > 0 (needed to compute total asset class value)
 */
export function getRequiredTickers(config: PortfolioConfig): string[] {
  const required = new Set<string>();

  const walk = (nodes: AssetClassConfig[]) => {
    for (const node of nodes) {
      if (isCompositeConfig(node)) {
        walk(node.assetClasses);
      } else {
        const primary = node.holdings[0];
        if (primary) {
          required.add(primary.trim().toUpperCase());
        }
        for (const rawTicker of node.holdings) {
          const ticker = rawTicker.trim().toUpperCase();
          if ((config.holdings[ticker] ?? 0) > 0) {
            required.add(ticker);
          }
        }
      }
    }
  };

  walk(config.assetClasses);
  return Array.from(required).sort();
}
