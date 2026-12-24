import { describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../../domain/demoPortfolio.ts';
import { computeBuyPlan } from '../../domain/portfolio.ts';
import type { PortfolioConfig } from '../../domain/types.ts';
import { DEMO_MOCK_PRICES } from '../../quotes/mockProvider.ts';
import { appReducer } from '../reducer.ts';
import { createDefaultState, getActiveAccount, type AppStateV2 } from '../schema.ts';
import type { BackupPayloadV2 } from '../storage.ts';

const IRA_PORTFOLIO: PortfolioConfig = {
  cashValue: 2500,
  cashTarget: 500,
  holdings: { VTI: 10, VXUS: 10 },
  assetClasses: [
    { name: 'US Equity', targetWeight: 0.7, holdings: ['VTI'] },
    { name: 'International Equity', targetWeight: 0.3, holdings: ['VXUS'] },
  ],
};

const SIMPLE_VOO_PORTFOLIO: PortfolioConfig = {
  cashValue: 1000,
  cashTarget: 0,
  holdings: { VOO: 5 },
  assetClasses: [{ name: 'US Equity', targetWeight: 1.0, holdings: ['VOO'] }],
};

function readyDemoState(): AppStateV2 {
  const base = createDefaultState();
  return {
    ...base,
    accounts: [
      {
        id: 'acct-demo',
        name: 'Demo Portfolio',
        portfolio: DEMO_PORTFOLIO,
        activeSession: null,
        history: [],
      },
    ],
    activeAccountId: 'acct-demo',
    settings: { ...base.settings, quoteProvider: 'mock' },
  };
}

describe('appReducer Guided Buying & Multi-Account lifecycle', () => {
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
    expect(getActiveAccount(started)?.activeSession?.steps.map((s) => s.ticker)).toEqual([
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
    expect(getActiveAccount(afterBuy1)?.portfolio.holdings.VTEB).toBe(400); // 317 + 83
    expect(getActiveAccount(afterBuy1)?.portfolio.cashValue).toBe(5854.15);
    expect(getActiveAccount(afterBuy1)?.activeSession?.currentStepIndex).toBe(1);
    expect(getActiveAccount(afterBuy1)?.history[0]?.cashDeducted).toBe(4145.85);

    // Double-tap idempotency on already-bought step.
    expect(appReducer(afterBuy1, { type: 'MARK_BOUGHT', ticker: 'VTEB' })).toBe(afterBuy1);

    // In-session UNDO_BUY restores exact shares, cashDeducted, and focuses VTEB.
    const undone = appReducer(afterBuy1, { type: 'UNDO_BUY', tradeLogId: 't1' });
    expect(getActiveAccount(undone)?.portfolio.holdings.VTEB).toBe(317);
    expect(getActiveAccount(undone)?.portfolio.cashValue).toBe(10000);
    expect(getActiveAccount(undone)?.activeSession?.currentStepIndex).toBe(0);
    expect(getActiveAccount(undone)?.activeSession?.steps[0]?.status).toBe('pending');
    expect(getActiveAccount(undone)?.history[0]?.undone).toBe(true);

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
    expect(getActiveAccount(finished)?.activeSession).toBeNull();
    expect(getActiveAccount(finished)?.portfolio.holdings.VTEB).toBe(400);
    expect(appReducer(finished, { type: 'UNDO_BUY', tradeLogId: 't1' })).toBe(finished);
  });

  it('test_reducer_addSelectRenameDeleteAccountsWithIsolatedSessionsAndHistory', () => {
    const base = readyDemoState();
    const demoPlan = computeBuyPlan(DEMO_PORTFOLIO, DEMO_MOCK_PRICES);
    expect(demoPlan.ok).toBe(true);
    if (!demoPlan.ok) return;

    // Start a session & buy VTEB in Account 1 (Demo).
    const boughtInDemo = appReducer(
      appReducer(base, { type: 'START_SESSION', plan: demoPlan.plan, sessionId: 's-demo' }),
      { type: 'MARK_BOUGHT', ticker: 'VTEB', tradeLogId: 't-demo', nowIso: '2026-12-22T00:00:00Z' },
    );

    // Add Account 2 (IRA) and verify active switch + strict isolation.
    const withIra = appReducer(boughtInDemo, {
      type: 'ADD_ACCOUNT',
      accountId: 'acct-ira',
      name: 'Roth IRA',
      config: IRA_PORTFOLIO,
    });
    expect(withIra.accounts).toHaveLength(2);
    expect(withIra.activeAccountId).toBe('acct-ira');
    expect(getActiveAccount(withIra)?.activeSession).toBeNull();
    expect(getActiveAccount(withIra)?.history).toEqual([]);

    // Global provider switch is blocked while ANY account has an active session.
    expect(appReducer(withIra, { type: 'SET_QUOTE_PROVIDER', provider: 'finnhub' })).toBe(withIra);

    // Explicit accountId share update targets Account 2 even if we check Account 1 stays unchanged.
    const updatedIraShares = appReducer(withIra, {
      type: 'UPDATE_HOLDING_SHARES',
      accountId: 'acct-ira',
      ticker: 'VTI',
      shares: 12,
    });
    expect(updatedIraShares.accounts[1]?.portfolio.holdings.VTI).toBe(12);
    expect(updatedIraShares.accounts[0]?.portfolio.holdings.VTI).toBe(3);

    // Rename Account 1 and verify switch back retains session and history.
    const renamed = appReducer(updatedIraShares, {
      type: 'RENAME_ACCOUNT',
      accountId: 'acct-demo',
      name: 'Brokerage',
    });
    const backToDemo = appReducer(renamed, { type: 'SELECT_ACCOUNT', accountId: 'acct-demo' });
    expect(getActiveAccount(backToDemo)?.name).toBe('Brokerage');
    expect(getActiveAccount(backToDemo)?.activeSession?.id).toBe('s-demo');
    expect(getActiveAccount(backToDemo)?.history).toHaveLength(1);

    // Delete active account falls back to remaining account.
    const afterDelete = appReducer(backToDemo, { type: 'DELETE_ACCOUNT', accountId: 'acct-demo' });
    expect(afterDelete.accounts).toHaveLength(1);
    expect(afterDelete.activeAccountId).toBe('acct-ira');
  });

  it('test_reducer_importPortfolioPreservesManualPricesNeededByOtherAccount', () => {
    const withTwoAccounts = appReducer(readyDemoState(), {
      type: 'ADD_ACCOUNT',
      accountId: 'acct-ira',
      name: 'Roth IRA',
      config: IRA_PORTFOLIO,
    });
    const withManualPrices: AppStateV2 = {
      ...withTwoAccounts,
      manualPrices: {
        SUB: { price: 105, updatedAt: 1000 }, // only in Demo account
        VXUS: { price: 62, updatedAt: 1000 }, // only in IRA account
        ORPHAN: { price: 10, updatedAt: 1000 }, // in neither
      },
    };

    // Replacing active account (IRA) with VOO-only removes VXUS and ORPHAN, keeps SUB for Demo!
    const imported = appReducer(withManualPrices, {
      type: 'IMPORT_PORTFOLIO',
      config: SIMPLE_VOO_PORTFOLIO,
    });

    expect(imported.manualPrices.SUB?.price).toBe(105);
    expect(imported.manualPrices.VXUS).toBeUndefined();
    expect(imported.manualPrices.ORPHAN).toBeUndefined();
  });

  it('test_reducer_restoreBackupReplacesAccountsAndPreservesApiKey', () => {
    const initial: AppStateV2 = {
      ...readyDemoState(),
      quotes: { VOO: { ticker: 'VOO', price: 542.3, fetchedAt: 1000, source: 'mock' } },
      settings: {
        quoteProvider: 'mock',
        finnhubApiKey: 'preserve-me',
        dismissedInstallBanner: true,
      },
    };
    const backup: BackupPayloadV2 = {
      app: 'asset-allocation-web',
      schemaVersion: 2,
      exportedAt: '2026-12-22T00:00:00Z',
      accounts: [
        {
          id: 'acct-ira',
          name: 'Roth IRA',
          portfolio: IRA_PORTFOLIO,
          activeSession: null,
          history: [],
        },
      ],
      activeAccountId: 'acct-ira',
      manualPrices: { VXUS: { price: 64, updatedAt: 2000 } },
      quoteProvider: 'finnhub',
    };

    const restored = appReducer(initial, { type: 'RESTORE_BACKUP', backup });

    expect(restored.accounts).toHaveLength(1);
    expect(restored.activeAccountId).toBe('acct-ira');
    expect(restored.quotes).toEqual({});
    expect(restored.manualPrices.VXUS?.price).toBe(64);
    expect(restored.settings.quoteProvider).toBe('finnhub');
    expect(restored.settings.finnhubApiKey).toBe('preserve-me');
    expect(restored.settings.dismissedInstallBanner).toBe(true);
  });

  it('test_reducer_setQuoteProviderClearsCachedQuotesAndPreservesManualPrices', () => {
    const state: AppStateV2 = {
      ...readyDemoState(),
      quotes: { VOO: { ticker: 'VOO', price: 542.3, fetchedAt: 1000, source: 'mock' } },
      manualPrices: { SUB: { price: 105, updatedAt: 1000 } },
    };

    const switched = appReducer(state, { type: 'SET_QUOTE_PROVIDER', provider: 'finnhub' });

    expect(switched.settings.quoteProvider).toBe('finnhub');
    expect(switched.quotes).toEqual({});
    expect(switched.manualPrices.SUB?.price).toBe(105);
  });

  it('test_reducer_updatePortfolioStructurePrunesUnusedManualPricesAndRespectsLocks', () => {
    const base: AppStateV2 = {
      ...readyDemoState(),
      accounts: [
        {
          id: 'acct-1',
          name: 'Primary',
          portfolio: IRA_PORTFOLIO, // VTI, VXUS
          activeSession: null,
          history: [],
        },
        {
          id: 'acct-2',
          name: 'Secondary',
          portfolio: SIMPLE_VOO_PORTFOLIO, // VOO
          activeSession: null,
          history: [],
        },
      ],
      activeAccountId: 'acct-1',
      manualPrices: {
        VTI: { price: 280, updatedAt: 1000 },
        VXUS: { price: 65, updatedAt: 1000 },
        VOO: { price: 540, updatedAt: 1000 },
      },
    };

    const nextConfig: PortfolioConfig = {
      cashValue: 2500,
      cashTarget: 500,
      holdings: { VTI: 10 },
      assetClasses: [{ name: 'US Equity', targetWeight: 1.0, holdings: ['VTI'] }],
    };

    const updated = appReducer(base, {
      type: 'UPDATE_PORTFOLIO_STRUCTURE',
      accountId: 'acct-1',
      config: nextConfig,
    });
    expect(getActiveAccount(updated)?.portfolio).toEqual(nextConfig);
    // VXUS removed from all accounts -> pruned; VOO still in acct-2 -> preserved.
    expect(updated.manualPrices.VXUS).toBeUndefined();
    expect(updated.manualPrices.VTI?.price).toBe(280);
    expect(updated.manualPrices.VOO?.price).toBe(540);

    // Invalid config is ignored.
    const invalidConfig: PortfolioConfig = {
      ...nextConfig,
      assetClasses: [{ name: 'Bad', targetWeight: 0.5, holdings: ['VTI'] }],
    };
    expect(
      appReducer(updated, {
        type: 'UPDATE_PORTFOLIO_STRUCTURE',
        accountId: 'acct-1',
        config: invalidConfig,
      }),
    ).toBe(updated);

    // Blocked while target account has an active buying session.
    const withSession: AppStateV2 = {
      ...updated,
      accounts: updated.accounts.map((a) =>
        a.id === 'acct-1'
          ? { ...a, activeSession: { id: 's1', currentStepIndex: 0, steps: [] } }
          : a,
      ),
    };
    expect(
      appReducer(withSession, {
        type: 'UPDATE_PORTFOLIO_STRUCTURE',
        accountId: 'acct-1',
        config: IRA_PORTFOLIO,
      }),
    ).toBe(withSession);
  });

  it('test_reducer_rebalanceSellAndBuySessionLifecycleAndUndo', () => {
    const config: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 300, VUSXX: 16_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };
    const prices = { VTI: 280, VUSXX: 1 };
    const planResult = computeBuyPlan(config, prices, { rebalance: true });
    expect(planResult.ok).toBe(true);
    if (!planResult.ok) return;

    const base: AppStateV2 = {
      ...createDefaultState(),
      accounts: [
        { id: 'acct-rebal', name: 'Taxable', portfolio: config, activeSession: null, history: [] },
      ],
      activeAccountId: 'acct-rebal',
    };

    const started = appReducer(base, {
      type: 'START_SESSION',
      plan: planResult.plan,
      sessionId: 'rebal-1',
    });
    const steps = getActiveAccount(started)?.activeSession?.steps ?? [];
    expect(steps.map((s) => ({ side: s.side, ticker: s.ticker, shares: s.plannedShares }))).toEqual(
      [
        { side: 'sell', ticker: 'VUSXX', shares: 5_880 },
        { side: 'buy', ticker: 'VTI', shares: 21 },
      ],
    );

    const afterSell = appReducer(started, {
      type: 'MARK_BOUGHT',
      ticker: 'VUSXX',
      tradeLogId: 'log-sell-1',
      nowIso: '2026-12-24T12:00:00Z',
    });
    expect(getActiveAccount(afterSell)?.portfolio.holdings.VUSXX).toBe(10_120);
    expect(getActiveAccount(afterSell)?.portfolio.cashValue).toBe(5_880);
    expect(getActiveAccount(afterSell)?.history[0]).toMatchObject({
      id: 'log-sell-1',
      side: 'sell',
      ticker: 'VUSXX',
      shares: 5_880,
      cashDeducted: 0,
      cashProceeds: 5_880,
    });
    expect(getActiveAccount(afterSell)?.activeSession?.currentStepIndex).toBe(1);

    const afterUndoSell = appReducer(afterSell, { type: 'UNDO_BUY', tradeLogId: 'log-sell-1' });
    expect(getActiveAccount(afterUndoSell)?.portfolio.holdings.VUSXX).toBe(16_000);
    expect(getActiveAccount(afterUndoSell)?.portfolio.cashValue).toBe(0);
    expect(getActiveAccount(afterUndoSell)?.activeSession?.currentStepIndex).toBe(0);

    const reSold = appReducer(afterUndoSell, {
      type: 'MARK_BOUGHT',
      ticker: 'VUSXX',
      tradeLogId: 'log-sell-2',
      nowIso: '2026-12-24T12:01:00Z',
    });
    const afterBuy = appReducer(reSold, {
      type: 'MARK_BOUGHT',
      ticker: 'VTI',
      tradeLogId: 'log-buy-1',
      nowIso: '2026-12-25T12:00:00Z',
    });
    expect(getActiveAccount(afterBuy)?.portfolio.holdings.VTI).toBe(321);
    expect(getActiveAccount(afterBuy)?.portfolio.holdings.VUSXX).toBe(10_120);
    expect(getActiveAccount(afterBuy)?.portfolio.cashValue).toBe(0);
    expect(getActiveAccount(afterBuy)?.history[0]).toMatchObject({
      id: 'log-buy-1',
      side: 'buy',
      ticker: 'VTI',
      shares: 21,
      cashDeducted: 5_880,
    });
    expect(getActiveAccount(afterBuy)?.activeSession?.currentStepIndex).toBeNull();
  });
});
