import type { Quote, QuoteFetchResult, QuoteProvider } from './types.ts';

export const DEMO_MOCK_PRICES: Record<string, number> = {
  VOO: 542.3,
  VIOV: 94.15,
  VTI: 285.5,
  VYMI: 76.8,
  VSS: 122.45,
  VGIT: 58.6,
  SUB: 105.2,
  VTEB: 49.95,
  IJS: 110.2,
  EFV: 57.4,
  FNDC: 39.2,
  BND: 72.5,
};

function hashPriceForTicker(ticker: string): number {
  let hash = 2166136261;
  for (let i = 0; i < ticker.length; i += 1) {
    hash ^= ticker.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) / 0xffffffff;
  return Math.round((50 + normalized * 200) * 100) / 100;
}

export class MockQuoteProvider implements QuoteProvider {
  readonly id = 'mock' as const;
  private readonly delayMs: number;

  constructor(options?: { delayMs?: number }) {
    this.delayMs = options?.delayMs ?? 0;
  }

  async fetchQuotes(
    tickers: string[],
    _apiKey?: string,
    signal?: AbortSignal,
  ): Promise<QuoteFetchResult> {
    if (this.delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error('Cancelled'));
          return;
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, this.delayMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new Error('Cancelled'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    }

    const now = Date.now();
    const quotes: Record<string, Quote> = {};
    for (const rawTicker of tickers) {
      const ticker = rawTicker.trim().toUpperCase();
      if (!ticker) continue;
      quotes[ticker] = {
        ticker,
        price: DEMO_MOCK_PRICES[ticker] ?? hashPriceForTicker(ticker),
        fetchedAt: now,
        marketTimestamp: now,
        source: 'mock',
      };
    }

    return { quotes, errors: [] };
  }
}
