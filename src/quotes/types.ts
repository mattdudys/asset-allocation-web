export interface Quote {
  readonly ticker: string;
  readonly price: number;
  readonly fetchedAt: number;
  readonly marketTimestamp?: number;
  readonly source: 'finnhub' | 'mock';
}

export interface ManualPrice {
  readonly price: number;
  readonly updatedAt: number;
  readonly note?: string;
  readonly fixed?: boolean;
}

export type QuoteErrorCode =
  | 'INVALID_KEY'
  | 'RATE_LIMITED'
  | 'UNSUPPORTED_SYMBOL'
  | 'NOT_FOUND'
  | 'BAD_RESPONSE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'INVALID_PRICE';

export interface QuoteError {
  readonly ticker: string;
  readonly code: QuoteErrorCode;
  readonly message: string;
  readonly fatal?: boolean;
}

export interface QuoteFetchResult {
  readonly quotes: Record<string, Quote>;
  readonly errors: QuoteError[];
}

export interface QuoteProvider {
  readonly id: 'finnhub' | 'mock';
  fetchQuotes(tickers: string[], apiKey?: string, signal?: AbortSignal): Promise<QuoteFetchResult>;
}
