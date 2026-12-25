// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import { STORAGE_KEY, type AppStateV2 } from '../state/schema.ts';
import { serializeBackupJson } from '../state/storage.ts';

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

function createSingleAssetPortfolio(ticker: string) {
  return {
    cashValue: 1000,
    cashTarget: 0,
    holdings: { [ticker]: 10 },
    assetClasses: [
      {
        name: `${ticker} Allocation`,
        targetWeight: 1,
        holdings: [ticker],
      },
    ],
  };
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll('button'));
  const match = buttons.find((btn) => btn.textContent?.trim() === text);
  if (!match) {
    throw new Error(`Button with exact text "${text}" not found`);
  }
  return match;
}

function findButtonByAriaLabel(root: ParentNode, label: string): HTMLButtonElement {
  const match = root.querySelector(`button[aria-label="${label}"]`);
  if (!(match instanceof HTMLButtonElement)) {
    throw new Error(`Button with aria-label "${label}" not found`);
  }
  return match;
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  throw new Error('Timed out waiting for condition');
}

describe('App quote refresh lifecycle', () => {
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
    vi.unstubAllGlobals();
  });

  it('keeps Finnhub refresh alive when switching from Mock to Finnhub (Live)', async () => {
    const seeded: AppStateV2 = {
      schemaVersion: 2,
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
      quotes: {},
      manualPrices: {},
      settings: {
        quoteProvider: 'mock',
        finnhubApiKey: 'test-key',
        dismissedInstallBanner: true,
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((_input: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal;
      if (signal) signals.push(signal);
      return new Promise<Response>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve(
            new Response(JSON.stringify({ c: 123.45, t: Math.floor(Date.now() / 1000) }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }, 15);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <AppStateProvider>
          <App />
        </AppStateProvider>,
      );
    });

    await act(async () => {
      findButtonByText(container, 'Settings').click();
    });

    await act(async () => {
      findButtonByText(container, 'Finnhub (Live)').click();
    });

    await waitForCondition(() => fetchMock.mock.calls.length === 8);
    await waitForCondition(() => {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as AppStateV2;
      return Object.keys(parsed.quotes).length === 8;
    });

    await act(async () => {
      findButtonByText(container, 'Invest').click();
    });

    expect(container.textContent).toContain('Quotes: 8/8');
    expect(signals.length).toBe(8);
    expect(signals.every((s) => !s.aborted)).toBe(true);
    expect(findButtonByText(container, 'Refresh')).toBeTruthy();
    expect(
      Array.from(container.querySelectorAll('button')).some(
        (btn) => btn.textContent?.trim() === 'Cancel',
      ),
    ).toBe(false);
  });

  it('uses backup manualPrices override when refreshing after backup restore', async () => {
    const seeded: AppStateV2 = {
      schemaVersion: 2,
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
      quotes: {},
      manualPrices: {
        VOO: { price: 500, updatedAt: Date.now() },
      },
      settings: {
        quoteProvider: 'mock',
        finnhubApiKey: '',
        dismissedInstallBanner: true,
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    const backupJson = serializeBackupJson({
      ...seeded,
      manualPrices: {},
    });
    const backupFile = new File([backupJson], 'backup.json', { type: 'application/json' });

    await act(async () => {
      root.render(
        <AppStateProvider>
          <App />
        </AppStateProvider>,
      );
    });

    await act(async () => {
      findButtonByText(container, 'Settings').click();
    });

    const fileInput = container.querySelector('input[type="file"]');
    if (!(fileInput instanceof HTMLInputElement)) {
      throw new Error('Backup file input not found');
    }

    await act(async () => {
      Object.defineProperty(fileInput, 'files', {
        value: [backupFile],
        configurable: true,
      });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await waitForCondition(() =>
      Array.from(container.querySelectorAll('button')).some(
        (btn) => btn.textContent?.trim() === 'Restore Backup',
      ),
    );

    await act(async () => {
      findButtonByText(container, 'Restore Backup').click();
    });

    await waitForCondition(() => {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as AppStateV2;
      return parsed.quotes.VOO?.source === 'mock';
    });

    expect(container.textContent).toContain('Quotes: 8/8');
    expect(container.textContent).not.toContain('Missing prices');
  });

  it('refreshes fallback account quotes when deleting the active account', async () => {
    const seeded: AppStateV2 = {
      schemaVersion: 2,
      accounts: [
        {
          id: 'acct-1',
          name: 'Account 1',
          portfolio: createSingleAssetPortfolio('VOO'),
          activeSession: null,
          history: [],
        },
        {
          id: 'acct-2',
          name: 'Account 2',
          portfolio: createSingleAssetPortfolio('VXUS'),
          activeSession: null,
          history: [],
        },
      ],
      activeAccountId: 'acct-1',
      quotes: {
        VOO: {
          ticker: 'VOO',
          price: 542.3,
          fetchedAt: Date.now(),
          marketTimestamp: Date.now(),
          source: 'mock',
        },
      },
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

    await act(async () => {
      const switcherBtn = container.querySelector('button[aria-label^="Switch account"]');
      if (!(switcherBtn instanceof HTMLButtonElement)) {
        throw new Error('Switch account button not found');
      }
      switcherBtn.click();
    });

    await act(async () => {
      findButtonByAriaLabel(container, 'Delete Account 1').click();
    });

    await act(async () => {
      findButtonByText(container, 'Delete Account').click();
    });

    await waitForCondition(() => {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as AppStateV2;
      return parsed.activeAccountId === 'acct-2' && parsed.quotes.VXUS?.source === 'mock';
    });

    expect(container.textContent).toContain('Quotes: 1/1');
    expect(container.textContent).not.toContain('Missing prices');
  });
});
