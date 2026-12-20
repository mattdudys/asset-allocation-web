import { describe, expect, it } from 'vitest';
import { CompositeAssetClass, LeafAssetClass } from '../assetClass.ts';
import { Holding } from '../holding.ts';

describe('AssetClass hierarchy and 5/25 bands', () => {
  it('test_leaf_rebalanceBand_usesMinOfFivePercentOrTwentyFivePercentRelative', () => {
    const large = new LeafAssetClass('US Equity', 0.4, [new Holding('VTI', 10, 100)]);
    const small = new LeafAssetClass('Small Slice', 0.1, [new Holding('VWO', 10, 100)]);

    expect(large.rebalanceBand).toBeCloseTo(0.05, 6);
    expect(small.rebalanceBand).toBeCloseTo(0.025, 6);
  });

  it('test_leaf_underweightAndOverweight_useInclusiveBandBounds', () => {
    const leaf = new LeafAssetClass('Emerging Markets', 0.06, [new Holding('VWO', 4.5, 100)]);
    // Band = min(0.05, 0.06 * 0.25) = 0.015 => [0.045, 0.075]
    expect(leaf.actualWeight(10_000)).toBeCloseTo(0.045, 10);
    expect(leaf.underweight(10_000)).toBe(false);
    expect(leaf.overweight(10_000)).toBe(false);

    const below = new LeafAssetClass('Emerging Markets', 0.06, [new Holding('VWO', 4, 100)]);
    expect(below.underweight(10_000)).toBe(true);

    const above = new LeafAssetClass('Emerging Markets', 0.06, [new Holding('VWO', 8, 100)]);
    expect(above.overweight(10_000)).toBe(true);
  });

  it('test_leaf_fractionalDeviation_matchesPythonFormula', () => {
    const leaf = new LeafAssetClass('US Equity', 0.4, [new Holding('VTI', 10, 100)]);

    expect(leaf.fractionalDeviation(4000)).toBeCloseTo(-0.375, 10);
    expect(leaf.fractionalDeviation(2500)).toBeCloseTo(0, 10);
    expect(leaf.fractionalDeviation(2000)).toBeCloseTo(0.25, 10);
  });

  it('test_leaf_rejectsInvalidWeightAndEmptyHoldings', () => {
    const h = new Holding('VTI', 1, 100);
    expect(() => new LeafAssetClass('Bad', 0, [h])).toThrow();
    expect(() => new LeafAssetClass('Bad', -0.1, [h])).toThrow();
    expect(() => new LeafAssetClass('Bad', 1.1, [h])).toThrow();
    expect(() => new LeafAssetClass('Bad', Number.NaN, [h])).toThrow();
    expect(() => new LeafAssetClass('Empty', 0.5, [])).toThrow(
      'AssetClass must have at least one holding',
    );
  });

  it('test_leaf_buy_onlyPurchasesFirstPreferredHolding', () => {
    const first = new Holding('VOO', 10, 500);
    const second = new Holding('VTI', 10, 100);
    const leaf = new LeafAssetClass('US Large Cap', 0.5, [first, second]);

    // Even though second holding fits in $200 budget, buy() must only attempt [0].
    expect(leaf.buy(200, 10_000)).toBeNull();
    expect(first.shares).toBe(10);
    expect(second.shares).toBe(10);

    const tx = leaf.buy(600, 10_000);
    expect(tx?.ticker).toBe('VOO');
    expect(first.shares).toBe(11);
    expect(second.shares).toBe(10);
  });

  it('test_composite_buy_picksMostUnderweightThenFallsBackWhenUnaffordable', () => {
    const expensive = new LeafAssetClass('US', 0.5, [new Holding('VOO', 1, 500)]); // dev: -0.50
    const affordable = new LeafAssetClass('Intl', 0.5, [new Holding('VXUS', 2, 100)]); // dev: -0.80? No: 200/2000=0.1
    // Total investible = 2000: US = 500 (25%, target 50% -> dev -0.5), Intl = 200 (10%, dev -0.8)
    const intlFirst = new CompositeAssetClass('Equity', [expensive, affordable]);
    expect(intlFirst.buy(200, 2000)?.ticker).toBe('VXUS');

    // Now test fallback when most underweight child is unaffordable:
    const tooExpensive = new LeafAssetClass('Expensive', 0.5, [new Holding('BLK', 0, 1000)]); // dev: -1.0
    const cheap = new LeafAssetClass('Cheap', 0.5, [new Holding('BND', 5, 50)]); // dev: -0.5
    const comp = new CompositeAssetClass('Root', [tooExpensive, cheap]);

    expect(comp.buy(100, 1000)?.ticker).toBe('BND');
  });

  it('test_composite_buy_preservesDeclarationOrderOnDeviationTie', () => {
    const first = new LeafAssetClass('First', 0.5, [new Holding('AAA', 5, 100)]);
    const second = new LeafAssetClass('Second', 0.5, [new Holding('BBB', 5, 100)]);
    const comp = new CompositeAssetClass('Equity', [first, second]);

    const tx = comp.buy(100, 1000);
    expect(tx?.ticker).toBe('AAA');
  });

  it('test_assetClass_rejectsNonPositiveInvestibleValue', () => {
    const leaf = new LeafAssetClass('US Equity', 1.0, [new Holding('VTI', 0, 100)]);
    expect(() => leaf.actualWeight(0)).toThrow('investibleValue must be positive');
    expect(() => leaf.fractionalDeviation(-100)).toThrow('investibleValue must be positive');
  });
});
