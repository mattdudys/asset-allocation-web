import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinnhubQuoteProvider } from '../finnhubProvider.ts';

describe('FinnhubQuoteProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('test_finnhub_usesSimpleCorsGetWithQueryTokenAndNoCustomHeaders', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ c: 542.3, t: 1797627600 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const provider = new FinnhubQuoteProvider();
    const result = await provider.fetchQuotes(['BRK.B'], 'test-token-123');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://finnhub.io/api/v1/quote?symbol=BRK.B&token=test-token-123');
    expect(init?.credentials).toBe('omit');
    expect(init?.referrerPolicy).toBe('no-referrer');
    expect(init?.headers).toBeUndefined();
    expect(result.quotes['BRK.B']?.price).toBe(542.3);
    expect(result.quotes['BRK.B']?.marketTimestamp).toBe(1797627600 * 1000);
    expect(result.errors).toEqual([]);
  });

  it('test_finnhub_emptyApiKeyReturnsInvalidKeyWithoutFetching', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const provider = new FinnhubQuoteProvider();

    const result = await provider.fetchQuotes(['VOO'], '   ');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.errors[0]?.code).toBe('INVALID_KEY');
    expect(result.errors[0]?.fatal).toBe(true);
  });

  it('test_finnhub_http401ShortCircuitsAsFatalInvalidKey', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }));

    const provider = new FinnhubQuoteProvider();
    const result = await provider.fetchQuotes(['VOO', 'VTI'], 'bad-key');

    expect(result.quotes).toEqual({});
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.code).toBe('INVALID_KEY');
    expect(result.errors[0]?.fatal).toBe(true);
  });

  it('test_finnhub_http403IsPerTickerAndAllowsOtherSymbolsToSucceed', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('symbol=RESTRICTED')) {
        return new Response('{}', { status: 403 });
      }
      return new Response(JSON.stringify({ c: 100.5, t: 1797627600 }), { status: 200 });
    });

    const provider = new FinnhubQuoteProvider();
    const result = await provider.fetchQuotes(['RESTRICTED', 'VOO'], 'key-123');

    expect(result.quotes.VOO?.price).toBe(100.5);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.code).toBe('UNSUPPORTED_SYMBOL');
    expect(result.errors[0]?.ticker).toBe('RESTRICTED');
  });

  it('test_finnhub_handlesRateLimitNotFoundAndRedactsTokenInErrors', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('symbol=LIM')) return new Response('{}', { status: 429 });
      if (url.includes('symbol=UNK')) {
        return new Response(JSON.stringify({ c: 0, t: 0 }), { status: 200 });
      }
      throw new Error('Failed https://finnhub.io/api/v1/quote?token=secret-abc');
    });

    const provider = new FinnhubQuoteProvider();
    const result = await provider.fetchQuotes(['LIM', 'UNK', 'ERR'], 'secret-abc');

    const byTicker = new Map(result.errors.map((e) => [e.ticker, e]));
    expect(byTicker.get('LIM')?.code).toBe('RATE_LIMITED');
    expect(byTicker.get('UNK')?.code).toBe('NOT_FOUND');
    expect(byTicker.get('ERR')?.code).toBe('NETWORK');
    expect(byTicker.get('ERR')?.message).not.toContain('secret-abc');
  });
});
