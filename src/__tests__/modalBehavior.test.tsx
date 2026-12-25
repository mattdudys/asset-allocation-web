// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountSwitcherSheet } from '../components/AccountSwitcherSheet.tsx';
import { PriceOverrideSheet } from '../components/PriceOverrideSheet.tsx';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import type { Account } from '../state/schema.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createAccount(id: string, name: string): Account {
  return {
    id,
    name,
    portfolio: DEMO_PORTFOLIO,
    activeSession: null,
    history: [],
  };
}

describe('BottomSheet and ConfirmDialog modal behavior', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    document.body.style.overflow = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.body.style.overflow = '';
    vi.restoreAllMocks();
  });

  it('closes only ConfirmDialog on backdrop tap when opened from AccountSwitcherSheet', async () => {
    const onCloseSheet = vi.fn();
    const accounts = [createAccount('a1', 'Brokerage'), createAccount('a2', 'Roth IRA')];

    await act(async () => {
      root.render(
        <AccountSwitcherSheet
          accounts={accounts}
          activeAccountId="a1"
          quotes={{}}
          manualPrices={{}}
          quoteProvider="mock"
          onSelect={vi.fn()}
          onRename={vi.fn()}
          onDelete={vi.fn()}
          onAddYamlAccount={vi.fn()}
          onAddDemoAccount={vi.fn()}
          onBuildVisually={vi.fn()}
          onClose={onCloseSheet}
        />,
      );
    });

    const deleteBtn = container.querySelector('button[aria-label="Delete Brokerage"]');
    if (!(deleteBtn instanceof HTMLButtonElement)) {
      throw new Error('Delete button not found');
    }
    await act(async () => {
      deleteBtn.click();
    });

    const dialogs = container.querySelectorAll('[role="dialog"]');
    expect(dialogs.length).toBe(2);
    const confirmBackdrop = dialogs[1];
    if (!(confirmBackdrop instanceof HTMLElement)) {
      throw new Error('ConfirmDialog backdrop not found');
    }

    await act(async () => {
      confirmBackdrop.click();
    });

    expect(onCloseSheet).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('handles nested Escape and preserves body scroll lock until last overlay closes', async () => {
    const onCloseSheet = vi.fn();
    const accounts = [createAccount('a1', 'Brokerage')];

    await act(async () => {
      root.render(
        <AccountSwitcherSheet
          accounts={accounts}
          activeAccountId="a1"
          quotes={{}}
          manualPrices={{}}
          quoteProvider="mock"
          onSelect={vi.fn()}
          onRename={vi.fn()}
          onDelete={vi.fn()}
          onAddYamlAccount={vi.fn()}
          onAddDemoAccount={vi.fn()}
          onBuildVisually={vi.fn()}
          onClose={onCloseSheet}
        />,
      );
    });

    expect(document.body.style.overflow).toBe('hidden');

    const deleteBtn = container.querySelector('button[aria-label="Delete Brokerage"]');
    if (!(deleteBtn instanceof HTMLButtonElement)) {
      throw new Error('Delete button not found');
    }
    await act(async () => {
      deleteBtn.click();
    });

    expect(container.querySelectorAll('[role="dialog"]').length).toBe(2);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(onCloseSheet).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(onCloseSheet).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
    expect(document.body.style.overflow).toBe('');
    root = createRoot(container);
  });

  it('closes PriceOverrideSheet on Escape and applies scrollable dvh max-height', async () => {
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <PriceOverrideSheet
          ticker="VOO"
          currentPrice={542.3}
          existingManual={undefined}
          onSave={vi.fn()}
          onClear={vi.fn()}
          onClose={onClose}
        />,
      );
    });

    const form = container.querySelector('form');
    if (!(form instanceof HTMLFormElement)) {
      throw new Error('PriceOverrideSheet form not found');
    }
    expect(form.className).toContain('max-h-[85dvh]');
    expect(form.className).toContain('overflow-y-auto');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
