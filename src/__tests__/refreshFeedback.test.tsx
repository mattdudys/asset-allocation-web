// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import { resolveEffectivePrices } from '../quotes/resolvePrices.ts';
import type { BuyingSession } from '../state/schema.ts';
import { GuidedBuyingView } from '../views/GuidedBuyingView.tsx';
import { InvestView } from '../views/InvestView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Refresh feedback and Guided Buying polish', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('shows Refreshing quotes status and loading skeleton instead of Missing prices while refreshing', async () => {
    const emptyEffective = resolveEffectivePrices(DEMO_PORTFOLIO, {}, {}, 'mock');

    await act(async () => {
      root.render(
        <InvestView
          portfolio={DEMO_PORTFOLIO}
          quoteProvider="mock"
          hasApiKey={false}
          effective={emptyEffective}
          isRefreshing={true}
          quoteErrors={[]}
          onRefresh={vi.fn()}
          onCancelRefresh={vi.fn()}
          onUpdateCashAndTarget={vi.fn()}
          onStartSession={vi.fn()}
          onOpenPriceOverride={vi.fn()}
          onGoToSettings={vi.fn()}
          onSwitchToMock={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Refreshing quotes…');
    expect(container.querySelector('[aria-label="Loading quotes"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Missing prices for required tickers');

    await act(async () => {
      root.render(
        <InvestView
          portfolio={DEMO_PORTFOLIO}
          quoteProvider="mock"
          hasApiKey={false}
          effective={emptyEffective}
          isRefreshing={false}
          quoteErrors={[]}
          onRefresh={vi.fn()}
          onCancelRefresh={vi.fn()}
          onUpdateCashAndTarget={vi.fn()}
          onStartSession={vi.fn()}
          onOpenPriceOverride={vi.fn()}
          onGoToSettings={vi.fn()}
          onSwitchToMock={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[aria-label="Loading quotes"]')).toBeNull();
    expect(container.textContent).toContain('Missing prices for required tickers');
  });

  it('renders progressbar, accessible step pills, dollar summary, and rebalance cancel copy in GuidedBuyingView', async () => {
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    try {
      const session: BuyingSession = {
        id: 'sess-1',
        currentStepIndex: 0,
        steps: [
          {
            side: 'sell',
            ticker: 'VUSXX',
            assetClassPath: ['Money Market'],
            leafAssetClassName: 'Money Market',
            plannedShares: 100,
            estimatedUnitPrice: 1,
            estimatedAmount: 100,
            status: 'pending',
          },
          {
            side: 'buy',
            ticker: 'VTI',
            assetClassPath: ['Equity'],
            leafAssetClassName: 'Equity',
            plannedShares: 1,
            estimatedUnitPrice: 100,
            estimatedAmount: 100,
            status: 'bought',
            tradeLogId: 'log-1',
          },
        ],
      };

      await act(async () => {
        root.render(
          <GuidedBuyingView
            session={session}
            portfolio={DEMO_PORTFOLIO}
            onMarkBought={vi.fn()}
            onSkip={vi.fn()}
            onSelectStep={vi.fn()}
            onUndoBuy={vi.fn()}
            onFinish={vi.fn()}
            onCancel={vi.fn()}
          />,
        );
      });

      const progress = container.querySelector('[role="progressbar"]');
      expect(progress?.getAttribute('aria-valuenow')).toBe('1');
      expect(progress?.getAttribute('aria-valuemax')).toBe('2');
      expect(container.textContent).toContain('2VTI completed');

      const cancelBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Cancel',
      );
      await act(async () => {
        cancelBtn?.click();
      });
      expect(container.textContent).toContain('Cancel rebalance session?');
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
