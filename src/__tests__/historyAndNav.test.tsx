// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import { STORAGE_KEY, type AppStateV2, type TradeLogEntry } from '../state/schema.ts';
import { HistoryView } from '../views/HistoryView.tsx';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [false, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: vi.fn(),
  }),
}));

import { App } from '../App.tsx';
import { AppStateProvider } from '../state/useAppState.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('HistoryView enrichment and App header provider navigation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders illustrated empty state with Go to Invest CTA when history is empty', async () => {
    const onGoToInvest = vi.fn();
    await act(async () => {
      root.render(<HistoryView history={[]} onGoToInvest={onGoToInvest} />);
    });

    expect(container.textContent).toContain('No trades logged yet');
    const btn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Go to Invest',
    );
    expect(btn).toBeDefined();
    await act(async () => {
      btn?.click();
    });
    expect(onGoToInvest).toHaveBeenCalledTimes(1);
  });

  it('groups consecutive entries by sessionId and displays neutral-ink stored dollar totals', async () => {
    const history: TradeLogEntry[] = [
      {
        id: 't1',
        date: '2026-12-20T15:00:00.000Z',
        side: 'sell',
        ticker: 'VUSXX',
        shares: 500,
        cashDeducted: 0,
        cashProceeds: 500,
        sessionId: 'sess-a',
        undone: false,
      },
      {
        id: 't2',
        date: '2026-12-20T15:01:00.000Z',
        side: 'buy',
        ticker: 'VTI',
        shares: 2,
        cashDeducted: 560,
        sessionId: 'sess-a',
        undone: false,
      },
      {
        id: 't3',
        date: '2026-12-19T14:00:00.000Z',
        side: 'buy',
        ticker: 'VTEB',
        shares: 83,
        cashDeducted: 4150,
        sessionId: 'sess-b',
        undone: true,
      },
    ];

    await act(async () => {
      root.render(<HistoryView history={history} />);
    });

    expect(container.textContent).toContain('2 trades');
    expect(container.textContent).toContain('Sold ~$500.00 · Bought ~$560.00');
    expect(container.textContent).toContain('All undone');
    expect(container.textContent).toContain('~+$500.00');
    expect(container.textContent).toContain('~-$560.00');
    expect(container.textContent).toContain('+83 VTEB');

    const proceedsSpan = Array.from(container.querySelectorAll('span')).find(
      (s) => s.textContent?.trim() === '~+$500.00',
    );
    expect(proceedsSpan?.className).toContain('text-slate-900');
    expect(proceedsSpan?.className).not.toContain('text-rose');
  });

  it('navigates to Settings when tapping the header provider pill without using "Settings" in its label', async () => {
    const seeded: AppStateV2 = {
      schemaVersion: 2,
      accounts: [
        {
          id: 'acct-1',
          name: 'Demo',
          portfolio: DEMO_PORTFOLIO,
          activeSession: null,
          history: [],
        },
      ],
      activeAccountId: 'acct-1',
      quotes: {},
      manualPrices: {},
      settings: {
        quoteProvider: 'mock',
        finnhubApiKey: '',
        dismissedInstallBanner: true,
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    await act(async () => {
      root.render(
        <AppStateProvider>
          <App />
        </AppStateProvider>,
      );
    });

    const providerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mock Quotes'),
    );
    expect(providerBtn).toBeDefined();
    expect(providerBtn?.textContent).not.toMatch(/settings/i);
    expect(providerBtn?.getAttribute('aria-label')).not.toMatch(/settings/i);

    await act(async () => {
      providerBtn?.click();
    });

    expect(container.querySelector('h1')?.textContent).toBe('Settings');
  });
});
