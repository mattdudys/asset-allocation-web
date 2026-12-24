import { CompositeAssetClass, LeafAssetClass, type AssetClass } from './assetClass.ts';
import { Holding } from './holding.ts';
import { getRequiredTickers } from './requiredTickers.ts';
import { roundCash, roundShares } from './rounding.ts';
import { createPortfolioSnapshot } from './snapshot.ts';
import {
  isCompositeConfig,
  type AssetClassConfig,
  type BuyPlanResult,
  type BuyTransaction,
  type GroupedBuyOrder,
  type PortfolioConfig,
  type PortfolioSnapshot,
} from './types.ts';
import { TARGET_WEIGHT_TOLERANCE } from './validation.ts';

export const DEFAULT_MAX_BUY_ITERATIONS = 10_000;

function cleanFloatNoise(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e9) {
    return value;
  }
  const cleaned = Math.round(value * 1e6) / 1e6;
  return cleaned === 0 ? 0 : cleaned;
}

export class IterationCapError extends Error {
  readonly ticker: string;
  readonly maxIterations: number;

  constructor(ticker: string, maxIterations: number) {
    super(
      `Buy loop exceeded ${maxIterations} shares (last ticker: ${ticker}). Check for a mistyped low price.`,
    );
    this.name = 'IterationCapError';
    this.ticker = ticker;
    this.maxIterations = maxIterations;
  }
}

export class Portfolio {
  cashValue: number;
  cashTarget: number | null;
  readonly investments: CompositeAssetClass;
  private readonly holdingsByTicker: Map<string, Holding>;

  constructor(options: { cashValue?: number; cashTarget?: number | null; children: AssetClass[] }) {
    const cashValue = options.cashValue ?? 0;
    const cashTarget = options.cashTarget === undefined ? 0 : options.cashTarget;

    if (!Number.isFinite(cashValue) || cashValue < 0) {
      throw new Error('cashValue must be non-negative and finite');
    }
    if (cashTarget !== null && (!Number.isFinite(cashTarget) || cashTarget < 0)) {
      throw new Error('cashTarget must be null or non-negative and finite');
    }
    if (options.children.length === 0) {
      throw new Error('Portfolio must have at least one asset class or category');
    }

    this.cashValue = cashValue;
    this.cashTarget = cashTarget;
    this.investments = new CompositeAssetClass('Total', options.children);

    if (Math.abs(this.investments.targetWeight - 1.0) >= TARGET_WEIGHT_TOLERANCE) {
      throw new Error(`Sum of target weights must be 1.0, got ${this.investments.targetWeight}`);
    }

    const holdingsMap = new Map<string, Holding>();
    for (const holding of this.investments.holdings) {
      if (holdingsMap.has(holding.ticker)) {
        throw new Error(`Duplicate ticker in portfolio: ${holding.ticker}`);
      }
      holdingsMap.set(holding.ticker, holding);
    }
    this.holdingsByTicker = holdingsMap;
  }

  get value(): number {
    return this.investments.value + this.cashValue;
  }

  get excessCash(): number {
    if (this.cashTarget === null) {
      return this.cashValue;
    }
    return Math.max(0, cleanFloatNoise(this.cashValue - this.cashTarget));
  }

  get investibleValue(): number {
    return this.investments.value + this.excessCash;
  }

  holding(ticker: string): Holding | undefined {
    return this.holdingsByTicker.get(ticker.trim().toUpperCase());
  }

  investExcessCash(maxIterations = DEFAULT_MAX_BUY_ITERATIONS): BuyTransaction[] {
    const transactions: BuyTransaction[] = [];
    while (this.excessCash > 0) {
      const tx = this.investments.buy(this.excessCash, this.investibleValue);
      if (tx === null) {
        break;
      }
      if (transactions.length >= maxIterations) {
        throw new IterationCapError(tx.ticker, maxIterations);
      }
      // Guard against tiny float residue (e.g., -1e-13) when excessCash === tx.price.
      this.cashValue = Math.max(0, cleanFloatNoise(this.cashValue - tx.price));
      transactions.push(tx);
    }
    return transactions;
  }

  snapshot(config?: PortfolioConfig): PortfolioSnapshot {
    return createPortfolioSnapshot(this, config);
  }
}

export function buildPortfolio(
  config: PortfolioConfig,
  effectivePrices: Record<string, number>,
): Portfolio {
  const buildNode = (node: AssetClassConfig): AssetClass => {
    if (isCompositeConfig(node)) {
      return new CompositeAssetClass(
        node.name,
        node.assetClasses.map((child) => buildNode(child)),
      );
    }

    // Filter out unheld secondary tickers so Holding.price stays strictly positive (matching Python).
    const holdings: Holding[] = [];
    for (let i = 0; i < node.holdings.length; i += 1) {
      const rawTicker = node.holdings[i];
      if (!rawTicker) continue;
      const ticker = rawTicker.trim().toUpperCase();
      const shares = config.holdings[ticker] ?? 0;
      const isPrimary = i === 0;
      if (!isPrimary && shares === 0) {
        continue;
      }
      const price = effectivePrices[ticker];
      if (price === undefined || !Number.isFinite(price) || price <= 0) {
        throw new Error(`Missing valid price for required ticker ${ticker}`);
      }
      holdings.push(new Holding(ticker, shares, price));
    }

    return new LeafAssetClass(node.name, node.targetWeight, holdings, node.allowSell === true);
  };

  return new Portfolio({
    cashValue: config.cashValue,
    cashTarget: config.cashTarget,
    children: config.assetClasses.map((node) => buildNode(node)),
  });
}

function collectLeafPaths(
  nodes: AssetClassConfig[],
  prefix: string[],
  out: Map<string, { leafName: string; path: string[] }>,
): void {
  for (const node of nodes) {
    const path = [...prefix, node.name];
    if (isCompositeConfig(node)) {
      collectLeafPaths(node.assetClasses, path, out);
    } else {
      for (const rawTicker of node.holdings) {
        out.set(rawTicker.trim().toUpperCase(), { leafName: node.name, path });
      }
    }
  }
}

interface SelectedBuyPath {
  ancestors: Array<{ parent: CompositeAssetClass; chosen: AssetClass }>;
  leaf: LeafAssetClass;
  holding: Holding;
}

function selectBuyPath(
  node: AssetClass,
  budget: number,
  investibleValue: number,
  filterLeaf?: (leaf: LeafAssetClass) => boolean,
): SelectedBuyPath | null {
  if (node instanceof LeafAssetClass) {
    if (filterLeaf && !filterLeaf(node)) {
      return null;
    }
    const preferred = node.children[0];
    if (!preferred || budget < preferred.price) {
      return null;
    }
    return { ancestors: [], leaf: node, holding: preferred };
  }

  if (node instanceof CompositeAssetClass) {
    // ES2019+ Array.prototype.sort is guaranteed stable, matching Python's Timsort on ties.
    const sorted = [...node.children].sort(
      (a, b) => a.fractionalDeviation(investibleValue) - b.fractionalDeviation(investibleValue),
    );
    for (const child of sorted) {
      const sub = selectBuyPath(child, budget, investibleValue, filterLeaf);
      if (sub !== null) {
        return {
          ancestors: [{ parent: node, chosen: child }, ...sub.ancestors],
          leaf: sub.leaf,
          holding: sub.holding,
        };
      }
    }
  }

  return null;
}

function investExcessCashBatched(
  portfolio: Portfolio,
  maxIterations: number,
  filterLeaf?: (leaf: LeafAssetClass) => boolean,
): Map<string, { shares: number; unitPrice: number }> {
  const grouped = new Map<string, { shares: number; unitPrice: number }>();
  let iterations = 0;

  while (portfolio.excessCash > 0) {
    const budget = portfolio.excessCash;
    const investibleValue = portfolio.investibleValue;
    const selected = selectBuyPath(portfolio.investments, budget, investibleValue, filterLeaf);
    if (selected === null) {
      break;
    }

    const { ancestors, holding: preferred } = selected;
    let batchShares = 1;

    // Keep sub-$1 prices on 1-share iterations so mistyped tiny prices still hit the cap guard.
    if (preferred.price >= 1) {
      batchShares = Math.max(1, Math.floor(budget / preferred.price));
      for (const { parent, chosen } of ancestors) {
        const chosenDev = chosen.fractionalDeviation(investibleValue);
        let minHigherDev: number | null = null;
        for (const sibling of parent.children) {
          if (sibling === chosen) continue;
          const sibDev = sibling.fractionalDeviation(investibleValue);
          if (sibDev >= chosenDev && (minHigherDev === null || sibDev < minHigherDev)) {
            minHigherDev = sibDev;
          }
        }
        if (minHigherDev !== null) {
          const targetDenom = investibleValue * chosen.targetWeight;
          const maxValBeforeLast = (minHigherDev + 1) * targetDenom;
          const delta = maxValBeforeLast - chosen.value;
          let k = delta <= 0 ? 1 : Math.max(1, Math.floor(delta / preferred.price));
          while (
            k > 1 &&
            (chosen.value + (k - 1) * preferred.price) / targetDenom - 1 >= minHigherDev - 1e-12
          ) {
            k -= 1;
          }
          batchShares = Math.min(batchShares, k);
        }
      }
    }

    if (iterations >= maxIterations) {
      throw new IterationCapError(preferred.ticker, maxIterations);
    }

    const spent = preferred.buyShares(batchShares);
    portfolio.cashValue = Math.max(0, cleanFloatNoise(portfolio.cashValue - spent));

    const existing = grouped.get(preferred.ticker);
    if (existing) {
      existing.shares += batchShares;
    } else {
      grouped.set(preferred.ticker, { shares: batchShares, unitPrice: preferred.price });
    }
    iterations += 1;
  }

  return grouped;
}

function collectLeafInstances(node: AssetClass, out: LeafAssetClass[]): void {
  if (node instanceof LeafAssetClass) {
    out.push(node);
  } else if (node instanceof CompositeAssetClass) {
    for (const child of node.children) {
      collectLeafInstances(child, out);
    }
  }
}

interface TentativeSellEntry {
  leaf: LeafAssetClass;
  holding: Holding;
  shares: number;
  price: number;
  isPrimary: boolean;
}

function buildSortedOrders(
  entries: Map<string, { shares: number; unitPrice: number }>,
  side: 'buy' | 'sell',
  config: PortfolioConfig,
  leafPaths: Map<string, { leafName: string; path: string[] }>,
): GroupedBuyOrder[] {
  const orders: GroupedBuyOrder[] = [];
  for (const [ticker, { shares, unitPrice }] of entries.entries()) {
    if (shares <= 0) continue;
    const meta = leafPaths.get(ticker) ?? { leafName: '', path: [] };
    const currentShares = config.holdings[ticker] ?? 0;
    orders.push({
      side,
      ticker,
      leafAssetClassName: meta.leafName,
      assetClassPath: meta.path,
      shares,
      unitPrice,
      estimatedAmount: roundCash(shares * unitPrice),
      currentShares,
      targetSharesAfter:
        side === 'sell'
          ? roundShares(Math.max(0, currentShares - shares))
          : roundShares(currentShares + shares),
    });
  }

  // Order largest dollar amount first; tie-break alphabetically by ticker.
  orders.sort((a, b) => {
    if (b.estimatedAmount !== a.estimatedAmount) {
      return b.estimatedAmount - a.estimatedAmount;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  return orders;
}

export interface ComputeBuyPlanOptions {
  readonly maxIterations?: number;
  readonly rebalance?: boolean;
}

export function computeBuyPlan(
  config: PortfolioConfig,
  effectivePrices: Record<string, number>,
  options: number | ComputeBuyPlanOptions = DEFAULT_MAX_BUY_ITERATIONS,
): BuyPlanResult {
  const maxIterations =
    typeof options === 'number' ? options : (options.maxIterations ?? DEFAULT_MAX_BUY_ITERATIONS);
  const rebalance = typeof options === 'number' ? false : options.rebalance === true;

  const missingTickers = getRequiredTickers(config).filter((ticker) => {
    const price = effectivePrices[ticker];
    return price === undefined || !Number.isFinite(price) || price <= 0;
  });

  if (missingTickers.length > 0) {
    return {
      ok: false,
      reason: 'MISSING_PRICES',
      message: `Missing prices for: ${missingTickers.join(', ')}.`,
      missingTickers,
    };
  }

  const basePortfolio = buildPortfolio(config, effectivePrices);

  if (basePortfolio.investibleValue <= 0) {
    return {
      ok: false,
      reason: 'ZERO_INVESTIBLE_VALUE',
      message: 'Add existing holdings or excess cash above your cash target to calculate a plan.',
    };
  }

  const startingCash = roundCash(config.cashValue);
  const startingExcessCash = roundCash(basePortfolio.excessCash);
  const rawStartingExcessCash = basePortfolio.excessCash;
  const beforeSnapshot = basePortfolio.snapshot(config);
  const leafPaths = new Map<string, { leafName: string; path: string[] }>();
  collectLeafPaths(config.assetClasses, [], leafPaths);

  const computeBuyOnly = (): BuyPlanResult => {
    const portfolio = buildPortfolio(config, effectivePrices);
    let groupedBuys: Map<string, { shares: number; unitPrice: number }>;
    try {
      groupedBuys = investExcessCashBatched(portfolio, maxIterations);
    } catch (err) {
      if (err instanceof IterationCapError) {
        return {
          ok: false,
          reason: 'ITERATION_CAP_EXCEEDED',
          message: err.message,
          offendingTicker: err.ticker,
        };
      }
      throw err;
    }

    const afterSnapshot = portfolio.snapshot(config);
    const orders = buildSortedOrders(groupedBuys, 'buy', config, leafPaths);
    let rawSpend = 0;
    for (const { shares, unitPrice } of groupedBuys.values()) {
      rawSpend += shares * unitPrice;
    }
    const totalEstimatedSpend = roundCash(rawSpend);
    const remainingCash = roundCash(portfolio.cashValue);
    const remainingExcessCash =
      config.cashTarget === null
        ? remainingCash
        : roundCash(Math.max(0, cleanFloatNoise(remainingCash - config.cashTarget)));

    return {
      ok: true,
      plan: {
        startingCash,
        cashTarget: config.cashTarget,
        startingExcessCash,
        totalEstimatedSellProceeds: 0,
        totalEstimatedSpend,
        remainingCash,
        remainingExcessCash,
        orders,
        beforeSnapshot,
        afterSnapshot,
      },
    };
  };

  if (!rebalance) {
    return computeBuyOnly();
  }

  const workingPortfolio = buildPortfolio(config, effectivePrices);
  const investibleValue = workingPortfolio.investibleValue;
  const leaves: LeafAssetClass[] = [];
  collectLeafInstances(workingPortfolio.investments, leaves);

  // Phase 1: tentatively sell whole shares from overweight sellable leaves, secondary tickers first.
  const tentativeSells: TentativeSellEntry[] = [];
  const soldLeaves = new Set<LeafAssetClass>();

  for (const leaf of leaves) {
    if (!leaf.allowSell) continue;
    let remainingExcess = cleanFloatNoise(leaf.value - leaf.targetWeight * investibleValue);
    if (remainingExcess <= 0) continue;

    for (let i = leaf.children.length - 1; i >= 0 && remainingExcess > 0; i -= 1) {
      const holding = leaf.children[i];
      if (!holding) continue;
      const wholeHeld = Math.floor(holding.shares);
      if (wholeHeld <= 0) continue;
      const maxByExcess = Math.floor(cleanFloatNoise(remainingExcess / holding.price));
      const sellCount = Math.min(wholeHeld, maxByExcess);
      if (sellCount <= 0) continue;

      const proceeds = holding.sellShares(sellCount);
      workingPortfolio.cashValue = cleanFloatNoise(workingPortfolio.cashValue + proceeds);
      tentativeSells.push({
        leaf,
        holding,
        shares: sellCount,
        price: holding.price,
        isPrimary: i === 0,
      });
      remainingExcess = cleanFloatNoise(remainingExcess - proceeds);
      soldLeaves.add(leaf);
    }
  }

  if (tentativeSells.length === 0) {
    return computeBuyOnly();
  }

  // Phase 2: buy only strictly underweight non-sold leaves so proceeds never round-trip or buy overweight leaves.
  let groupedBuys: Map<string, { shares: number; unitPrice: number }>;
  try {
    groupedBuys = investExcessCashBatched(
      workingPortfolio,
      maxIterations,
      (leaf) => !soldLeaves.has(leaf) && leaf.fractionalDeviation(investibleValue) < -1e-12,
    );
  } catch (err) {
    if (err instanceof IterationCapError) {
      return {
        ok: false,
        reason: 'ITERATION_CAP_EXCEEDED',
        message: err.message,
        offendingTicker: err.ticker,
      };
    }
    throw err;
  }

  let totalBuySpendRaw = 0;
  for (const { shares, unitPrice } of groupedBuys.values()) {
    totalBuySpendRaw += shares * unitPrice;
  }
  const totalBuySpend = cleanFloatNoise(totalBuySpendRaw);

  let tentativeSellProceedsRaw = 0;
  for (const entry of tentativeSells) {
    tentativeSellProceedsRaw += entry.shares * entry.price;
  }
  const tentativeSellProceeds = cleanFloatNoise(tentativeSellProceedsRaw);

  // Phase 3: trim unused sell proceeds so we don't liquidate sellable holdings into idle cash.
  const neededFromSells = Math.max(0, cleanFloatNoise(totalBuySpend - rawStartingExcessCash));
  let unusedSellProceeds = Math.max(0, cleanFloatNoise(tentativeSellProceeds - neededFromSells));

  while (unusedSellProceeds > 0) {
    const candidates = tentativeSells.filter(
      (entry) => entry.shares > 0 && entry.price <= unusedSellProceeds + 1e-9,
    );
    if (candidates.length === 0) break;

    candidates.sort((a, b) => {
      const aPostDev = (a.leaf.value + a.price) / (investibleValue * a.leaf.targetWeight) - 1;
      const bPostDev = (b.leaf.value + b.price) / (investibleValue * b.leaf.targetWeight) - 1;
      if (Math.abs(aPostDev - bPostDev) > 1e-12) {
        return aPostDev - bPostDev;
      }
      if (a.isPrimary !== b.isPrimary) {
        return a.isPrimary ? -1 : 1;
      }
      return a.holding.ticker.localeCompare(b.holding.ticker);
    });

    const best = candidates[0];
    if (!best) break;

    const maxByUnused = Math.min(
      best.shares,
      Math.max(1, Math.floor((unusedSellProceeds + 1e-9) / best.price)),
    );
    let trimCount = 1;

    if (best.price >= 1) {
      if (candidates.length === 1) {
        trimCount = maxByUnused;
      } else {
        const second = candidates[1];
        if (!second || second.leaf === best.leaf) {
          trimCount = 1;
        } else {
          const secondPostDev =
            (second.leaf.value + second.price) / (investibleValue * second.leaf.targetWeight) - 1;
          const targetDenom = investibleValue * best.leaf.targetWeight;
          const delta = (secondPostDev + 1) * targetDenom - best.leaf.value;
          let k = delta <= 0 ? 1 : Math.max(1, Math.floor(delta / best.price));
          while (
            k > 1 &&
            (best.leaf.value + k * best.price) / targetDenom - 1 >= secondPostDev - 1e-12
          ) {
            k -= 1;
          }
          trimCount = Math.min(maxByUnused, k);
        }
      }
    }

    best.shares -= trimCount;
    best.holding.shares = cleanFloatNoise(best.holding.shares + trimCount);
    unusedSellProceeds = Math.max(0, cleanFloatNoise(unusedSellProceeds - trimCount * best.price));
  }

  const finalSells = tentativeSells.filter((s) => s.shares > 0);
  if (finalSells.length === 0) {
    return computeBuyOnly();
  }

  // Finalize clean snapshot and grouped orders from a fresh portfolio.
  const finalPortfolio = buildPortfolio(config, effectivePrices);
  const groupedSells = new Map<string, { shares: number; unitPrice: number }>();
  let totalSellProceedsRaw = 0;

  for (const sell of finalSells) {
    const h = finalPortfolio.holding(sell.holding.ticker);
    if (!h) continue;
    const proceeds = h.sellShares(sell.shares);
    h.shares = roundShares(h.shares);
    finalPortfolio.cashValue = cleanFloatNoise(finalPortfolio.cashValue + proceeds);
    totalSellProceedsRaw += proceeds;

    const existing = groupedSells.get(sell.holding.ticker);
    if (existing) {
      existing.shares += sell.shares;
    } else {
      groupedSells.set(sell.holding.ticker, { shares: sell.shares, unitPrice: sell.price });
    }
  }

  for (const [ticker, { shares }] of groupedBuys.entries()) {
    const h = finalPortfolio.holding(ticker);
    if (!h) continue;
    const spent = h.buyShares(shares);
    h.shares = roundShares(h.shares);
    finalPortfolio.cashValue = Math.max(0, cleanFloatNoise(finalPortfolio.cashValue - spent));
  }

  const afterSnapshot = finalPortfolio.snapshot(config);
  const sellOrders = buildSortedOrders(groupedSells, 'sell', config, leafPaths);
  const buyOrders = buildSortedOrders(groupedBuys, 'buy', config, leafPaths);
  const orders = [...sellOrders, ...buyOrders];

  const totalEstimatedSellProceeds = roundCash(totalSellProceedsRaw);
  const totalEstimatedSpend = roundCash(totalBuySpendRaw);
  const remainingCash = roundCash(finalPortfolio.cashValue);
  const remainingExcessCash =
    config.cashTarget === null
      ? remainingCash
      : roundCash(Math.max(0, cleanFloatNoise(remainingCash - config.cashTarget)));

  return {
    ok: true,
    plan: {
      startingCash,
      cashTarget: config.cashTarget,
      startingExcessCash,
      totalEstimatedSellProceeds,
      totalEstimatedSpend,
      remainingCash,
      remainingExcessCash,
      orders,
      beforeSnapshot,
      afterSnapshot,
    },
  };
}
