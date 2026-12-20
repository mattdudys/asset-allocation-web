import { describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../../domain/demoPortfolio.ts';
import { MockQuoteProvider } from '../mockProvider.ts';
import { QUOTE_STALE_MS, resolveEffectivePrices } from '../resolvePrices.ts';

describe('MockQuoteProvider and resolveEffectivePrices', () => {
  it('test_mockProvider_returnsDeterministicDemoAndHashedFallbackPrices', async () => {
    const provider = new MockQuoteProvider();
    const first = await provider.fetchQuotes(['VOO', 'CUSTOM']);
    const second = await provider.fetchQuotes(['VOO', 'CUSTOM']);

    expect(first.quotes.VOO?.price).toBe(542.3);
    expect(first.quotes.CUSTOM?.price).toBeGreaterThanOrEqual(50);
    expect(first.quotes.CUSTOM?.price).toBeLessThanOrEqual(250);
    expect(first.quotes.CUSTOM?.price).toBe(second.quotes.CUSTOM?.price);
  });

  it('test_resolveEffectivePrices_prefersManualAndIgnoresMismatchedProvider', () => {
    const now = 1_000_000;
    const staleAt = now - QUOTE_STALE_MS - 1;

    const resolved = resolveEffectivePrices(
      DEMO_PORTFOLIO,
      {
        VOO: { ticker: 'VOO', price: 540, fetchedAt: staleAt, source: 'finnhub' },
        VTI: { ticker: 'VTI', price: 999, fetchedAt: now, source: 'mock' }, // wrong provider
      },
      {
        SUB: { price: 106.5, updatedAt: now, note: 'manual check' },
      },
      'finnhub',
      now,
    );

    expect(resolved.prices.SUB).toBe(106.5);
    expect(resolved.sources.SUB).toBe('manual');
    expect(resolved.prices.VOO).toBe(540);
    expect(resolved.staleTickers).toEqual(['VOO']);
    expect(resolved.prices.VTI).toBeUndefined();
    expect(resolved.missingRequiredTickers).toContain('VTI');
    expect(resolved.oldestFetchedAt).toBe(staleAt);
  });
});
