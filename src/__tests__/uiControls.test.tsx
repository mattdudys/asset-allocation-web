// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PriceOverrideSheet } from '../components/PriceOverrideSheet.tsx';
import { WeightInput } from '../components/editor/WeightInput.tsx';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import type { PortfolioConfig } from '../domain/types.ts';
import { DEMO_MOCK_PRICES } from '../quotes/mockProvider.ts';
import { MANUAL_PRICE_HINT_MS, resolveEffectivePrices } from '../quotes/resolvePrices.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';
import { HoldingsView } from '../views/HoldingsView.tsx';
import { InvestView } from '../views/InvestView.tsx';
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

  it('shows Fixed badge for fixed manual price and Sellable badge for allowSell leaf in PortfolioView', async () => {
    const portfolio: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 300, VUSXX: 10_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };
    const now = Date.now();
    const quotes: Record<string, Quote> = {
      VTI: { ticker: 'VTI', price: 280, fetchedAt: now, source: 'mock' },
    };
    const manualPrices: Record<string, ManualPrice> = {
      VUSXX: { price: 1, updatedAt: now - 90 * 24 * 60 * 60_000, fixed: true },
    };
    const effective = resolveEffectivePrices(portfolio, quotes, manualPrices, 'mock', now);

    await act(async () => {
      root.render(
        <PortfolioView
          portfolio={portfolio}
          effective={effective}
          manualPrices={manualPrices}
          lockedBySession={false}
          onOpenPriceOverride={vi.fn()}
          onEditAllocation={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Sellable');
    const vusxxRow = findHoldingRow(container, 'VUSXX');
    expect(vusxxRow.textContent).toContain('Fixed');
    expect(vusxxRow.textContent).not.toContain('Manual');
  });

  it('saves fixed: true when toggled in PriceOverrideSheet', async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <PriceOverrideSheet
          ticker="VUSXX"
          currentPrice={null}
          existingManual={undefined}
          onSave={onSave}
          onClear={vi.fn()}
          onClose={onClose}
        />,
      );
    });

    const priceInput = container.querySelector('#override-price');
    const fixedCheckbox = container.querySelector('#override-fixed');
    const form = container.querySelector('form');
    if (
      !(priceInput instanceof HTMLInputElement) ||
      !(fixedCheckbox instanceof HTMLInputElement) ||
      !(form instanceof HTMLFormElement)
    ) {
      throw new Error('PriceOverrideSheet controls not found');
    }

    await act(async () => {
      setNativeInputValue(priceInput, '1.00');
      fixedCheckbox.click();
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({ price: 1, fixed: true });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides Rebalance toggle when no leaf is sellable, enables zero-cash Rebalance when sellable, and exempts fixed prices from stale hints', async () => {
    const now = 100 * 24 * 60 * 60_000;
    const oldManualAt = now - MANUAL_PRICE_HINT_MS - 60_000;

    // Demo portfolio has no sellable leaves -> toggle hidden.
    const demoEffective = resolveEffectivePrices(
      DEMO_PORTFOLIO,
      buildDemoMockQuotes(),
      {},
      'mock',
      now,
    );
    await act(async () => {
      root.render(
        <InvestView
          portfolio={DEMO_PORTFOLIO}
          quoteProvider="mock"
          hasApiKey={false}
          effective={demoEffective}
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
    expect(container.querySelector('#rebalance-toggle')).toBeNull();

    // 90/10 portfolio with overweight sellable Money Market (16% vs 10%) and $0 cash.
    const portfolio: PortfolioConfig = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 300, VUSXX: 16_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };
    const manualPrices: Record<string, ManualPrice> = {
      VUSXX: { price: 1, updatedAt: oldManualAt, fixed: true },
      VTI: { price: 280, updatedAt: oldManualAt },
    };
    const effective = resolveEffectivePrices(portfolio, {}, manualPrices, 'mock', now);
    const onStartSession = vi.fn();

    await act(async () => {
      root.render(
        <InvestView
          portfolio={portfolio}
          quoteProvider="mock"
          hasApiKey={false}
          effective={effective}
          isRefreshing={false}
          quoteErrors={[]}
          onRefresh={vi.fn()}
          onCancelRefresh={vi.fn()}
          onUpdateCashAndTarget={vi.fn()}
          onStartSession={onStartSession}
          onOpenPriceOverride={vi.fn()}
          onGoToSettings={vi.fn()}
          onSwitchToMock={vi.fn()}
        />,
      );
    });

    // Stale manual warning includes non-fixed VTI only, never fixed VUSXX.
    expect(container.textContent).toContain('Manual price >7d old: VTI');
    expect(container.textContent).not.toContain('Manual price >7d old: VTI, VUSXX');
    expect(container.textContent).not.toContain('Manual price >7d old: VUSXX');

    // Overweight 5/25 callout shown while toggle is off.
    expect(container.textContent).toContain('Money Market is over its 5/25 band');
    expect(container.textContent).not.toContain('Start Guided Rebalance');

    const toggle = container.querySelector('#rebalance-toggle');
    if (!(toggle instanceof HTMLInputElement)) {
      throw new Error('Rebalance toggle not found');
    }

    await act(async () => {
      toggle.click();
    });

    expect(container.textContent).toContain('Rebalance Plan Preview');
    expect(container.textContent).toContain('SELL');
    expect(container.textContent).toContain('BUY');
    expect(container.textContent).toContain('Start Guided Rebalance');
    expect(container.textContent).toContain('- 5880');

    const cta = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Guided Rebalance'),
    );
    expect(cta).toBeDefined();
    expect(cta?.disabled).toBe(false);
    await act(async () => {
      cta?.click();
    });
    expect(onStartSession).toHaveBeenCalledTimes(1);
    expect(onStartSession.mock.calls[0]?.[0]?.orders.map((o: { side: string }) => o.side)).toEqual([
      'sell',
      'buy',
    ]);
  });
});
