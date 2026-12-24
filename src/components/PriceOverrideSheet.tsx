import { useState, type FormEvent } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { parseNonNegativeDecimal } from '../domain/parseNumeric.ts';
import { formatCurrency } from '../format.ts';
import type { ManualPrice } from '../quotes/types.ts';

interface PriceOverrideSheetProps {
  ticker: string;
  currentPrice: number | null;
  existingManual: ManualPrice | undefined;
  onSave: (manualPrice: ManualPrice) => void;
  onClear: () => void;
  onClose: () => void;
}

export function PriceOverrideSheet({
  ticker,
  currentPrice,
  existingManual,
  onSave,
  onClear,
  onClose,
}: PriceOverrideSheetProps) {
  const initialValue = existingManual
    ? String(existingManual.price)
    : currentPrice !== null
      ? String(currentPrice)
      : '';
  const [priceText, setPriceText] = useState(initialValue);
  const [note, setNote] = useState(existingManual?.note ?? '');
  const [isFixed, setIsFixed] = useState(existingManual?.fixed === true);
  const [error, setError] = useState<string | null>(null);
  const [confirmedLowPrice, setConfirmedLowPrice] = useState(false);

  const parsedPrice = parseNonNegativeDecimal(priceText);
  const isSuspiciouslyLow = parsedPrice !== null && parsedPrice > 0 && parsedPrice < 1;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseNonNegativeDecimal(priceText);
    if (parsed === null || parsed <= 0) {
      setError('Enter a positive price greater than $0.00.');
      return;
    }
    if (parsed < 1 && !confirmedLowPrice) {
      setConfirmedLowPrice(true);
      setError(null);
      return;
    }
    onSave({
      price: parsed,
      updatedAt: Date.now(),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(isFixed ? { fixed: true } : {}),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="override-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl bg-white p-5 pb-8 shadow-2xl dark:bg-slate-900 safe-bottom"
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="override-title" className="text-lg font-semibold">
              Set Price for {ticker}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {existingManual?.fixed
                ? `Fixed price active (${formatCurrency(existingManual.price)})`
                : existingManual
                  ? `Manual override active (${formatCurrency(existingManual.price)})`
                  : 'Overrides live quote until cleared'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="override-price" className="mb-1 block text-sm font-medium">
              Price ($)
            </label>
            <input
              id="override-price"
              type="text"
              inputMode="decimal"
              value={priceText}
              onChange={(e) => {
                setPriceText(e.target.value);
                setConfirmedLowPrice(false);
                setError(null);
              }}
              placeholder="e.g. 542.30"
              autoFocus
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <label
            htmlFor="override-fixed"
            className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
          >
            <input
              id="override-fixed"
              type="checkbox"
              checked={isFixed}
              onChange={(e) => setIsFixed(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-emerald-600"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                Fixed price (never changes)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                For $1.00 money market funds or stable-NAV holdings — skips stale-price warnings.
              </span>
            </span>
          </label>

          <div>
            <label htmlFor="override-note" className="mb-1 block text-sm font-medium">
              Note <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="override-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Closing price from brokerage"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          {isSuspiciouslyLow && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                This price is under $1.00. Tap{' '}
                <strong>{confirmedLowPrice ? 'Confirm Low Price' : 'Save Override'}</strong> again
                if intentional.
              </span>
            </div>
          )}

          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              className="min-h-[48px] w-full rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              {confirmedLowPrice ? 'Confirm Low Price' : 'Save Override'}
            </button>
            <div className="flex gap-2">
              {existingManual && (
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    onClose();
                  }}
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Clear Override
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
