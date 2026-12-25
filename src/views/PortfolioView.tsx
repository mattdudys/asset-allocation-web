import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Pencil } from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { BandBar } from '../components/BandBar.tsx';
import { buildPortfolio } from '../domain/portfolio.ts';
import { flattenAssetClassSnapshots } from '../domain/snapshot.ts';
import type { AssetClassSnapshot, PortfolioConfig } from '../domain/types.ts';
import { formatCurrency, formatPercent, formatShares, formatSignedPercent } from '../format.ts';
import type { EffectivePricesResult } from '../quotes/resolvePrices.ts';
import type { ManualPrice } from '../quotes/types.ts';

interface PortfolioViewProps {
  portfolio: PortfolioConfig;
  effective: EffectivePricesResult;
  manualPrices: Record<string, ManualPrice>;
  lockedBySession: boolean;
  onOpenPriceOverride: (ticker: string) => void;
  onEditAllocation: () => void;
}

export function PortfolioView({
  portfolio,
  effective,
  manualPrices,
  lockedBySession,
  onOpenPriceOverride,
  onEditAllocation,
}: PortfolioViewProps) {
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set());

  const snapshotResult = useMemo(() => {
    if (effective.missingRequiredTickers.length > 0) {
      return { status: 'missing' as const, missing: effective.missingRequiredTickers };
    }
    const built = buildPortfolio(portfolio, effective.prices);
    if (built.investibleValue <= 0) {
      return { status: 'zero' as const };
    }
    return { status: 'ok' as const, snapshot: built.snapshot(portfolio) };
  }, [portfolio, effective.prices, effective.missingRequiredTickers]);

  const toggleCollapse = (key: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderHeader = () => (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Portfolio</h1>
        <button
          type="button"
          onClick={onEditAllocation}
          disabled={lockedBySession}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <Pencil className="h-3.5 w-3.5" />
          Edit
        </button>
      </div>
      {lockedBySession && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Finish or cancel your active buying session before editing your allocation.</span>
        </div>
      )}
    </div>
  );

  if (snapshotResult.status === 'missing') {
    return (
      <div className="space-y-4">
        {renderHeader()}
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          Missing quotes for {snapshotResult.missing.join(', ')}. Refresh quotes on Invest or tap a
          ticker below to set a manual price:
          <div className="mt-3 flex flex-wrap gap-2">
            {snapshotResult.missing.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => onOpenPriceOverride(t)}
                className="min-h-[44px] rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-900 dark:bg-slate-900 dark:text-amber-200"
              >
                Set {t}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (snapshotResult.status === 'zero') {
    return (
      <div className="space-y-4">
        {renderHeader()}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          Add holdings or excess cash above your cash target to view allocation percentages and 5/25
          rebalance bands.
        </div>
      </div>
    );
  }

  const { snapshot } = snapshotResult;
  const leaves = flattenAssetClassSnapshots(snapshot.root).filter((n) => !n.isComposite);
  const outOfBandCount = leaves.filter((n) => n.underweight || n.overweight).length;

  const renderNode = (node: AssetClassSnapshot, idx = 0) => {
    const key = `${node.path.join(' / ')}#${idx}`;
    const isCollapsed = collapsedPaths.has(key);

    if (node.depth === 0) {
      return (
        <div key={key} className="space-y-2.5">
          {node.children.map((child, childIdx) => renderNode(child, childIdx))}
        </div>
      );
    }

    const badgeLabel = node.underweight ? 'Under' : node.overweight ? 'Over' : 'In Band';
    const badgeTone = node.underweight ? 'amber' : node.overweight ? 'rose' : 'emerald';
    const isTopLevel = node.depth === 1;

    return (
      <div
        key={key}
        className={
          isTopLevel
            ? 'rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900'
            : 'border-t border-slate-100 pt-2.5 first:border-t-0 first:pt-0 dark:border-slate-800'
        }
      >
        <button
          type="button"
          aria-expanded={!isCollapsed}
          onClick={() => toggleCollapse(key)}
          className="w-full space-y-2 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              )}
              <span
                className={`truncate ${
                  node.isComposite ? 'text-sm font-bold' : 'text-sm font-semibold'
                }`}
              >
                {node.name}
              </span>
              {!node.isComposite && node.allowSell && (
                <Badge tone="violet" variant="tag">
                  Sellable
                </Badge>
              )}
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums">
              {formatCurrency(node.value)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 pl-5 text-xs tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              <strong className="text-slate-800 dark:text-slate-100">
                {formatPercent(node.actualWeight)}
              </strong>{' '}
              / {formatPercent(node.targetWeight)}
            </span>
            <Badge tone={badgeTone} variant="pill">
              {badgeLabel} · {formatSignedPercent(node.fractionalDeviation, 0)}
            </Badge>
          </div>

          <div className="pl-5">
            <BandBar
              name={node.name}
              actualWeight={node.actualWeight}
              targetWeight={node.targetWeight}
              minTargetWeight={node.minTargetWeight}
              maxTargetWeight={node.maxTargetWeight}
              rebalanceBand={node.rebalanceBand}
              underweight={node.underweight}
              overweight={node.overweight}
            />
          </div>
        </button>

        {!isCollapsed && !node.isComposite && node.holdings.length > 0 && (
          <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100 pt-1 dark:divide-slate-800 dark:border-slate-800">
            {node.holdings.map((h) => {
              const manualEntry = manualPrices[h.ticker];
              const hasValidManual =
                manualEntry !== undefined &&
                Number.isFinite(manualEntry.price) &&
                manualEntry.price > 0;
              const isManual = effective.sources[h.ticker] === 'manual' || hasValidManual;
              const displayPrice = h.price ?? (hasValidManual ? manualEntry.price : null);
              return (
                <div
                  key={h.ticker}
                  className="flex items-center justify-between gap-2 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {h.ticker}
                      </span>
                      {h.isPrimaryBuyTarget && (
                        <Badge tone="emerald" variant="tag" className="font-bold">
                          #1 BUY
                        </Badge>
                      )}
                      {isManual && (
                        <Badge tone="sky" variant="tag">
                          {manualEntry?.fixed ? 'Fixed' : 'Manual'}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 tabular-nums text-slate-500 dark:text-slate-400">
                      {formatShares(h.shares)} sh
                    </p>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {formatCurrency(h.value)}
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenPriceOverride(h.ticker)}
                      className="-my-2 -mr-2 inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs font-medium text-emerald-700 underline decoration-emerald-500/60 underline-offset-2 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                    >
                      {displayPrice !== null ? `${formatCurrency(displayPrice)}/sh` : 'Set price'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!isCollapsed && node.isComposite && node.children.length > 0 && (
          <div className="mt-3 space-y-2.5 border-l-2 border-slate-200 pl-3 dark:border-slate-800">
            {node.children.map((child, childIdx) => renderNode(child, childIdx))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {renderHeader()}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm tabular-nums dark:border-slate-800 dark:bg-slate-900">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Value</p>
          <p className="mt-0.5 text-3xl font-bold tracking-tight">
            {formatCurrency(snapshot.value)}
          </p>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Invested</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {formatCurrency(snapshot.root.value)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Cash</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {formatCurrency(snapshot.cash)}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Target {snapshot.cashTarget === null ? 'None' : formatCurrency(snapshot.cashTarget)}
            </p>
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Excess Cash</p>
            <p
              className={`mt-0.5 truncate text-xs font-semibold ${
                snapshot.excessCash > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatCurrency(snapshot.excessCash)}
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Asset Classes
          </h2>
          <Badge variant="pill" tone={outOfBandCount === 0 ? 'emerald' : 'amber'}>
            {outOfBandCount === 0 ? 'All in band' : `${outOfBandCount} out of band`}
          </Badge>
        </div>
        {renderNode(snapshot.root)}
      </section>
    </div>
  );
}
