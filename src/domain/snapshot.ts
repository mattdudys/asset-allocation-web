import { CompositeAssetClass, LeafAssetClass, type AssetClass } from './assetClass.ts';
import type { Portfolio } from './portfolio.ts';
import {
  isCompositeConfig,
  type AssetClassConfig,
  type AssetClassSnapshot,
  type HoldingSnapshot,
  type PortfolioConfig,
  type PortfolioSnapshot,
} from './types.ts';

function buildNodeSnapshot(
  node: AssetClass,
  configNode: AssetClassConfig | null,
  investibleValue: number,
  parentName: string | null,
  path: string[],
  depth: number,
): AssetClassSnapshot {
  const isComposite = node instanceof CompositeAssetClass;
  const children: AssetClassSnapshot[] = [];
  const holdings: HoldingSnapshot[] = [];

  if (isComposite) {
    const configChildren =
      configNode && isCompositeConfig(configNode) ? configNode.assetClasses : [];
    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i];
      if (!child) continue;
      const childConfig = configChildren[i] ?? null;
      children.push(
        buildNodeSnapshot(
          child,
          childConfig,
          investibleValue,
          node.name,
          [...path, child.name],
          depth + 1,
        ),
      );
    }
  } else if (node instanceof LeafAssetClass) {
    const byTicker = new Map(node.children.map((h) => [h.ticker, h]));
    const orderedTickers =
      configNode && !isCompositeConfig(configNode)
        ? configNode.holdings.map((t) => t.trim().toUpperCase())
        : node.children.map((h) => h.ticker);

    for (let i = 0; i < orderedTickers.length; i += 1) {
      const ticker = orderedTickers[i];
      if (!ticker) continue;
      const held = byTicker.get(ticker);
      holdings.push({
        ticker,
        shares: held ? held.shares : 0,
        price: held ? held.price : null,
        value: held ? held.value : 0,
        parentName: node.name,
        parentPath: path,
        depth: depth + 1,
        isPrimaryBuyTarget: i === 0,
      });
    }
  }

  return {
    path,
    name: node.name,
    parentName,
    depth,
    isComposite,
    allowSell:
      node instanceof LeafAssetClass
        ? node.allowSell
        : children.length > 0 && children.every((c) => c.allowSell),
    value: node.value,
    targetWeight: node.targetWeight,
    actualWeight: node.actualWeight(investibleValue),
    fractionalDeviation: node.fractionalDeviation(investibleValue),
    rebalanceBand: node.rebalanceBand,
    minTargetWeight: node.minTargetWeight,
    maxTargetWeight: node.maxTargetWeight,
    underweight: node.underweight(investibleValue),
    overweight: node.overweight(investibleValue),
    children,
    holdings,
  };
}

export function createPortfolioSnapshot(
  portfolio: Portfolio,
  config?: PortfolioConfig,
): PortfolioSnapshot {
  const investibleValue = portfolio.investibleValue;
  const syntheticRootConfig: AssetClassConfig | null = config
    ? { name: 'Total', assetClasses: config.assetClasses }
    : null;

  return {
    cash: portfolio.cashValue,
    cashTarget: portfolio.cashTarget,
    value: portfolio.value,
    investibleValue,
    excessCash: portfolio.excessCash,
    root: buildNodeSnapshot(
      portfolio.investments,
      syntheticRootConfig,
      investibleValue,
      null,
      ['Total'],
      0,
    ),
  };
}

/** Flattens a snapshot tree in pre-order (root first) for parity assertions and tables. */
export function flattenAssetClassSnapshots(root: AssetClassSnapshot): AssetClassSnapshot[] {
  const result: AssetClassSnapshot[] = [root];
  for (const child of root.children) {
    result.push(...flattenAssetClassSnapshots(child));
  }
  return result;
}
