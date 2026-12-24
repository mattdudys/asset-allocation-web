import { getRequiredTickers } from '../domain/requiredTickers.ts';
import type { PortfolioConfig } from '../domain/types.ts';
import type { ManualPrice, Quote } from './types.ts';

export const QUOTE_STALE_MS = 15 * 60_000;
export const MANUAL_PRICE_HINT_MS = 7 * 24 * 60 * 60_000;
export const MARKET_CLOSED_AGE_MS = 2 * 60 * 60_000;

export interface EffectivePricesResult {
  readonly prices: Record<string, number>;
  readonly sources: Record<string, 'finnhub' | 'mock' | 'manual'>;
  readonly missingRequiredTickers: string[];
  readonly staleTickers: string[];
  readonly oldestFetchedAt: number | null;
  readonly oldestMarketTimestamp: number | null;
  readonly staleManualTickers: string[];
}

export function resolveEffectivePrices(
  config: PortfolioConfig,
  quotes: Record<string, Quote>,
  manualPrices: Record<string, ManualPrice>,
  activeProvider: 'finnhub' | 'mock',
  now = Date.now(),
): EffectivePricesResult {
  const required = getRequiredTickers(config);
  const prices: Record<string, number> = {};
  const sources: Record<string, 'finnhub' | 'mock' | 'manual'> = {};
  const missingRequiredTickers: string[] = [];
  const staleTickers: string[] = [];
  const staleManualTickers: string[] = [];

  let oldestFetchedAt: number | null = null;
  let oldestMarketTimestamp: number | null = null;

  for (const ticker of required) {
    const manual = manualPrices[ticker];
    if (manual && Number.isFinite(manual.price) && manual.price > 0) {
      prices[ticker] = manual.price;
      sources[ticker] = 'manual';
      if (!manual.fixed && now - manual.updatedAt > MANUAL_PRICE_HINT_MS) {
        staleManualTickers.push(ticker);
      }
      continue;
    }

    const quote = quotes[ticker];
    // Ignore quotes from a different provider so mock prices never contaminate live mode.
    if (
      quote &&
      quote.source === activeProvider &&
      Number.isFinite(quote.price) &&
      quote.price > 0
    ) {
      prices[ticker] = quote.price;
      sources[ticker] = quote.source;
      if (oldestFetchedAt === null || quote.fetchedAt < oldestFetchedAt) {
        oldestFetchedAt = quote.fetchedAt;
      }
      if (quote.marketTimestamp !== undefined) {
        if (oldestMarketTimestamp === null || quote.marketTimestamp < oldestMarketTimestamp) {
          oldestMarketTimestamp = quote.marketTimestamp;
        }
      }
      if (activeProvider === 'finnhub' && now - quote.fetchedAt > QUOTE_STALE_MS) {
        staleTickers.push(ticker);
      }
      continue;
    }

    missingRequiredTickers.push(ticker);
  }

  return {
    prices,
    sources,
    missingRequiredTickers,
    staleTickers,
    oldestFetchedAt,
    oldestMarketTimestamp,
    staleManualTickers,
  };
}
