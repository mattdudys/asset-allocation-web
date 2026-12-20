// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../../domain/demoPortfolio.ts';
import { MAX_HISTORY_ENTRIES, STORAGE_KEY, createDefaultState } from '../schema.ts';
import { loadAppState, saveAppState, trimHistory } from '../storage.ts';

describe('storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('test_storage_roundTripsValidState', () => {
    const state = {
      ...createDefaultState(),
      portfolio: DEMO_PORTFOLIO,
    };

    expect(saveAppState(state)).toEqual({ ok: true });
    const loaded = loadAppState();
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') {
      expect(loaded.state.portfolio).toEqual(DEMO_PORTFOLIO);
    }
  });

  it('test_storage_redactsApiKeyOnCorruptData', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      '{"schemaVersion":1,"settings":{"finnhubApiKey":"super-secret"},"portfolio":"broken"}',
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
});
