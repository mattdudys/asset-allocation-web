// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToggleSwitch } from '../components/ToggleSwitch.tsx';
import { DEMO_PORTFOLIO } from '../domain/demoPortfolio.ts';
import { AllocationEditorView } from '../views/AllocationEditorView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ARIA semantics, ToggleSwitch, and AllocationEditorView Save guard', () => {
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

  it('keeps ToggleSwitch as a real checkbox HTMLInputElement with role="switch"', async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(<ToggleSwitch id="test-switch" checked={false} onChange={onChange} />);
    });

    const input = container.querySelector('#test-switch');
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input?.getAttribute('role')).toBe('switch');
    await act(async () => {
      (input as HTMLInputElement).click();
    });
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('opens the validation issues list when tapping Save on an invalid allocation', async () => {
    const onSave = vi.fn();
    await act(async () => {
      root.render(
        <AllocationEditorView
          mode="edit"
          accountName="Demo"
          initialConfig={DEMO_PORTFOLIO}
          onSave={onSave}
          onCancel={vi.fn()}
        />,
      );
    });

    const equityInput = container.querySelector('input[aria-label="Equity weight percent"]');
    if (!(equityInput instanceof HTMLInputElement)) {
      throw new Error('Equity weight input not found');
    }

    await act(async () => {
      equityInput.focus();
      setNativeInputValue(equityInput, '80');
      equityInput.blur();
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save',
    );
    expect(saveBtn?.disabled).toBe(false);
    expect(saveBtn?.getAttribute('aria-disabled')).toBe('true');

    await act(async () => {
      saveBtn?.click();
    });

    expect(onSave).not.toHaveBeenCalled();
    const toggleBtn = container.querySelector('button[aria-controls="editor-validation-issues"]');
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('#editor-validation-issues')).not.toBeNull();
  });
});
