import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, KeyRound, RefreshCw, X } from 'lucide-react';
import { parseNonNegativeDecimal } from '../domain/parseNumeric.ts';
import { computeBuyPlan } from '../domain/portfolio.ts';
import { getRequiredTickers } from '../domain/requiredTickers.ts';
import { flattenAssetClassSnapshots } from '../domain/snapshot.ts';
import type { BuyPlan, PortfolioConfig } from '../domain/types.ts';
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

  const requiredTickers = useMemo(() => getRequiredTickers(portfolio), [portfolio]);
  const quotedCount = requiredTickers.length - effective.missingRequiredTickers.length;

  const planResult = useMemo(
    () => computeBuyPlan(portfolio, effective.prices),
    [portfolio, effective.prices],
  );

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

  const canStart =
    planResult.ok && planResult.plan.orders.length > 0 && !isRefreshing && excessCash > 0;
  const showStickyCta =
    !editingCash && planResult.ok && planResult.plan.orders.length > 0 && excessCash > 0;

  const beforeLeaves = planResult.ok
    ? flattenAssetClassSnapshots(planResult.plan.beforeSnapshot.root).filter((n) => !n.isComposite)
    : [];
  const afterLeaves = planResult.ok
    ? flattenAssetClassSnapshots(planResult.plan.afterSnapshot.root).filter((n) => !n.isComposite)
    : [];

  return (
    <div className={`space-y-4 ${showStickyCta ? 'pb-24' : ''}`}>
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Invest</h1>
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            quoteProvider === 'mock'
              ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
          }`}
        >
          {quoteProvider === 'mock' ? 'Mock Quotes' : 'Finnhub Live'}
        </span>
      </header>

      {/* Cash Balance & Cash Target Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {editingCash ? (
          <form onSubmit={handleSaveCash} className="space-y-3">
            <div>
              <label htmlFor="cash-input" className="mb-1 block text-xs font-medium text-slate-500">
                Cash Balance ($)
              </label>
              <input
                id="cash-input"
                type="text"
                inputMode="decimal"
                value={cashText}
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
                  onChange={(e) => {
                    setTargetText(e.target.value);
                    setCashError(null);
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                />
              )}
            </div>

            {cashError && <p className="text-xs text-rose-600 dark:text-rose-400">{cashError}</p>}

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
                className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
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
                      ? 'text-emerald-600 dark:text-emerald-400'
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
              className="min-h-[40px] flex-1 rounded-xl bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700"
            >
              Add API Key
            </button>
            <button
              type="button"
              onClick={onSwitchToMock}
              className="min-h-[40px] flex-1 rounded-xl border border-amber-400 bg-white/70 px-3 font-medium text-amber-900 dark:border-amber-700 dark:bg-slate-900/50 dark:text-amber-200"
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
          {isStale && (
            <p className="mt-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              Quotes stale (&gt;15 min) — refresh before buying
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
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
        ) : (
          <button
            type="button"
            disabled={needsApiKey}
            onClick={onRefresh}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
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
                  className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1.5 font-semibold text-white"
                >
                  Settings
                </button>
              ) : err.code === 'UNSUPPORTED_SYMBOL' ||
                err.code === 'NOT_FOUND' ||
                err.code === 'INVALID_PRICE' ? (
                <button
                  type="button"
                  onClick={() => onOpenPriceOverride(err.ticker)}
                  className="shrink-0 rounded-lg border border-rose-400 bg-white px-2.5 py-1.5 font-semibold text-rose-700 dark:bg-slate-900 dark:text-rose-300"
                >
                  Set Price
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="shrink-0 rounded-lg border border-rose-400 bg-white px-2.5 py-1.5 font-semibold text-rose-700 dark:bg-slate-900 dark:text-rose-300"
                >
                  Retry
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Missing Required Tickers Guard */}
      {!planResult.ok && planResult.reason === 'MISSING_PRICES' && (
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
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 font-medium text-amber-900 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                <span className="font-semibold">{ticker}</span>
                <span className="text-amber-600 dark:text-amber-400">Set Price</span>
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

      {/* Buy Plan Preview */}
      {planResult.ok && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              Buy Plan Preview
            </h2>
            {planResult.plan.orders.length > 0 && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Largest $ first · {planResult.plan.orders.length} ticker
                {planResult.plan.orders.length === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {excessCash <= 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              No excess cash to invest right now. Cash is at or below your target buffer.
            </div>
          ) : planResult.plan.orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              Excess cash ({formatCurrency(excessCash)}) is below the price of 1 share of the most
              underweight holding.
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {planResult.plan.orders.map((order) => (
                  <div key={order.ticker} className="flex items-center justify-between px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="text-base font-bold tracking-tight">{order.ticker}</span>
                        <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {order.leafAssetClassName}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        ~{formatCurrency(order.unitPrice)}/sh · {formatShares(order.currentShares)}{' '}
                        → {formatShares(order.targetSharesAfter)}
                      </p>
                    </div>
                    <div className="shrink-0 pl-3 text-right tabular-nums">
                      <p className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                        × {order.shares}
                      </p>
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        ~{formatCurrency(order.estimatedAmount)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-100 px-4 py-2.5 text-xs tabular-nums dark:bg-slate-900">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Total est: </span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatCurrency(planResult.plan.totalEstimatedSpend)}
                  </strong>
                </div>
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
                  onClick={() => setShowBeforeAfter((v) => !v)}
                  className="flex min-h-[44px] w-full items-center justify-between px-4 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60"
                >
                  <span>Before → After Allocation</span>
                  {showBeforeAfter ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {showBeforeAfter && (
                  <div className="divide-y divide-slate-100 border-t border-slate-100 px-4 text-xs tabular-nums dark:divide-slate-800 dark:border-slate-800">
                    {beforeLeaves.map((b, idx) => {
                      const a = afterLeaves[idx];
                      if (!a) return null;
                      return (
                        <div
                          key={b.path.join('/')}
                          className="flex items-center justify-between py-2.5"
                        >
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
                            <span className="mx-1 text-slate-400">→</span>
                            <span
                              className={
                                a.underweight
                                  ? 'font-semibold text-amber-600 dark:text-amber-400'
                                  : a.overweight
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : 'font-semibold text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {formatPercent(a.actualWeight)}
                            </span>
                          </div>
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
              className="flex min-h-[52px] w-full items-center justify-between rounded-2xl bg-emerald-600 px-5 text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-40"
            >
              <span className="text-base font-bold">Start Guided Buying</span>
              <span className="text-xs font-semibold tabular-nums text-emerald-100">
                {planResult.plan.orders.length} ticker
                {planResult.plan.orders.length === 1 ? '' : 's'} · ~
                {formatCurrency(planResult.plan.totalEstimatedSpend)}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
