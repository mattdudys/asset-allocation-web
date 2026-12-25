// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BandBar } from '../components/BandBar.tsx';
import type { PortfolioConfig } from '../domain/types.ts';
import { resolveEffectivePrices } from '../quotes/resolvePrices.ts';
import type { Quote } from '../quotes/types.ts';
import { PortfolioView } from '../views/PortfolioView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('BandBar and PortfolioView visual polish', () => {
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

  it('renders unclipped actual marker outside inner track, ghost marker, and edge chevrons', async () => {
    await act(async () => {
      root.render(
        <BandBar
          name="US Equity"
          actualWeight={0.05}
          previousWeight={0.2}
          targetWeight={0.5}
          minTargetWeight={0.45}
          maxTargetWeight={0.55}
          rebalanceBand={0.1}
          underweight={true}
          overweight={false}
        />,
      );
    });

    const track = container.querySelector('[data-testid="bandbar-track"]');
    const actualMarker = container.querySelector('[data-testid="bandbar-actual-marker"]');
    const ghostMarker = container.querySelector('[data-testid="bandbar-ghost-marker"]');
    expect(track).not.toBeNull();
    expect(actualMarker).not.toBeNull();
    expect(ghostMarker).not.toBeNull();
    expect(track?.contains(actualMarker)).toBe(false);
    expect(track?.contains(ghostMarker)).toBe(false);
    expect(container.querySelector('[data-testid="bandbar-clamp-low"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="bandbar-clamp-high"]')).toBeNull();

    const img = container.querySelector('[role="img"]');
    expect(img?.getAttribute('aria-label')).toContain('before 20.0%');

    await act(async () => {
      root.render(
        <BandBar
          name="US Equity"
          actualWeight={0.95}
          targetWeight={0.5}
          minTargetWeight={0.45}
          maxTargetWeight={0.55}
          rebalanceBand={0.1}
          underweight={false}
          overweight={true}
        />,
      );
    });

    expect(container.querySelector('[data-testid="bandbar-clamp-low"]')).toBeNull();
    expect(container.querySelector('[data-testid="bandbar-clamp-high"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="bandbar-ghost-marker"]')).toBeNull();
  });

  it('shows neutral Excess Cash at $0.00 and out-of-band triage summary in PortfolioView', async () => {
    const now = Date.now();
    const balancedPortfolio: PortfolioConfig = {
      cashValue: 1000,
      cashTarget: 1000,
      holdings: { VTI: 50, BND: 50 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.5, holdings: ['VTI'] },
        { name: 'Bonds', targetWeight: 0.5, holdings: ['BND'] },
      ],
    };
    const quotes: Record<string, Quote> = {
      VTI: { ticker: 'VTI', price: 100, fetchedAt: now, source: 'mock' },
      BND: { ticker: 'BND', price: 100, fetchedAt: now, source: 'mock' },
    };
    const effectiveBalanced = resolveEffectivePrices(balancedPortfolio, quotes, {}, 'mock', now);

    await act(async () => {
      root.render(
        <PortfolioView
          portfolio={balancedPortfolio}
          effective={effectiveBalanced}
          manualPrices={{}}
          lockedBySession={false}
          onOpenPriceOverride={vi.fn()}
          onEditAllocation={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('All in band');
    const excessLabel = Array.from(container.querySelectorAll('p')).find(
      (p) => p.textContent?.trim() === 'Excess Cash',
    );
    const excessValue = excessLabel?.nextElementSibling;
    expect(excessValue?.textContent).toBe('$0.00');
    expect(excessValue?.className).not.toContain('text-emerald-700');

    const driftedPortfolio: PortfolioConfig = {
      ...balancedPortfolio,
      holdings: { VTI: 80, BND: 20 },
    };
    const effectiveDrifted = resolveEffectivePrices(driftedPortfolio, quotes, {}, 'mock', now);
    await act(async () => {
      root.render(
        <PortfolioView
          portfolio={driftedPortfolio}
          effective={effectiveDrifted}
          manualPrices={{}}
          lockedBySession={false}
          onOpenPriceOverride={vi.fn()}
          onEditAllocation={vi.fn()}
        />,
      );
    });
    expect(container.textContent).toContain('2 out of band');
  });
});
