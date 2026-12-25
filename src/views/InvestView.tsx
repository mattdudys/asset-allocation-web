import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, KeyRound, RefreshCw, X } from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { BandBar } from '../components/BandBar.tsx';
import { ToggleSwitch } from '../components/ToggleSwitch.tsx';
import { parseNonNegativeDecimal } from '../domain/parseNumeric.ts';
import { computeBuyPlan } from '../domain/portfolio.ts';
import { getRequiredTickers } from '../domain/requiredTickers.ts';
import { flattenAssetClassSnapshots } from '../domain/snapshot.ts';
import { hasAnySellableLeaf, type BuyPlan, type PortfolioConfig } from '../domain/types.ts';
import {
  formatClockTime,
  formatCurrency,
  formatPercent,
  formatShares,
  formatShortDate,
} from '../format.ts';
import { MARKET_CLOSED_AGE_MS, type EffectivePricesResult } from '../quotes/resolvePrices.ts';
import type { QuoteError } from '../quotes/types.ts';

interface InvestViewProps {
  portfolio: PortfolioConfig;
  quoteProvider: 'finnhub' | 'mock';
  hasApiKey: boolean;
  effective: EffectivePricesResult;
  isRefreshing: boolean;
  quoteErrors: QuoteError[];
  onRefresh: () => void;
  onCancelRefresh: () => void;
  onUpdateCashAndTarget: (cashValue: number, cashTarget: number | null) => void;
  onStartSession: (plan: BuyPlan) => void;
  onOpenPriceOverride: (ticker: string) => void;
  onGoToSettings: () => void;
  onSwitchToMock: () => void;
}

export function InvestView({
  portfolio,
  quoteProvider,
  hasApiKey,
  effective,
  isRefreshing,
  quoteErrors,
  onRefresh,
  onCancelRefresh,
  onUpdateCashAndTarget,
  onStartSession,
  onOpenPriceOverride,
  onGoToSettings,
  onSwitchToMock,
}: InvestViewProps) {
  const [editingCash, setEditingCash] = useState(false);
  const [cashText, setCashText] = useState('');
  const [targetText, setTargetText] = useState('');
  const [noTarget, setNoTarget] = useState(false);
  const [cashError, setCashError] = useState<string | null>(null);
  const [showBeforeAfter, setShowBeforeAfter] = useState(false);
  const [rebalanceEnabled, setRebalanceEnabled] = useState(false);

  const requiredTickers = useMemo(() => getRequiredTickers(portfolio), [portfolio]);
  const quotedCount = requiredTickers.length - effective.missingRequiredTickers.length;
  const hasSellable = useMemo(
    () => hasAnySellableLeaf(portfolio.assetClasses),
    [portfolio.assetClasses],
  );

  const planResult = useMemo(
    () =>
      computeBuyPlan(portfolio, effective.prices, {
        rebalance: hasSellable && rebalanceEnabled,
      }),
    [portfolio, effective.prices, hasSellable, rebalanceEnabled],
  );

  const overweightSellableLeaves = useMemo(() => {
    if (!planResult.ok) return [];
    return flattenAssetClassSnapshots(planResult.plan.beforeSnapshot.root).filter(
      (n) => !n.isComposite && n.allowSell && n.overweight,
    );
  }, [planResult]);

  const excessCash =
    portfolio.cashTarget === null
      ? portfolio.cashValue
      : Math.max(0, portfolio.cashValue - portfolio.cashTarget);

  const marketClosedHint =
    quoteProvider === 'finnhub' &&
    effective.oldestMarketTimestamp !== null &&
    Date.now() - effective.oldestMarketTimestamp > MARKET_CLOSED_AGE_MS;

  const isStale = effective.staleTickers.length > 0;
  const needsApiKey = quoteProvider === 'finnhub' && !hasApiKey;

  const beginEditCash = () => {
    setCashText(portfolio.cashValue.toFixed(2));
    setTargetText(portfolio.cashTarget === null ? '0.00' : portfolio.cashTarget.toFixed(2));
    setNoTarget(portfolio.cashTarget === null);
    setCashError(null);
    setEditingCash(true);
  };

  const handleSaveCash = (e: FormEvent) => {
    e.preventDefault();
    const parsedCash = parseNonNegativeDecimal(cashText);
    if (parsedCash === null) {
      setCashError('Enter a valid non-negative cash balance.');
      return;
    }
    let parsedTarget: number | null = null;
    if (!noTarget) {
      const t = parseNonNegativeDecimal(targetText);
      if (t === null) {
        setCashError('Enter a valid non-negative cash target.');
        return;
      }
      parsedTarget = t;
    }
    onUpdateCashAndTarget(parsedCash, parsedTarget);
    setEditingCash(false);
    setCashError(null);
  };

  const hasOrders = planResult.ok && planResult.plan.orders.length > 0;
  const hasSellOrders = planResult.ok && planResult.plan.orders.some((o) => o.side === 'sell');
  const sellOrderCount = planResult.ok
    ? planResult.plan.orders.filter((o) => o.side === 'sell').length
    : 0;
  const buyOrderCount = planResult.ok
    ? planResult.plan.orders.filter((o) => o.side === 'buy').length
    : 0;
  const canStart = hasOrders && !isRefreshing;
  const showStickyCta = !editingCash && hasOrders;

  const beforeLeaves = planResult.ok
    ? flattenAssetClassSnapshots(planResult.plan.beforeSnapshot.root).filter((n) => !n.isComposite)
    : [];
  const afterLeaves = planResult.ok
    ? flattenAssetClassSnapshots(planResult.plan.afterSnapshot.root).filter((n) => !n.isComposite)
    : [];

  return (
    <div className={`space-y-4 ${showStickyCta ? 'pb-[var(--sticky-cta-height)]' : ''}`}>
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Invest</h1>
      </header>

      {/* Cash Balance & Cash Target Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {editingCash ? (
          <form onSubmit={handleSaveCash} className="space-y-3">
            <div>
              <label
                htmlFor="cash-input"
                className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
              >
                Cash Balance ($)
              </label>
              <input
                id="cash-input"
                type="text"
                inputMode="decimal"
                value={cashText}
                aria-invalid={Boolean(cashError) || undefined}
                aria-describedby={cashError ? 'cash-error' : undefined}
                onChange={(e) => {
                  setCashText(e.target.value);
                  setCashError(null);
                }}
                autoFocus
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-lg font-semibold tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="target-input"
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Cash Target Reserve ($)
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={noTarget}
                    onChange={(e) => setNoTarget(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                  />
                  No target
                </label>
              </div>
              {!noTarget && (
                <input
                  id="target-input"
                  type="text"
                  inputMode="decimal"
                  value={targetText}
                  aria-invalid={Boolean(cashError) || undefined}
                  aria-describedby={cashError ? 'cash-error' : undefined}
                  onChange={(e) => {
                    setTargetText(e.target.value);
                    setCashError(null);
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                />
              )}
            </div>

            {cashError && (
              <p id="cash-error" role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {cashError}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingCash(false);
                  setCashError(null);
                }}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] flex-1 rounded-xl bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Save
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Cash Balance
                </p>
                <p className="text-3xl font-bold tracking-tight tabular-nums">
                  {formatCurrency(portfolio.cashValue)}
                </p>
              </div>
              <button
                type="button"
                onClick={beginEditCash}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Edit
              </button>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs tabular-nums dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">
                Target:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {portfolio.cashTarget === null ? 'None' : formatCurrency(portfolio.cashTarget)}
                </strong>
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Excess:{' '}
                <strong
                  className={
                    excessCash > 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-slate-200'
                  }
                >
                  {formatCurrency(excessCash)}
                </strong>
              </span>
            </div>
          </div>
        )}
      </section>

      {/* No API key CTA */}
      {needsApiKey && (
        <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Finnhub API key needed for live quotes</p>
              <p className="mt-0.5 text-amber-800/90 dark:text-amber-300/90">
                Paste your free Finnhub key in Settings, or switch to Mock Quotes to preview with
                offline prices.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onGoToSettings}
              className="min-h-[44px] flex-1 rounded-xl bg-amber-700 px-3 font-semibold text-white hover:bg-amber-800"
            >
              Add API Key
            </button>
            <button
              type="button"
              onClick={onSwitchToMock}
              className="min-h-[44px] flex-1 rounded-xl border border-amber-400 bg-white/70 px-3 font-medium text-amber-900 dark:border-amber-700 dark:bg-slate-900/50 dark:text-amber-200"
            >
              Use Mock Quotes
            </button>
          </div>
        </section>
      )}

      {/* Quote Freshness & Refresh Controls */}
      <section className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <p className="text-xs font-medium tabular-nums text-slate-700 dark:text-slate-200">
            Quotes: {quotedCount}/{requiredTickers.length}
            {effective.oldestFetchedAt !== null
              ? ` · Updated ${formatClockTime(effective.oldestFetchedAt)}`
              : ''}
          </p>
          {isRefreshing && (
            <p
              role="status"
              className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
            >
              <RefreshCw aria-hidden="true" className="h-3 w-3 motion-safe:animate-spin" />
              Refreshing quotes…
            </p>
          )}
          {isStale && (
            <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              Quotes stale (&gt;15 min) — refresh before buying
            </p>
          )}
          {effective.staleManualTickers.length > 0 && (
            <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              Manual price &gt;7d old: {effective.staleManualTickers.join(', ')}
            </p>
          )}
          {marketClosedHint && effective.oldestMarketTimestamp !== null && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Last trade {formatShortDate(effective.oldestMarketTimestamp)}
            </p>
          )}
        </div>
        {isRefreshing ? (
          <button
            type="button"
            onClick={onCancelRefresh}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
        ) : (
          <button
            type="button"
            disabled={needsApiKey}
            onClick={onRefresh}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        )}
      </section>

      {/* Quote Errors */}
      {quoteErrors.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {quoteErrors.map((err) => (
            <div
              key={`${err.ticker}-${err.code}`}
              className="flex items-center justify-between gap-2"
            >
              <span className="min-w-0 flex-1">{err.message}</span>
              {err.code === 'INVALID_KEY' ? (
                <button
                  type="button"
                  onClick={onGoToSettings}
                  className="min-h-[44px] shrink-0 rounded-lg bg-rose-600 px-3 font-semibold text-white"
                >
                  Settings
                </button>
              ) : err.code === 'UNSUPPORTED_SYMBOL' ||
                err.code === 'NOT_FOUND' ||
                err.code === 'INVALID_PRICE' ? (
                <button
                  type="button"
                  onClick={() => onOpenPriceOverride(err.ticker)}
                  className="min-h-[44px] shrink-0 rounded-lg border border-rose-400 bg-white px-3 font-semibold text-rose-700 dark:bg-slate-900 dark:text-rose-300"
                >
                  Set Price
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="min-h-[44px] shrink-0 rounded-lg border border-rose-400 bg-white px-3 font-semibold text-rose-700 dark:bg-slate-900 dark:text-rose-300"
                >
                  Retry
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Missing Required Tickers Guard (suppressed with skeleton during initial refresh) */}
      {!planResult.ok && planResult.reason === 'MISSING_PRICES' && isRefreshing && (
        <section
          role="status"
          aria-label="Loading quotes"
          className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900"
        >
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center justify-between px-4 py-3.5 motion-safe:animate-pulse"
            >
              <div className="space-y-2">
                <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-36 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
              <div className="space-y-2">
                <div className="ml-auto h-4 w-12 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="ml-auto h-3 w-16 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            </div>
          ))}
        </section>
      )}

      {!planResult.ok && planResult.reason === 'MISSING_PRICES' && !isRefreshing && (
        <section className="space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Missing prices for required tickers</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {planResult.missingTickers?.map((ticker) => (
              <button
                key={ticker}
                type="button"
                onClick={() => onOpenPriceOverride(ticker)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 font-medium text-amber-900 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                <span className="font-semibold">{ticker}</span>
                <span className="text-amber-700 dark:text-amber-400">Set Price</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!planResult.ok && planResult.reason !== 'MISSING_PRICES' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          {planResult.message}
        </section>
      )}

      {/* Rebalance Toggle Card (only shown when at least one leaf allows selling) */}
      {hasSellable && (
        <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <label
            htmlFor="rebalance-toggle"
            className="flex cursor-pointer items-center justify-between gap-3"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                Rebalance (sell eligible)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Trim overweight sellable asset classes back to target to fund underweight buys.
              </span>
            </span>
            <ToggleSwitch
              id="rebalance-toggle"
              checked={rebalanceEnabled}
              onChange={setRebalanceEnabled}
            />
          </label>
          {overweightSellableLeaves.length > 0 && !rebalanceEnabled && (
            <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              {overweightSellableLeaves.map((leaf) => (
                <p key={leaf.path.join('/')}>
                  {leaf.name} is over its 5/25 band ({formatPercent(leaf.actualWeight)} vs{' '}
                  {formatPercent(leaf.targetWeight)}) — turn on Rebalance to trim &amp; invest.
                </p>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Plan Preview */}
      {planResult.ok && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {hasSellOrders ? 'Rebalance Plan Preview' : 'Buy Plan Preview'}
            </h2>
            {planResult.plan.orders.length > 0 && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {hasSellOrders
                  ? `Sells first · ${planResult.plan.orders.length} step${planResult.plan.orders.length === 1 ? '' : 's'}`
                  : `Largest $ first · ${planResult.plan.orders.length} ticker${planResult.plan.orders.length === 1 ? '' : 's'}`}
              </span>
            )}
          </div>

          {planResult.plan.orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              {hasSellable && rebalanceEnabled && excessCash <= 0
                ? 'No rebalance trades needed right now. Sellable asset classes are at or below target (or overweight amount is below 1 share of an underweight holding).'
                : excessCash <= 0
                  ? 'No excess cash to invest right now. Cash is at or below your target buffer.'
                  : `Excess cash (${formatCurrency(excessCash)}) is below the price of 1 share of the most underweight holding.`}
            </div>
          ) : (
            <>
              <div
                className={`divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-opacity dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 ${
                  isRefreshing ? 'opacity-60' : ''
                }`}
              >
                {planResult.plan.orders.map((order) => {
                  const isSell = order.side === 'sell';
                  return (
                    <div
                      key={`${order.side}-${order.ticker}`}
                      className="flex items-center justify-between px-4 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold tracking-tight">{order.ticker}</span>
                          {isSell ? (
                            <Badge tone="rose" variant="tag" className="font-bold">
                              SELL
                            </Badge>
                          ) : (
                            hasSellOrders && (
                              <Badge tone="emerald" variant="tag" className="font-bold">
                                BUY
                              </Badge>
                            )
                          )}
                          <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {order.leafAssetClassName}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          ~{formatCurrency(order.unitPrice)}/sh ·{' '}
                          {formatShares(order.currentShares)} →{' '}
                          {formatShares(order.targetSharesAfter)}
                        </p>
                      </div>
                      <div className="shrink-0 pl-3 text-right tabular-nums">
                        <p
                          className={`text-base font-bold ${
                            isSell
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isSell ? `- ${order.shares}` : `× ${order.shares}`}
                        </p>
                        <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {isSell
                            ? `~+${formatCurrency(order.estimatedAmount)}`
                            : `~${formatCurrency(order.estimatedAmount)}`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-100 px-4 py-2.5 text-xs tabular-nums dark:bg-slate-900">
                {planResult.plan.totalEstimatedSellProceeds > 0 ? (
                  <div className="space-y-0.5">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Est. sells: </span>
                      <strong className="text-slate-900 dark:text-slate-100">
                        +{formatCurrency(planResult.plan.totalEstimatedSellProceeds)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Est. buys: </span>
                      <strong className="text-slate-900 dark:text-slate-100">
                        {formatCurrency(planResult.plan.totalEstimatedSpend)}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Total est: </span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {formatCurrency(planResult.plan.totalEstimatedSpend)}
                    </strong>
                  </div>
                )}
                <div className="text-right">
                  <span className="text-slate-500 dark:text-slate-400">Leftover: </span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatCurrency(planResult.plan.remainingCash)}
                  </strong>
                  {planResult.plan.cashTarget !== null && (
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      ({formatCurrency(planResult.plan.remainingExcessCash)} above{' '}
                      {formatCurrency(planResult.plan.cashTarget)} target)
                    </span>
                  )}
                </div>
              </div>

              {/* Before -> After Allocation Toggle */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  aria-expanded={showBeforeAfter}
                  aria-controls="before-after-allocation"
                  onClick={() => setShowBeforeAfter((v) => !v)}
                  className="flex min-h-[44px] w-full items-center justify-between px-4 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-offset-[-2px] dark:text-slate-200 dark:hover:bg-slate-800/60"
                >
                  <span>Before → After Allocation</span>
                  {showBeforeAfter ? (
                    <ChevronDown className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  )}
                </button>
                {showBeforeAfter && (
                  <div
                    id="before-after-allocation"
                    className="divide-y divide-slate-100 border-t border-slate-100 px-4 text-xs tabular-nums dark:divide-slate-800 dark:border-slate-800"
                  >
                    {beforeLeaves.map((b, idx) => {
                      const a = afterLeaves[idx];
                      if (!a) return null;
                      return (
                        <div key={`${b.path.join('/')}-${idx}`} className="space-y-1.5 py-2.5">
                          <div className="flex items-center justify-between">
                            <div className="min-w-0 pr-2">
                              <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                                {b.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Target {formatPercent(b.targetWeight)}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <span className="text-slate-500 dark:text-slate-400">
                                {formatPercent(b.actualWeight)}
                              </span>
                              <span className="mx-1 text-slate-500 dark:text-slate-400">→</span>
                              <span
                                className={
                                  a.underweight
                                    ? 'font-semibold text-amber-700 dark:text-amber-400'
                                    : a.overweight
                                      ? 'font-semibold text-rose-600 dark:text-rose-400'
                                      : 'font-semibold text-emerald-700 dark:text-emerald-400'
                                }
                              >
                                {formatPercent(a.actualWeight)}
                              </span>
                            </div>
                          </div>
                          <BandBar
                            name={a.name}
                            actualWeight={a.actualWeight}
                            previousWeight={b.actualWeight}
                            targetWeight={a.targetWeight}
                            minTargetWeight={a.minTargetWeight}
                            maxTargetWeight={a.maxTargetWeight}
                            rebalanceBand={a.rebalanceBand}
                            underweight={a.underweight}
                            overweight={a.overweight}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {showStickyCta && planResult.ok && (
        <div
          data-testid="sticky-buy-cta"
          style={{ bottom: 'var(--bottom-nav-height)' }}
          className="fixed inset-x-0 z-20 border-t border-slate-200/80 bg-slate-50/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95"
        >
          <div className="mx-auto max-w-md px-4 py-2.5">
            <button
              type="button"
              disabled={!canStart}
              onClick={() => onStartSession(planResult.plan)}
              className="flex min-h-[52px] w-full items-center justify-between rounded-2xl bg-emerald-700 px-5 text-white shadow-sm transition hover:bg-emerald-800 active:scale-[0.98] disabled:opacity-40"
            >
              <span className="text-base font-bold">
                {hasSellOrders ? 'Start Guided Rebalance' : 'Start Guided Buying'}
              </span>
              <span className="text-xs font-semibold tabular-nums text-emerald-50">
                {hasSellOrders
                  ? `${sellOrderCount} sell · ${buyOrderCount} buy · ~${formatCurrency(planResult.plan.totalEstimatedSpend)}`
                  : `${planResult.plan.orders.length} ticker${planResult.plan.orders.length === 1 ? '' : 's'} · ~${formatCurrency(planResult.plan.totalEstimatedSpend)}`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
