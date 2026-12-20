import { describe, expect, it } from 'vitest';
import { Holding } from '../holding.ts';

describe('Holding', () => {
  it('test_holding_creation_normalizesTickerAndComputesValue', () => {
    const holding = new Holding('  vti ', 10, 250);

    expect(holding.ticker).toBe('VTI');
    expect(holding.shares).toBe(10);
    expect(holding.price).toBe(250);
    expect(holding.value).toBe(2500);
  });

  it('test_holding_rejectsEmptyTickerNegativeSharesAndNonPositivePrice', () => {
    expect(() => new Holding('   ', 10, 100)).toThrow('ticker must be non-empty');
    expect(() => new Holding('VTI', -1, 100)).toThrow('shares must be non-negative and finite');
    expect(() => new Holding('VTI', Number.NaN, 100)).toThrow();
    expect(() => new Holding('VTI', 10, 0)).toThrow('price must be positive and finite');
    expect(() => new Holding('VTI', 10, -50)).toThrow('price must be positive and finite');
    expect(() => new Holding('VTI', 10, Number.POSITIVE_INFINITY)).toThrow();
  });

  it('test_holding_buy_withSufficientBudgetIncrementsSharesByOne', () => {
    const holding = new Holding('VTI', 10.5, 100);

    const tx = holding.buy(150);

    expect(tx).toEqual({ ticker: 'VTI', shares: 1, price: 100 });
    expect(holding.shares).toBe(11.5);
  });

  it('test_holding_buy_withInsufficientBudgetReturnsNullAndDoesNotMutate', () => {
    const holding = new Holding('VTI', 10, 100);

    const tx = holding.buy(99.99);

    expect(tx).toBeNull();
    expect(holding.shares).toBe(10);
  });
});
