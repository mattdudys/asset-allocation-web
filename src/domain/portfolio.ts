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

    return new LeafAssetClass(node.name, node.targetWeight, holdings);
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

export function computeBuyPlan(
  config: PortfolioConfig,
  effectivePrices: Record<string, number>,
  maxIterations = DEFAULT_MAX_BUY_ITERATIONS,
): BuyPlanResult {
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

  const portfolio = buildPortfolio(config, effectivePrices);

  if (portfolio.investibleValue <= 0) {
    return {
      ok: false,
      reason: 'ZERO_INVESTIBLE_VALUE',
      message: 'Add existing holdings or excess cash above your cash target to calculate a plan.',
    };
  }

  const startingCash = roundCash(config.cashValue);
  const startingExcessCash = roundCash(portfolio.excessCash);
  const beforeSnapshot = portfolio.snapshot(config);

  let transactions: BuyTransaction[];
  try {
    transactions = portfolio.investExcessCash(maxIterations);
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

  const leafPaths = new Map<string, { leafName: string; path: string[] }>();
  collectLeafPaths(config.assetClasses, [], leafPaths);

  const grouped = new Map<string, { shares: number; unitPrice: number }>();
  for (const tx of transactions) {
    const existing = grouped.get(tx.ticker);
    if (existing) {
      existing.shares += tx.shares;
    } else {
      grouped.set(tx.ticker, { shares: tx.shares, unitPrice: tx.price });
    }
  }

  const orders: GroupedBuyOrder[] = [];
  for (const [ticker, { shares, unitPrice }] of grouped.entries()) {
    const meta = leafPaths.get(ticker) ?? { leafName: '', path: [] };
    const currentShares = config.holdings[ticker] ?? 0;
    orders.push({
      ticker,
      leafAssetClassName: meta.leafName,
      assetClassPath: meta.path,
      shares,
      unitPrice,
      estimatedAmount: roundCash(shares * unitPrice),
      currentShares,
      targetSharesAfter: roundShares(currentShares + shares),
    });
  }

  // Order largest dollar amount first; tie-break alphabetically by ticker.
  orders.sort((a, b) => {
    if (b.estimatedAmount !== a.estimatedAmount) {
      return b.estimatedAmount - a.estimatedAmount;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  const totalEstimatedSpend = roundCash(transactions.reduce((sum, tx) => sum + tx.price, 0));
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
      totalEstimatedSpend,
      remainingCash,
      remainingExcessCash,
      orders,
      beforeSnapshot,
      afterSnapshot,
    },
  };
}
