import type { BuyTransaction } from './types.ts';

export class Holding {
  readonly ticker: string;
  shares: number;
  readonly price: number;

  constructor(ticker: string, shares: number, price: number) {
    const normalized = ticker.trim().toUpperCase();
    if (!normalized) {
      throw new Error('ticker must be non-empty');
    }
    if (!Number.isFinite(shares) || shares < 0) {
      throw new Error('shares must be non-negative and finite');
    }
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error('price must be positive and finite');
    }
    this.ticker = normalized;
    this.shares = shares;
    this.price = price;
  }

  get value(): number {
    return this.shares * this.price;
  }

  buy(budget: number): BuyTransaction | null {
    if (budget < this.price) {
      return null;
    }
    // Raw increment matches Python holding.py:80; rounding happens at persistence boundaries.
    this.shares += 1;
    return {
      ticker: this.ticker,
      shares: 1,
      price: this.price,
    };
  }

  buyShares(count: number): number {
    if (!Number.isInteger(count) || count <= 0) {
      throw new Error('count must be a positive integer');
    }
    this.shares += count;
    return count * this.price;
  }

  sellShares(count: number): number {
    if (!Number.isInteger(count) || count <= 0) {
      throw new Error('count must be a positive integer');
    }
    if (count > Math.floor(this.shares) + 1e-9) {
      throw new Error(`Cannot sell ${count} shares of ${this.ticker}; only ${this.shares} held`);
    }
    this.shares = Math.max(0, this.shares - count);
    return count * this.price;
  }
}
