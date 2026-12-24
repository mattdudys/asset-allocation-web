export type OrderSide = 'buy' | 'sell';

export interface AssetClassLeafConfig {
  name: string;
  targetWeight: number;
  holdings: string[];
  allowSell?: boolean;
}

export interface AssetClassCompositeConfig {
  name: string;
  assetClasses: AssetClassConfig[];
}

export type AssetClassConfig = AssetClassLeafConfig | AssetClassCompositeConfig;

export function isCompositeConfig(node: AssetClassConfig): node is AssetClassCompositeConfig {
  return 'assetClasses' in node;
}

export function hasAnySellableLeaf(nodes: AssetClassConfig[]): boolean {
  for (const node of nodes) {
    if (isCompositeConfig(node)) {
      if (hasAnySellableLeaf(node.assetClasses)) return true;
    } else if (node.allowSell === true) {
      return true;
    }
  }
  return false;
}

export interface PortfolioConfig {
  cashValue: number;
  cashTarget: number | null;
  holdings: Record<string, number>;
  assetClasses: AssetClassConfig[];
}

export interface BuyTransaction {
  readonly ticker: string;
  readonly shares: 1;
  readonly price: number;
}

export interface GroupedBuyOrder {
  readonly side: OrderSide;
  readonly ticker: string;
  readonly leafAssetClassName: string;
  readonly assetClassPath: string[];
  readonly shares: number;
  readonly unitPrice: number;
  readonly estimatedAmount: number;
  readonly currentShares: number;
  readonly targetSharesAfter: number;
}

export interface HoldingSnapshot {
  readonly ticker: string;
  readonly shares: number;
  readonly price: number | null;
  readonly value: number;
  readonly parentName: string;
  readonly parentPath: string[];
  readonly depth: number;
  readonly isPrimaryBuyTarget: boolean;
}

export interface AssetClassSnapshot {
  readonly path: string[];
  readonly name: string;
  readonly parentName: string | null;
  readonly depth: number;
  readonly isComposite: boolean;
  readonly allowSell: boolean;
  readonly value: number;
  readonly targetWeight: number;
  readonly actualWeight: number;
  readonly fractionalDeviation: number;
  readonly rebalanceBand: number;
  readonly minTargetWeight: number;
  readonly maxTargetWeight: number;
  readonly underweight: boolean;
  readonly overweight: boolean;
  readonly children: AssetClassSnapshot[];
  readonly holdings: HoldingSnapshot[];
}

export interface PortfolioSnapshot {
  readonly cash: number;
  readonly cashTarget: number | null;
  readonly value: number;
  readonly investibleValue: number;
  readonly excessCash: number;
  readonly root: AssetClassSnapshot;
}

export interface BuyPlan {
  readonly startingCash: number;
  readonly cashTarget: number | null;
  readonly startingExcessCash: number;
  readonly totalEstimatedSellProceeds: number;
  readonly totalEstimatedSpend: number;
  readonly remainingCash: number;
  readonly remainingExcessCash: number;
  readonly orders: GroupedBuyOrder[];
  readonly beforeSnapshot: PortfolioSnapshot;
  readonly afterSnapshot: PortfolioSnapshot;
}

export type BuyPlanResult =
  | { readonly ok: true; readonly plan: BuyPlan }
  | {
      readonly ok: false;
      readonly reason: 'ZERO_INVESTIBLE_VALUE' | 'MISSING_PRICES' | 'ITERATION_CAP_EXCEEDED';
      readonly message: string;
      readonly missingTickers?: string[];
      readonly offendingTicker?: string;
    };

export interface YamlIssue {
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export type YamlParseResult =
  | { readonly ok: true; readonly config: PortfolioConfig; readonly warnings: string[] }
  | { readonly ok: false; readonly errors: YamlIssue[] };
