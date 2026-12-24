import { Holding } from './holding.ts';
import type { BuyTransaction } from './types.ts';

export abstract class AssetClass {
  readonly name: string;

  protected constructor(name: string) {
    this.name = name;
  }

  abstract get value(): number;
  abstract get holdings(): Holding[];
  abstract get targetWeight(): number;

  actualWeight(investibleValue: number): number {
    if (!Number.isFinite(investibleValue) || investibleValue <= 0) {
      throw new Error('investibleValue must be positive');
    }
    return this.value / investibleValue;
  }

  fractionalDeviation(investibleValue: number): number {
    if (!Number.isFinite(investibleValue) || investibleValue <= 0) {
      throw new Error('investibleValue must be positive');
    }
    return this.actualWeight(investibleValue) / this.targetWeight - 1;
  }

  /** Swedroe 5/25 rebalance band: min(5% absolute, 25% relative to target weight). */
  get rebalanceBand(): number {
    return Math.min(0.05, this.targetWeight * 0.25);
  }

  get minTargetWeight(): number {
    return this.targetWeight - this.rebalanceBand;
  }

  get maxTargetWeight(): number {
    return this.targetWeight + this.rebalanceBand;
  }

  underweight(investibleValue: number): boolean {
    return this.actualWeight(investibleValue) < this.minTargetWeight;
  }

  overweight(investibleValue: number): boolean {
    return this.actualWeight(investibleValue) > this.maxTargetWeight;
  }

  abstract buy(budget: number, investibleValue: number): BuyTransaction | null;
}

export class CompositeAssetClass extends AssetClass {
  readonly children: AssetClass[];

  constructor(name: string, children: AssetClass[]) {
    if (children.length === 0) {
      throw new Error('CompositeAssetClass must have at least one child');
    }
    super(name);
    this.children = children;
  }

  get value(): number {
    return this.children.reduce((sum, child) => sum + child.value, 0);
  }

  get holdings(): Holding[] {
    return this.children.flatMap((child) => child.holdings);
  }

  get targetWeight(): number {
    return this.children.reduce((sum, child) => sum + child.targetWeight, 0);
  }

  buy(budget: number, investibleValue: number): BuyTransaction | null {
    // ES2019+ Array.prototype.sort is guaranteed stable, matching Python's Timsort on ties.
    const sorted = [...this.children].sort(
      (a, b) => a.fractionalDeviation(investibleValue) - b.fractionalDeviation(investibleValue),
    );
    for (const child of sorted) {
      const tx = child.buy(budget, investibleValue);
      if (tx !== null) {
        return tx;
      }
    }
    return null;
  }
}

export class LeafAssetClass extends AssetClass {
  readonly children: Holding[];
  readonly allowSell: boolean;
  private readonly _targetWeight: number;

  constructor(name: string, targetWeight: number, children: Holding[], allowSell = false) {
    if (!Number.isFinite(targetWeight) || targetWeight <= 0 || targetWeight > 1) {
      throw new Error('target_weight must be in (0.0, 1.0]');
    }
    if (children.length === 0) {
      throw new Error('AssetClass must have at least one holding');
    }
    super(name);
    this._targetWeight = targetWeight;
    this.children = children;
    this.allowSell = allowSell;
  }

  get value(): number {
    return this.children.reduce((sum, holding) => sum + holding.value, 0);
  }

  get holdings(): Holding[] {
    return this.children;
  }

  get targetWeight(): number {
    return this._targetWeight;
  }

  buy(budget: number, _investibleValue: number): BuyTransaction | null {
    // Matches Python asset_class.py:258 — only ever attempts the preferred holding [0].
    const preferred = this.children[0];
    if (!preferred) {
      return null;
    }
    return preferred.buy(budget);
  }
}
