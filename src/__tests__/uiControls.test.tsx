// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeightInput } from '../components/editor/WeightInput.tsx';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import { DEMO_MOCK_PRICES } from '../quotes/mockProvider.ts';
import { resolveEffectivePrices } from '../quotes/resolvePrices.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';
import { HoldingsView } from '../views/HoldingsView.tsx';
import { PortfolioView } from '../views/PortfolioView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function buildDemoMockQuotes(): Record<string, Quote> {
  const now = Date.now();
  const quotes: Record<string, Quote> = {};
  for (const [ticker, price] of Object.entries(DEMO_MOCK_PRICES)) {
    quotes[ticker] = {
      ticker,
      price,
      fetchedAt: now,
      marketTimestamp: now,
      source: 'mock',
    };
  }
  return quotes;
}

function findHoldingRow(root: ParentNode, ticker: string): HTMLElement {
  const spans = Array.from(root.querySelectorAll('span'));
  const tickerSpan = spans.find((span) => span.textContent?.trim() === ticker);
  const row = tickerSpan?.parentElement?.parentElement?.parentElement;
  if (!(row instanceof HTMLElement)) {
    throw new Error(`Holding row for "${ticker}" not found`);
  }
  return row;
}

describe('UI control behavioral regressions', () => {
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

  it('reverts share input on Escape in HoldingsView without calling onUpdateShares', async () => {
    const onUpdateShares = vi.fn();

    await act(async () => {
      root.render(
        <HoldingsView
          accountName="Demo"
          portfolio={DEMO_PORTFOLIO}
          lockedBySession={false}
          onUpdateShares={onUpdateShares}
          onImportPortfolio={vi.fn()}
        />,
      );
    });

    const input = container.querySelector('input[aria-label="VOO shares"]');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('VOO shares input not found');
    }

    await act(async () => {
      input.focus();
      setNativeInputValue(input, '999');
    });

    expect(input.value).toBe('999');

    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });

    expect(onUpdateShares).not.toHaveBeenCalled();
    expect(input.value).toBe('50');
    expect(container.textContent).not.toContain('Invalid number');

    // Unmounting after Escape should not flush the cancelled value either.
    await act(async () => {
      root.unmount();
    });
    expect(onUpdateShares).not.toHaveBeenCalled();
    root = createRoot(container);
  });

  it('does not call onChange on no-op blur in WeightInput', async () => {
    const onChange = vi.fn();

    await act(async () => {
      root.render(<WeightInput value={33.3333} label="Weight percent" onChange={onChange} />);
    });

    const input = container.querySelector('input[aria-label="Weight percent"]');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('Weight input not found');
    }

    await act(async () => {
      input.focus();
    });
    await act(async () => {
      input.blur();
    });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('reverts controlled WeightInput value when pressing Escape after editing', async () => {
    let latestValue = 60;

    function ControlledWrapper() {
      const [val, setVal] = useState(60);
      latestValue = val;
      return <WeightInput value={val} label="Equity weight" onChange={setVal} />;
    }

    await act(async () => {
      root.render(<ControlledWrapper />);
    });

    const input = container.querySelector('input[aria-label="Equity weight"]');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('Equity weight input not found');
    }

    await act(async () => {
      input.focus();
    });
    await act(async () => {
      setNativeInputValue(input, '75');
    });

    expect(latestValue).toBe(75);

    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });

    expect(latestValue).toBe(60);
    expect(input.value).toBe('60');
  });

  it('shows manual price and badge for unheld secondary ticker in PortfolioView', async () => {
    const quotes = buildDemoMockQuotes();
    const withManual: Record<string, ManualPrice> = {
      IJS: { price: 110, updatedAt: Date.now() },
    };
    const effectiveWithManual = resolveEffectivePrices(DEMO_PORTFOLIO, quotes, withManual, 'mock');

    await act(async () => {
      root.render(
        <PortfolioView
          portfolio={DEMO_PORTFOLIO}
          effective={effectiveWithManual}
          manualPrices={withManual}
          lockedBySession={false}
          onOpenPriceOverride={vi.fn()}
          onEditAllocation={vi.fn()}
        />,
      );
    });

    const rowWithManual = findHoldingRow(container, 'IJS');
    expect(rowWithManual.textContent).toContain('$110.00/sh');
    expect(rowWithManual.textContent).toContain('Manual');

    const withoutManual: Record<string, ManualPrice> = {};
    const effectiveWithoutManual = resolveEffectivePrices(
      DEMO_PORTFOLIO,
      quotes,
      withoutManual,
      'mock',
    );

    await act(async () => {
      root.render(
        <PortfolioView
          portfolio={DEMO_PORTFOLIO}
          effective={effectiveWithoutManual}
          manualPrices={withoutManual}
          lockedBySession={false}
          onOpenPriceOverride={vi.fn()}
          onEditAllocation={vi.fn()}
        />,
      );
    });

    const rowWithoutManual = findHoldingRow(container, 'IJS');
    expect(rowWithoutManual.textContent).toContain('Set price');
    expect(rowWithoutManual.textContent).not.toContain('Manual');
  });
});
