import type { PortfolioConfig } from './types.ts';

/**
 * Synthetic ETF-only demo portfolio modeled on public data/portfolio_config.yaml
 * (replaces mutual funds FNILX/FISVX with ETFs VTI/IJS).
 * 12 referenced tickers, 8 held, 8 required quotes.
 * With mock prices and $10,000 cash / $2,000 target ($8,000 excess),
 * exact parity produces a 4-ticker buy plan (VTEB, VYMI, VSS, VIOV).
 */
export const DEMO_PORTFOLIO: PortfolioConfig = {
  cashValue: 10000.0,
  cashTarget: 2000.0,
  holdings: {
    VOO: 50,
    VIOV: 300,
    VTI: 3,
    VYMI: 125,
    VSS: 90,
    VGIT: 157,
    SUB: 234,
    VTEB: 317,
  },
  assetClasses: [
    {
      name: 'Equity',
      assetClasses: [
        {
          name: 'US Equity',
          assetClasses: [
            {
              name: 'US Large Cap Blend',
              targetWeight: 0.21,
              holdings: ['VOO', 'VTI'],
            },
            {
              name: 'US Small Cap Value',
              targetWeight: 0.21,
              holdings: ['VIOV', 'IJS'],
            },
          ],
        },
        {
          name: 'International Equity',
          assetClasses: [
            {
              name: 'International Large Cap Blend',
              targetWeight: 0.09,
              holdings: ['VYMI', 'EFV'],
            },
            {
              name: 'International Small Cap Value',
              targetWeight: 0.09,
              holdings: ['VSS', 'FNDC'],
            },
          ],
        },
      ],
    },
    {
      name: 'Fixed Income',
      assetClasses: [
        {
          name: 'Intermediate-Term Bonds',
          targetWeight: 0.06,
          holdings: ['VGIT', 'BND'],
        },
        {
          name: 'Tax-Free Short-Term Bonds',
          targetWeight: 0.16,
          holdings: ['SUB'],
        },
        {
          name: 'Tax-Free Intermediate-Term Bonds',
          targetWeight: 0.18,
          holdings: ['VTEB'],
        },
      ],
    },
  ],
};
