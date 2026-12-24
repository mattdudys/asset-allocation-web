import { formatShares, formatShortDate } from '../format.ts';
import type { TradeLogEntry } from '../state/schema.ts';

interface HistoryViewProps {
  history: TradeLogEntry[];
}

export function HistoryView({ history }: HistoryViewProps) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">History</h1>

      <section className="space-y-2">
        {history.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            No purchases logged yet.
          </div>
        ) : (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Read-only trade log. To correct older sessions, update cash on Invest and share counts
              on Holdings.
            </p>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {history.map((entry) => {
                const isSell = entry.side === 'sell';
                return (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between px-4 py-3 text-sm ${
                      entry.undone ? 'opacity-55' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p
                          className={`font-semibold tabular-nums ${entry.undone ? 'line-through' : ''}`}
                        >
                          {isSell ? '-' : '+'}
                          {formatShares(entry.shares)} {entry.ticker}
                        </p>
                        {isSell && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                            Sell
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatShortDate(entry.date)}
                      </p>
                    </div>
                    {entry.undone && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Undone
                      </span>
                    )}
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
