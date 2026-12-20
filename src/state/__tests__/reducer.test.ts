import { describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../../domain/demoPortfolio.ts';
import { computeBuyPlan } from '../../domain/portfolio.ts';
import { DEMO_MOCK_PRICES } from '../../quotes/mockProvider.ts';
import { appReducer } from '../reducer.ts';
import { createDefaultState, type AppStateV1 } from '../schema.ts';

function readyDemoState(): AppStateV1 {
  const planResult = computeBuyPlan(DEMO_PORTFOLIO, DEMO_MOCK_PRICES);
  if (!planResult.ok) throw new Error(planResult.message);
  return {
    ...createDefaultState(),
    portfolio: DEMO_PORTFOLIO,
    settings: { ...createDefaultState().settings, quoteProvider: 'mock' },
  };
}

describe('appReducer Guided Buying lifecycle (Option B)', () => {
  it('test_reducer_startMarkBoughtSkipSelectUndoAndFinishFlow', () => {
    const base = readyDemoState();
    const planResult = computeBuyPlan(DEMO_PORTFOLIO, DEMO_MOCK_PRICES);
    expect(planResult.ok).toBe(true);
    if (!planResult.ok) return;

    // START_SESSION locks the 4-step plan; second call is idempotent no-op.
    const started = appReducer(base, {
      type: 'START_SESSION',
      plan: planResult.plan,
      sessionId: 's1',
    });
    expect(appReducer(started, { type: 'START_SESSION', plan: planResult.plan })).toBe(started);
    expect(started.activeSession?.steps.map((s) => s.ticker)).toEqual([
      'VTEB',
      'VYMI',
      'VSS',
      'VIOV',
    ]);

    // MARK_BOUGHT on VTEB (+83 shares, -$4,145.85 => $5,854.15 remaining cash).
    const afterBuy1 = appReducer(started, {
      type: 'MARK_BOUGHT',
      ticker: 'VTEB',
      tradeLogId: 't1',
      nowIso: '2026-12-19T12:00:00Z',
    });
    expect(afterBuy1.portfolio?.holdings.VTEB).toBe(400); // 317 + 83
    expect(afterBuy1.portfolio?.cashValue).toBe(5854.15);
    expect(afterBuy1.activeSession?.currentStepIndex).toBe(1);
    expect(afterBuy1.history[0]?.cashDeducted).toBe(4145.85);

    // Double-tap idempotency on already-bought step.
    expect(appReducer(afterBuy1, { type: 'MARK_BOUGHT', ticker: 'VTEB' })).toBe(afterBuy1);

    // In-session UNDO_BUY restores exact shares, cashDeducted, and focuses VTEB.
    const undone = appReducer(afterBuy1, { type: 'UNDO_BUY', tradeLogId: 't1' });
    expect(undone.portfolio?.holdings.VTEB).toBe(317);
    expect(undone.portfolio?.cashValue).toBe(10000);
    expect(undone.activeSession?.currentStepIndex).toBe(0);
    expect(undone.activeSession?.steps[0]?.status).toBe('pending');
    expect(undone.history[0]?.undone).toBe(true);

    // Mid-session edits are blocked.
    expect(
      appReducer(afterBuy1, { type: 'UPDATE_CASH_AND_TARGET', cashValue: 1, cashTarget: 0 }),
    ).toBe(afterBuy1);
    expect(appReducer(afterBuy1, { type: 'UPDATE_HOLDING_SHARES', ticker: 'VOO', shares: 1 })).toBe(
      afterBuy1,
    );
    expect(appReducer(afterBuy1, { type: 'SET_QUOTE_PROVIDER', provider: 'finnhub' })).toBe(
      afterBuy1,
    );

    // FINISH_SESSION clears session but keeps confirmed buys; post-session UNDO_BUY is a no-op (Option B).
    const finished = appReducer(afterBuy1, { type: 'FINISH_SESSION' });
    expect(finished.activeSession).toBeNull();
    expect(finished.portfolio?.holdings.VTEB).toBe(400);
    expect(appReducer(finished, { type: 'UNDO_BUY', tradeLogId: 't1' })).toBe(finished);
  });

  it('test_reducer_setQuoteProviderClearsCachedQuotesAndPreservesManualPrices', () => {
    const state: AppStateV1 = {
      ...readyDemoState(),
      quotes: { VOO: { ticker: 'VOO', price: 542.3, fetchedAt: 1000, source: 'mock' } },
      manualPrices: { SUB: { price: 105, updatedAt: 1000 } },
    };

    const switched = appReducer(state, { type: 'SET_QUOTE_PROVIDER', provider: 'finnhub' });

    expect(switched.settings.quoteProvider).toBe('finnhub');
    expect(switched.quotes).toEqual({});
    expect(switched.manualPrices.SUB?.price).toBe(105);
  });
});
