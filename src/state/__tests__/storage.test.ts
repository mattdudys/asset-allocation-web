// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../../domain/demoPortfolio.ts';
import type { PortfolioConfig } from '../../domain/types.ts';
import {
  DEFAULT_ACCOUNT_NAME,
  MAX_HISTORY_ENTRIES,
  STORAGE_KEY,
  createDefaultState,
  type AppStateV2,
} from '../schema.ts';
import {
  loadAppState,
  parseBackupJson,
  saveAppState,
  serializeBackupJson,
  trimHistory,
} from '../storage.ts';

const IRA_PORTFOLIO: PortfolioConfig = {
  cashValue: 2500,
  cashTarget: 500,
  holdings: { VTI: 10, VXUS: 10 },
  assetClasses: [
    { name: 'US Equity', targetWeight: 0.7, holdings: ['VTI'] },
    { name: 'International Equity', targetWeight: 0.3, holdings: ['VXUS'] },
  ],
};

describe('storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('test_storage_roundTripsValidV2StateWithMultipleAccounts', () => {
    const state: AppStateV2 = {
      ...createDefaultState(),
      accounts: [
        {
          id: 'acct-1',
          name: 'Brokerage',
          portfolio: DEMO_PORTFOLIO,
          activeSession: null,
          history: [],
        },
        {
          id: 'acct-2',
          name: 'Roth IRA',
          portfolio: IRA_PORTFOLIO,
          activeSession: null,
          history: [],
        },
      ],
      activeAccountId: 'acct-2',
    };

    expect(saveAppState(state)).toEqual({ ok: true });
    const loaded = loadAppState();
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.migratedFromV1).toBeUndefined();
      expect(loaded.state.schemaVersion).toBe(2);
      expect(loaded.state.accounts).toHaveLength(2);
      expect(loaded.state.activeAccountId).toBe('acct-2');
      expect(loaded.state.accounts[0]?.portfolio).toEqual(DEMO_PORTFOLIO);
      expect(loaded.state.accounts[1]?.portfolio).toEqual(IRA_PORTFOLIO);
    }
  });

  it('test_storage_migratesV1StateToV2PreservingPortfolioSessionHistoryAndApiKey', () => {
    const v1Payload = {
      schemaVersion: 1,
      portfolio: DEMO_PORTFOLIO,
      quotes: { VOO: { ticker: 'VOO', price: 542.3, fetchedAt: 1000, source: 'mock' } },
      manualPrices: { SUB: { price: 105, updatedAt: 2000, note: 'Manual check' } },
      activeSession: {
        id: 'sess-1',
        currentStepIndex: 0,
        steps: [
          {
            ticker: 'VTEB',
            assetClassPath: ['Fixed Income', 'Tax-Free Intermediate-Term Bonds'],
            leafAssetClassName: 'Tax-Free Intermediate-Term Bonds',
            plannedShares: 10,
            estimatedUnitPrice: 49.95,
            estimatedAmount: 499.5,
            status: 'pending',
          },
        ],
      },
      history: [
        {
          id: 'tx-1',
          date: '2026-12-19T12:00:00Z',
          ticker: 'VOO',
          shares: 1,
          cashDeducted: 542.3,
          sessionId: 'sess-old',
          undone: false,
        },
      ],
      settings: {
        quoteProvider: 'mock',
        finnhubApiKey: 'keep-my-key',
        dismissedInstallBanner: true,
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(v1Payload));

    const loaded = loadAppState();

    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.migratedFromV1).toBe(true);
      expect(loaded.state.schemaVersion).toBe(2);
      expect(loaded.state.accounts).toHaveLength(1);
      expect(loaded.state.accounts[0]?.name).toBe(DEFAULT_ACCOUNT_NAME);
      expect(loaded.state.accounts[0]?.portfolio).toEqual(DEMO_PORTFOLIO);
      expect(loaded.state.accounts[0]?.activeSession?.id).toBe('sess-1');
      expect(loaded.state.accounts[0]?.history[0]?.id).toBe('tx-1');
      expect(loaded.state.activeAccountId).toBe(loaded.state.accounts[0]?.id);
      expect(loaded.state.quotes.VOO?.price).toBe(542.3);
      expect(loaded.state.manualPrices.SUB?.note).toBe('Manual check');
      expect(loaded.state.settings.finnhubApiKey).toBe('keep-my-key');
      expect(loaded.state.settings.dismissedInstallBanner).toBe(true);
    }
  });

  it('test_storage_backupJsonExcludesApiKeyAndRoundTripsMultipleAccounts', () => {
    const state: AppStateV2 = {
      ...createDefaultState(),
      accounts: [
        {
          id: 'acct-1',
          name: 'Brokerage',
          portfolio: DEMO_PORTFOLIO,
          activeSession: null,
          history: [],
        },
        {
          id: 'acct-2',
          name: 'Roth IRA',
          portfolio: IRA_PORTFOLIO,
          activeSession: null,
          history: [],
        },
      ],
      activeAccountId: 'acct-2',
      quotes: { VOO: { ticker: 'VOO', price: 542.3, fetchedAt: 1000, source: 'mock' } },
      manualPrices: { SUB: { price: 105.5, updatedAt: 2000 } },
      settings: {
        quoteProvider: 'mock',
        finnhubApiKey: 'super-secret-token',
        dismissedInstallBanner: false,
      },
    };

    const json = serializeBackupJson(state, '2026-12-22T00:00:00.000Z');
    expect(json).not.toContain('super-secret-token');
    expect(json).not.toContain('finnhubApiKey');
    expect(json).not.toContain('"quotes"');

    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.backup.accounts).toHaveLength(2);
      expect(parsed.backup.activeAccountId).toBe('acct-2');
      expect(parsed.backup.manualPrices.SUB?.price).toBe(105.5);
      expect(parsed.backup.quoteProvider).toBe('mock');
    }
  });

  it('test_storage_parseBackupJsonRejectsInvalidPayload', () => {
    expect(parseBackupJson('not json').ok).toBe(false);
    expect(parseBackupJson(JSON.stringify({ schemaVersion: 2, accounts: [] })).ok).toBe(false);
    expect(
      parseBackupJson(
        JSON.stringify({
          schemaVersion: 2,
          accounts: [
            {
              id: 'bad',
              name: 'Broken',
              portfolio: {
                cashValue: 100,
                cashTarget: 0,
                holdings: {},
                assetClasses: [{ name: 'Bad Weight', targetWeight: 0.5, holdings: ['VOO'] }],
              },
              activeSession: null,
              history: [],
            },
          ],
        }),
      ).ok,
    ).toBe(false);
  });

  it('test_storage_redactsApiKeyOnCorruptData', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      '{"schemaVersion":2,"settings":{"finnhubApiKey":"super-secret"},"accounts":"broken"}',
    );

    const loaded = loadAppState();

    expect(loaded.status).toBe('corrupt');
    if (loaded.status === 'corrupt') {
      expect(loaded.redactedRaw).not.toContain('super-secret');
      expect(loaded.redactedRaw).toContain('[REDACTED]');
    }
  });

  it('test_storage_preservesFutureSchemaVersionWithoutOverwriting', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 99 }));

    const loaded = loadAppState();

    expect(loaded).toEqual({ status: 'future_version', schemaVersion: 99 });
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('"schemaVersion":99');
  });

  it('test_trimHistory_neverEvictsActiveSessionEntries', () => {
    const active = {
      id: 'active-1',
      date: '2026-12-19T00:00:00Z',
      ticker: 'VOO',
      shares: 1,
      cashDeducted: 500,
      sessionId: 'sess-active',
      undone: false,
    };
    const oldEntries = Array.from({ length: MAX_HISTORY_ENTRIES + 5 }, (_, i) => ({
      id: `old-${i}`,
      date: '2026-01-01T00:00:00Z',
      ticker: 'VTI',
      shares: 1,
      cashDeducted: 200,
      sessionId: 'sess-old',
      undone: false,
    }));

    const trimmed = trimHistory([...oldEntries, active], 'sess-active');

    expect(trimmed).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(trimmed.some((e) => e.id === 'active-1')).toBe(true);
  });

  it('test_storage_rejectsMalformedPortfolioPayloadsWithoutThrowing', () => {
    const malformedPortfolios: unknown[] = [
      {
        cashValue: 100,
        cashTarget: 0,
        assetClasses: [{ name: 'Equity', targetWeight: 1, holdings: ['VOO'] }],
      },
      {
        cashValue: 100,
        cashTarget: 0,
        holdings: {},
        assetClasses: [null],
      },
      {
        cashValue: 100,
        cashTarget: 0,
        holdings: {},
        assetClasses: [{ name: 'Equity', targetWeight: 1, holdings: [123] }],
      },
    ];

    for (const portfolio of malformedPortfolios) {
      const v2Raw = JSON.stringify({
        schemaVersion: 2,
        accounts: [
          {
            id: 'acct-bad',
            name: 'Bad',
            portfolio,
            activeSession: null,
            history: [],
          },
        ],
        activeAccountId: 'acct-bad',
      });
      window.localStorage.setItem(STORAGE_KEY, v2Raw);
      expect(loadAppState().status).toBe('corrupt');
      expect(parseBackupJson(v2Raw).ok).toBe(false);
    }

    for (const nonObjectPortfolio of ['broken', 123, []]) {
      const v1Raw = JSON.stringify({
        schemaVersion: 1,
        portfolio: nonObjectPortfolio,
      });
      window.localStorage.setItem(STORAGE_KEY, v1Raw);
      expect(loadAppState().status).toBe('corrupt');
      expect(parseBackupJson(v1Raw).ok).toBe(false);
    }
  });
});
