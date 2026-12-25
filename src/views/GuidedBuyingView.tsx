import { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Circle, Copy, RotateCcw, SkipForward } from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import type { PortfolioConfig } from '../domain/types.ts';
import { formatCurrency, formatShares } from '../format.ts';
import type { BuyingSession } from '../state/schema.ts';

interface GuidedBuyingViewProps {
  session: BuyingSession;
  portfolio: PortfolioConfig;
  onMarkBought: (ticker: string) => void;
  onSkip: (ticker: string) => void;
  onSelectStep: (ticker: string) => void;
  onUndoBuy: (tradeLogId: string) => void;
  onFinish: () => void;
  onCancel: () => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand copy fallback.
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function GuidedBuyingView({
  session,
  portfolio,
  onMarkBought,
  onSkip,
  onSelectStep,
  onUndoBuy,
  onFinish,
  onCancel,
}: GuidedBuyingViewProps) {
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [buttonCooldown, setButtonCooldown] = useState(false);
  const [copiedTicker, setCopiedTicker] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    side: 'buy' | 'sell';
    ticker: string;
    shares: number;
    tradeLogId: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activePillRef = useRef<HTMLButtonElement | null>(null);
  const prevBoughtIdsRef = useRef<Map<string, string>>(
    new Map(
      session.steps
        .filter((s) => s.status === 'bought' && s.tradeLogId)
        .map((s) => [s.ticker, s.tradeLogId as string]),
    ),
  );

  // Detect newly completed step to show ephemeral 5s Undo toast.
  useEffect(() => {
    for (const step of session.steps) {
      if (
        step.status === 'bought' &&
        step.tradeLogId &&
        !prevBoughtIdsRef.current.has(step.ticker)
      ) {
        prevBoughtIdsRef.current.set(step.ticker, step.tradeLogId);
        setToast({
          side: step.side === 'sell' ? 'sell' : 'buy',
          ticker: step.ticker,
          shares: step.plannedShares,
          tradeLogId: step.tradeLogId,
        });
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(null), 5000);
      } else if (step.status !== 'bought' && prevBoughtIdsRef.current.has(step.ticker)) {
        prevBoughtIdsRef.current.delete(step.ticker);
      }
    }
  }, [session.steps]);

  useEffect(() => {
    activePillRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [session.currentStepIndex]);

  useEffect(() => {
    setCopiedTicker(null);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, [session.currentStepIndex]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyTicker = async (ticker: string) => {
    const ok = await copyTextToClipboard(ticker);
    if (!ok) return;
    setCopiedTicker(ticker);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedTicker(null), 1500);
  };

  const handleMarkBought = (ticker: string) => {
    if (buttonCooldown) return;
    onMarkBought(ticker);
    // 350ms double-tap guard prevents accidentally marking the next step completed.
    setButtonCooldown(true);
    if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = setTimeout(() => setButtonCooldown(false), 350);
  };

  const handleUndoToast = (tradeLogId: string) => {
    setToast(null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    onUndoBuy(tradeLogId);
  };

  const hasSellSteps = session.steps.some((s) => s.side === 'sell');
  const currentStep =
    session.currentStepIndex !== null ? session.steps[session.currentStepIndex] : undefined;
  const isCurrentSell = currentStep?.side === 'sell';
  const completedSteps = session.steps.filter((s) => s.status === 'bought');
  const soldSteps = completedSteps.filter((s) => s.side === 'sell');
  const boughtOnlySteps = completedSteps.filter((s) => s.side !== 'sell');
  const skippedSteps = session.steps.filter((s) => s.status === 'skipped');
  const totalSharesSold = soldSteps.reduce((sum, s) => sum + s.plannedShares, 0);
  const totalSharesBought = boughtOnlySteps.reduce((sum, s) => sum + s.plannedShares, 0);
  const totalAmountSold = soldSteps.reduce((sum, s) => sum + s.estimatedAmount, 0);
  const totalAmountBought = boughtOnlySteps.reduce((sum, s) => sum + s.estimatedAmount, 0);

  const heroStripeClass =
    currentStep?.status === 'bought'
      ? 'border-t-emerald-600 dark:border-t-emerald-400'
      : currentStep?.status === 'skipped'
        ? 'border-t-amber-500 dark:border-t-amber-400'
        : isCurrentSell
          ? 'border-t-rose-600 dark:border-t-rose-400'
          : 'border-t-emerald-600 dark:border-t-emerald-400';

  const heroBadgeTone =
    currentStep?.status === 'bought'
      ? 'emerald'
      : currentStep?.status === 'skipped'
        ? 'amber'
        : isCurrentSell
          ? 'rose'
          : 'emerald';

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">
              {hasSellSteps ? 'Guided Rebalance' : 'Guided Buying'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {currentStep && session.currentStepIndex !== null
                ? `Step ${session.currentStepIndex + 1} of ${session.steps.length}`
                : 'Session Complete'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCancelConfirm(true)}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
        </header>

        {/* Segmented completion progress bar */}
        <div
          role="progressbar"
          aria-label="Session progress"
          aria-valuenow={completedSteps.length}
          aria-valuemin={0}
          aria-valuemax={session.steps.length}
          className="flex gap-1"
        >
          {session.steps.map((step, idx) => {
            const isActive = idx === session.currentStepIndex;
            const isStepSell = step.side === 'sell';
            const colorClass =
              step.status === 'bought'
                ? 'bg-emerald-600 dark:bg-emerald-400'
                : step.status === 'skipped'
                  ? 'bg-amber-500 dark:bg-amber-400'
                  : isActive
                    ? isStepSell
                      ? 'bg-rose-600 dark:bg-rose-400'
                      : 'bg-slate-900 dark:bg-slate-100'
                    : 'bg-slate-200 dark:bg-slate-800';
            return (
              <div
                key={step.ticker}
                className={`h-1.5 flex-1 rounded-full transition-colors ${colorClass}`}
              />
            );
          })}
        </div>
      </div>

      {/* Horizontally scrollable step pills */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto py-1">
        {session.steps.map((step, idx) => {
          const isActive = idx === session.currentStepIndex;
          const isStepSell = step.side === 'sell';
          const statusToneClass =
            step.status === 'bought'
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              : step.status === 'skipped'
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                : isStepSell
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                  : 'bg-slate-200/80 text-slate-800 dark:bg-slate-800 dark:text-slate-200';
          const statusLabel =
            step.status === 'bought'
              ? 'completed'
              : step.status === 'skipped'
                ? 'skipped'
                : isActive
                  ? 'current'
                  : 'pending';
          return (
            <button
              key={step.ticker}
              ref={isActive ? activePillRef : undefined}
              type="button"
              aria-current={isActive ? 'step' : undefined}
              onClick={() => onSelectStep(step.ticker)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${statusToneClass} ${
                isActive
                  ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-slate-100 dark:ring-offset-slate-950'
                  : ''
              }`}
            >
              <span>{idx + 1}</span>
              <span>{step.ticker}</span>
              {step.status === 'bought' ? (
                <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.6} />
              ) : step.status === 'skipped' ? (
                <SkipForward aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <Circle
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  fill={isActive ? 'currentColor' : 'none'}
                />
              )}
              <span className="sr-only"> {statusLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Main Step Card OR Completion Summary */}
      {currentStep ? (
        <section className="space-y-4">
          <div
            className={`rounded-3xl border border-slate-200 border-t-4 bg-white px-6 py-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 ${heroStripeClass}`}
          >
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {currentStep.leafAssetClassName}
            </p>
            <div className="mt-4 flex justify-center">
              <Badge tone={heroBadgeTone} variant="pill" className="px-3 uppercase tracking-widest">
                {currentStep.status === 'bought'
                  ? isCurrentSell
                    ? 'Sold'
                    : 'Bought'
                  : currentStep.status === 'skipped'
                    ? 'Skipped'
                    : isCurrentSell
                      ? 'Sell'
                      : 'Buy'}
              </Badge>
            </div>
            <button
              type="button"
              aria-label={`Copy ticker ${currentStep.ticker}`}
              onClick={() => void handleCopyTicker(currentStep.ticker)}
              className="mt-2 inline-flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl px-4 py-1.5 transition hover:bg-slate-100 active:scale-[0.98] dark:hover:bg-slate-800/80"
            >
              <span aria-hidden="true" className="w-5 shrink-0" />
              <span className="text-5xl font-extrabold tracking-tight">{currentStep.ticker}</span>
              {copiedTicker === currentStep.ticker ? (
                <Check
                  className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                  strokeWidth={2.6}
                />
              ) : (
                <Copy className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
              )}
            </button>
            <p
              role="status"
              aria-live="polite"
              className={`mt-0.5 min-h-[18px] text-[11px] font-medium ${
                copiedTicker === currentStep.ticker
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {copiedTicker === currentStep.ticker ? 'Copied!' : 'Tap ticker to copy'}
            </p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-700 dark:text-slate-200">
              {currentStep.plannedShares} share{currentStep.plannedShares === 1 ? '' : 's'}
            </p>

            <div className="mt-6 space-y-1 border-t border-slate-100 pt-4 text-xs tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <p>
                Est. {formatCurrency(currentStep.estimatedUnitPrice)}/sh · ~
                {isCurrentSell ? '+' : ''}
                {formatCurrency(currentStep.estimatedAmount)}
              </p>
              <p>
                {currentStep.status === 'bought'
                  ? `Saved shares: ${formatShares(portfolio.holdings[currentStep.ticker] ?? 0)}`
                  : isCurrentSell
                    ? `Current: ${formatShares(portfolio.holdings[currentStep.ticker] ?? 0)} → ${formatShares(Math.max(0, (portfolio.holdings[currentStep.ticker] ?? 0) - currentStep.plannedShares))} shares`
                    : `Current: ${formatShares(portfolio.holdings[currentStep.ticker] ?? 0)} → ${formatShares((portfolio.holdings[currentStep.ticker] ?? 0) + currentStep.plannedShares)} shares`}
              </p>
              {currentStep.status !== 'bought' && isCurrentSell && (
                <p className="pt-1 text-[11px] text-rose-600/90 dark:text-rose-400/90">
                  Sell first to free cash for buys. Your session stays saved if settlement takes
                  T+1.
                </p>
              )}
            </div>
          </div>

          {currentStep.status === 'bought' ? (
            <div className="space-y-2">
              {currentStep.tradeLogId && (
                <button
                  type="button"
                  onClick={() => handleUndoToast(currentStep.tradeLogId!)}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-amber-400 bg-amber-50 px-5 text-base font-semibold text-amber-900 transition active:scale-[0.98] dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                >
                  <RotateCcw className="h-4 w-4" />
                  {isCurrentSell ? 'Undo Sell' : 'Undo Buy'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const nextPending = session.steps.find((s) => s.status === 'pending');
                  if (nextPending) {
                    onSelectStep(nextPending.ticker);
                  } else {
                    onFinish();
                  }
                }}
                className="min-h-[44px] w-full rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {session.steps.some((s) => s.status === 'pending')
                  ? 'Back to Next Pending'
                  : 'Finish Session'}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={buttonCooldown}
                onClick={() => handleMarkBought(currentStep.ticker)}
                className={`inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl px-5 text-base font-bold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-60 ${
                  isCurrentSell
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                <Check className="h-5 w-5" strokeWidth={2.6} />
                {isCurrentSell
                  ? `Mark Sold (-${currentStep.plannedShares})`
                  : `Mark Bought (+${currentStep.plannedShares})`}
              </button>
              <button
                type="button"
                onClick={() => onSkip(currentStep.ticker)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl text-sm font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <SkipForward className="h-4 w-4" />
                {currentStep.status === 'skipped' ? 'Keep Skipped' : 'Skip for now'}
              </button>
            </div>
          )}

          <p className="text-center text-xs tabular-nums text-slate-500 dark:text-slate-400">
            Plan locked · Cash est: {formatCurrency(portfolio.cashValue)}
          </p>
        </section>
      ) : (
        <section className="space-y-4">
          <div className="rounded-3xl border border-emerald-200 bg-white px-6 py-8 text-center shadow-sm dark:border-emerald-900/60 dark:bg-slate-900">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500 animate-dialog-in" />
            <h2 className="mt-3 text-xl font-bold">All Done!</h2>
            <p className="mt-1 text-sm tabular-nums text-slate-600 dark:text-slate-300">
              {hasSellSteps
                ? `Sold ${totalSharesSold} share${totalSharesSold === 1 ? '' : 's'} (${soldSteps.length} ticker${soldSteps.length === 1 ? '' : 's'}, ~${formatCurrency(totalAmountSold)}) and bought ${totalSharesBought} share${totalSharesBought === 1 ? '' : 's'} (${boughtOnlySteps.length} ticker${boughtOnlySteps.length === 1 ? '' : 's'}, ~${formatCurrency(totalAmountBought)}).`
                : `Bought ${totalSharesBought} share${totalSharesBought === 1 ? '' : 's'} across ${boughtOnlySteps.length} ticker${boughtOnlySteps.length === 1 ? '' : 's'} (~${formatCurrency(totalAmountBought)}).`}
            </p>
            <p className="mt-2 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Estimated remaining cash: {formatCurrency(portfolio.cashValue)}
            </p>
            {skippedSteps.length > 0 && (
              <div className="mt-4 rounded-xl bg-amber-50 p-3 text-left text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <p className="font-semibold">
                  {skippedSteps.length} skipped — tap a pill above to trade:
                </p>
                <p className="mt-0.5">{skippedSteps.map((s) => s.ticker).join(', ')}</p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onFinish}
            className="min-h-[54px] w-full rounded-2xl bg-emerald-700 px-5 text-base font-bold text-white shadow-sm transition hover:bg-emerald-800 active:scale-[0.98]"
          >
            Done
          </button>
        </section>
      )}

      {/* Ephemeral 5s Undo Toast */}
      {toast && (
        <div
          role="status"
          style={{ bottom: 'calc(var(--bottom-nav-height) + 0.75rem)' }}
          className="fixed inset-x-0 z-40 mx-auto max-w-md px-4 animate-toast-in"
        >
          <div className="relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-slate-800">
            <span className="tabular-nums">
              {toast.side === 'sell' ? 'Sold' : 'Bought'} {toast.shares} {toast.ticker}
            </span>
            <button
              type="button"
              onClick={() => handleUndoToast(toast.tradeLogId)}
              className="min-h-[44px] rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950"
            >
              Undo
            </button>
            <div
              key={toast.tradeLogId}
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-1 origin-left bg-amber-400 animate-toast-countdown"
            />
          </div>
        </div>
      )}

      {showCancelConfirm && (
        <ConfirmDialog
          title={hasSellSteps ? 'Cancel rebalance session?' : 'Cancel buying session?'}
          description={
            hasSellSteps
              ? 'Trades already marked completed will stay saved in your holdings and History. Remaining pending steps will be cleared.'
              : 'Steps already marked bought will stay saved in your holdings and History. Remaining pending steps will be cleared.'
          }
          confirmLabel="End Session"
          destructive
          onConfirm={() => {
            setShowCancelConfirm(false);
            onCancel();
          }}
          onCancel={() => setShowCancelConfirm(false)}
        />
      )}
    </div>
  );
}
