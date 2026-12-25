import { History } from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { formatClockTime, formatCurrency, formatShares, formatShortDate } from '../format.ts';
import type { TradeLogEntry } from '../state/schema.ts';

interface HistoryViewProps {
  history: TradeLogEntry[];
  onGoToInvest?: () => void;
}

interface SessionGroup {
  key: string;
  sessionId: string;
  date: string;
  entries: TradeLogEntry[];
  boughtTotal: number;
  soldTotal: number;
  activeCount: number;
}

function groupConsecutiveSessions(history: TradeLogEntry[]): SessionGroup[] {
  const groups: SessionGroup[] = [];
  for (const entry of history) {
    const prev = groups[groups.length - 1];
    if (prev && prev.sessionId === entry.sessionId) {
      prev.entries.push(entry);
      if (!entry.undone) {
        prev.activeCount += 1;
        if (entry.side === 'sell') {
          prev.soldTotal += entry.cashProceeds ?? 0;
        } else {
          prev.boughtTotal += entry.cashDeducted;
        }
      }
    } else {
      const isSell = entry.side === 'sell';
      groups.push({
        key: `${entry.sessionId}-${entry.id}`,
        sessionId: entry.sessionId,
        date: entry.date,
        entries: [entry],
        boughtTotal: !entry.undone && !isSell ? entry.cashDeducted : 0,
        soldTotal: !entry.undone && isSell ? (entry.cashProceeds ?? 0) : 0,
        activeCount: entry.undone ? 0 : 1,
      });
    }
  }
  return groups;
}

export function HistoryView({ history, onGoToInvest }: HistoryViewProps) {
  const groups = groupConsecutiveSessions(history);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">History</h1>

      <section className="space-y-3">
        {history.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800">
              <History aria-hidden="true" className="h-6 w-6 text-slate-500 dark:text-slate-400" />
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              No trades logged yet
            </h2>
            <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
              Complete a Guided Buying or Rebalance session on Invest to see your trade log here.
            </p>
            {onGoToInvest && (
              <button
                type="button"
                onClick={onGoToInvest}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.98]"
              >
                Go to Invest
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Read-only trade log. To correct older sessions, update cash on Invest and share counts
              on Holdings.
            </p>
            <div className="space-y-3">
              {groups.map((group) => {
                const tradeCountLabel = `${group.entries.length} trade${group.entries.length === 1 ? '' : 's'}`;
                const summaryText =
                  group.activeCount === 0
                    ? 'All undone'
                    : group.soldTotal > 0 && group.boughtTotal > 0
                      ? `Sold ~${formatCurrency(group.soldTotal)} · Bought ~${formatCurrency(group.boughtTotal)}`
                      : group.soldTotal > 0
                        ? `Sold ~${formatCurrency(group.soldTotal)}`
                        : `~${formatCurrency(group.boughtTotal)}`;

                return (
                  <div
                    key={group.key}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2 text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-800/40">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {formatShortDate(group.date)}{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          · {tradeCountLabel}
                        </span>
                      </span>
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {summaryText}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {group.entries.map((entry) => {
                        const isSell = entry.side === 'sell';
                        const parsedMs = Date.parse(entry.date);
                        const timeLabel = Number.isFinite(parsedMs)
                          ? formatClockTime(parsedMs)
                          : null;
                        const dollarAmount = isSell
                          ? (entry.cashProceeds ?? 0) > 0
                            ? `~+${formatCurrency(entry.cashProceeds ?? 0)}`
                            : null
                          : entry.cashDeducted > 0
                            ? `~-${formatCurrency(entry.cashDeducted)}`
                            : null;

                        return (
                          <div
                            key={entry.id}
                            className={`flex items-center justify-between gap-3 px-4 py-3 text-sm ${
                              entry.undone ? 'opacity-55' : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p
                                  className={`font-semibold tabular-nums ${
                                    entry.undone ? 'line-through' : ''
                                  }`}
                                >
                                  <span
                                    className={
                                      entry.undone
                                        ? ''
                                        : isSell
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                    }
                                  >
                                    {isSell ? '-' : '+'}
                                    {formatShares(entry.shares)}
                                  </span>{' '}
                                  <span className="text-slate-900 dark:text-slate-100">
                                    {entry.ticker}
                                  </span>
                                </p>
                                {isSell && (
                                  <Badge tone="rose" variant="tag">
                                    Sell
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {timeLabel ?? formatShortDate(entry.date)}
                              </p>
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-1">
                              {dollarAmount && (
                                <span
                                  className={`text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 ${
                                    entry.undone ? 'line-through' : ''
                                  }`}
                                >
                                  {dollarAmount}
                                </span>
                              )}
                              {entry.undone && (
                                <Badge tone="slate" variant="pill">
                                  Undone
                                </Badge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
