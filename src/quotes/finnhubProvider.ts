import type { Quote, QuoteError, QuoteFetchResult, QuoteProvider } from './types.ts';

const FINNHUB_QUOTE_ENDPOINT = 'https://finnhub.io/api/v1/quote';
const DEFAULT_TIMEOUT_MS = 10_000;

interface FinnhubQuotePayload {
  c?: unknown;
  t?: unknown;
  error?: unknown;
}

function sanitizeMessage(raw: string, apiKey: string): string {
  if (!apiKey) return raw;
  return raw.replaceAll(encodeURIComponent(apiKey), '[redacted]').replaceAll(apiKey, '[redacted]');
}

function createLinkedSignal(
  parentSignal: AbortSignal | undefined,
  siblingController: AbortController,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => controller.abort();
  const onSiblingAbort = () => controller.abort();

  if (parentSignal?.aborted || siblingController.signal.aborted) {
    controller.abort();
  } else {
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });
    siblingController.signal.addEventListener('abort', onSiblingAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
      siblingController.signal.removeEventListener('abort', onSiblingAbort);
    },
  };
}

export class FinnhubQuoteProvider implements QuoteProvider {
  readonly id = 'finnhub' as const;
  private readonly timeoutMs: number;

  constructor(options?: { timeoutMs?: number }) {
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async fetchQuotes(
    tickers: string[],
    apiKey?: string,
    parentSignal?: AbortSignal,
  ): Promise<QuoteFetchResult> {
    const trimmedKey = apiKey?.trim() ?? '';
    if (!trimmedKey) {
      return {
        quotes: {},
        errors: [
          {
            ticker: tickers[0] ?? 'API_KEY',
            code: 'INVALID_KEY',
            message: 'Add your free Finnhub API key in History → Settings.',
            fatal: true,
          },
        ],
      };
    }

    if (tickers.length === 0) {
      return { quotes: {}, errors: [] };
    }

    const siblingController = new AbortController();
    let fatalAuthError: QuoteError | null = null;

    const results = await Promise.allSettled(
      tickers.map(async (rawTicker): Promise<Quote> => {
        const ticker = rawTicker.trim().toUpperCase();
        const url = `${FINNHUB_QUOTE_ENDPOINT}?symbol=${encodeURIComponent(ticker)}&token=${encodeURIComponent(trimmedKey)}`;
        const linked = createLinkedSignal(parentSignal, siblingController, this.timeoutMs);

        try {
          // CORS simple request: NO custom headers, credentials omitted, no referrer.
          const response = await fetch(url, {
            method: 'GET',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            signal: linked.signal,
          });

          if (response.status === 401) {
            const err: QuoteError = {
              ticker,
              code: 'INVALID_KEY',
              message: 'Invalid Finnhub API key. Check History → Settings.',
              fatal: true,
            };
            fatalAuthError = err;
            siblingController.abort();
            throw err;
          }

          if (response.status === 403) {
            throw {
              ticker,
              code: 'UNSUPPORTED_SYMBOL',
              message: `${ticker} is not available on Finnhub free tier — set price manually.`,
            } satisfies QuoteError;
          }

          if (response.status === 429) {
            throw {
              ticker,
              code: 'RATE_LIMITED',
              message: 'Finnhub rate limit reached — wait a minute and tap Refresh.',
            } satisfies QuoteError;
          }

          if (!response.ok) {
            throw {
              ticker,
              code: 'NETWORK',
              message: `Quote request failed for ${ticker} (HTTP ${response.status}).`,
            } satisfies QuoteError;
          }

          let payload: FinnhubQuotePayload;
          try {
            payload = (await response.json()) as FinnhubQuotePayload;
          } catch {
            throw {
              ticker,
              code: 'BAD_RESPONSE',
              message: `Unexpected response format for ${ticker}.`,
            } satisfies QuoteError;
          }

          if (typeof payload.error === 'string' && payload.error.length > 0) {
            throw {
              ticker,
              code: 'BAD_RESPONSE',
              message: sanitizeMessage(payload.error, trimmedKey),
            } satisfies QuoteError;
          }

          const c = payload.c;
          const t = payload.t;
          if (c === 0 && t === 0) {
            throw {
              ticker,
              code: 'NOT_FOUND',
              message: `No quote found for ${ticker}. Check symbol or set price manually.`,
            } satisfies QuoteError;
          }

          if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) {
            throw {
              ticker,
              code: 'INVALID_PRICE',
              message: `Invalid price returned for ${ticker}.`,
            } satisfies QuoteError;
          }

          const marketTimestamp =
            typeof t === 'number' && Number.isFinite(t) && t > 0 ? t * 1000 : undefined;

          return {
            ticker,
            price: c,
            fetchedAt: Date.now(),
            marketTimestamp,
            source: 'finnhub',
          };
        } catch (err) {
          if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
            throw err;
          }
          if (linked.didTimeout()) {
            throw {
              ticker,
              code: 'TIMEOUT',
              message: `Quote request timed out for ${ticker}.`,
            } satisfies QuoteError;
          }
          if (parentSignal?.aborted || siblingController.signal.aborted) {
            throw {
              ticker,
              code: 'NETWORK',
              message: 'Quote refresh cancelled.',
            } satisfies QuoteError;
          }
          const detail =
            err instanceof Error ? sanitizeMessage(err.message, trimmedKey) : 'Network error';
          throw {
            ticker,
            code: 'NETWORK',
            message: `Network error fetching ${ticker}: ${detail}`,
          } satisfies QuoteError;
        } finally {
          linked.cleanup();
        }
      }),
    );

    if (fatalAuthError) {
      return { quotes: {}, errors: [fatalAuthError] };
    }

    const quotes: Record<string, Quote> = {};
    const errors: QuoteError[] = [];

    for (const result of results) {
      if (result.status === 'fulfilled') {
        quotes[result.value.ticker] = result.value;
      } else {
        errors.push(result.reason as QuoteError);
      }
    }

    return { quotes, errors };
  }
}
