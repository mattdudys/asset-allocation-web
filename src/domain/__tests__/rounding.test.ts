import { describe, expect, it } from 'vitest';
import { formatSignedPercent } from '../../format.ts';
import { parseNonNegativeDecimal } from '../parseNumeric.ts';
import { roundCash, roundShares } from '../rounding.ts';

describe('rounding and strict numeric parsing', () => {
  it('test_roundShares_handlesFloatingPointNoiseAndSixDecimals', () => {
    expect(roundShares(0.1 + 0.2)).toBe(0.3);
    expect(roundShares(12.3456789)).toBe(12.345679);
    expect(roundShares(-0)).toBe(0);
    expect(Object.is(roundShares(-0), 0)).toBe(true);
  });

  it('test_roundCash_roundsHalfUpWithoutBrokenEpsilonHack', () => {
    expect(roundCash(0.1 + 0.2)).toBe(0.3);
    expect(roundCash(100.005)).toBe(100.01);
    expect(roundCash(1234.567)).toBe(1234.57);
    expect(roundCash(-0)).toBe(0);
  });

  it('test_parseNonNegativeDecimal_acceptsPlainAndCurrencyFormattedValues', () => {
    expect(parseNonNegativeDecimal('3500')).toBe(3500);
    expect(parseNonNegativeDecimal('  $3,500.00  ')).toBe(3500);
    expect(parseNonNegativeDecimal('12,345,678.95')).toBe(12345678.95);
    expect(parseNonNegativeDecimal('0.0001')).toBe(0.0001);
    expect(parseNonNegativeDecimal('0')).toBe(0);
  });

  it('test_parseNonNegativeDecimal_rejectsInvalidNegativesAndTrailingText', () => {
    expect(parseNonNegativeDecimal('')).toBeNull();
    expect(parseNonNegativeDecimal('-100')).toBeNull();
    expect(parseNonNegativeDecimal('$-5')).toBeNull();
    expect(parseNonNegativeDecimal('100abc')).toBeNull();
    expect(parseNonNegativeDecimal('3,50.00')).toBeNull();
    expect(parseNonNegativeDecimal('NaN')).toBeNull();
    expect(parseNonNegativeDecimal('Infinity')).toBeNull();
  });

  it('test_formatSignedPercent_omitsSignForZeroAndPreservesNonZeroSigns', () => {
    expect(formatSignedPercent(0, 1)).toBe('0.0%');
    expect(formatSignedPercent(-0, 1)).toBe('0.0%');
    expect(formatSignedPercent(0.0001, 1)).toBe('0.0%');
    expect(formatSignedPercent(-0.0001, 1)).toBe('0.0%');
    expect(formatSignedPercent(0.004, 0)).toBe('0%');
    expect(formatSignedPercent(-0.004, 0)).toBe('0%');
    expect(formatSignedPercent(0.015, 1)).toBe('+1.5%');
    expect(formatSignedPercent(-0.015, 1)).toBe('-1.5%');
    expect(formatSignedPercent(0.024, 0)).toBe('+2%');
    expect(formatSignedPercent(-0.024, 0)).toBe('-2%');
  });
});
