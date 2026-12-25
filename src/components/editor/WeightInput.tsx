import { useEffect, useRef, useState } from 'react';
import { parseNonNegativeDecimal } from '../../domain/parseNumeric.ts';

interface WeightInputProps {
  value: number;
  label: string;
  onChange: (nextValue: number) => void;
  invalid?: boolean;
}

function formatWeightText(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return String(rounded === 0 ? 0 : rounded);
}

export function WeightInput({ value, label, onChange, invalid = false }: WeightInputProps) {
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => formatWeightText(value));
  const initialValueRef = useRef(value);
  const didEditRef = useRef(false);
  const escapedRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setText(formatWeightText(value));
    }
  }, [value, focused]);

  return (
    <div className="relative flex w-24 shrink-0 items-center">
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={text}
        onFocus={(e) => {
          setFocused(true);
          initialValueRef.current = value;
          didEditRef.current = false;
          escapedRef.current = false;
          e.currentTarget.select();
        }}
        onChange={(e) => {
          didEditRef.current = true;
          const raw = e.target.value;
          setText(raw);
          if (raw.trim() === '') {
            onChange(0);
            return;
          }
          const parsed = parseNonNegativeDecimal(raw);
          if (parsed !== null) {
            onChange(parsed);
          }
        }}
        onBlur={() => {
          setFocused(false);
          if (escapedRef.current) {
            escapedRef.current = false;
            return;
          }
          if (!didEditRef.current) {
            setText(formatWeightText(value));
            return;
          }
          const parsed = parseNonNegativeDecimal(text);
          if (parsed !== null) {
            if (parsed !== value) {
              onChange(parsed);
            }
            setText(formatWeightText(parsed));
          } else {
            setText(formatWeightText(value));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            escapedRef.current = true;
            if (initialValueRef.current !== value) {
              onChange(initialValueRef.current);
            }
            setText(formatWeightText(initialValueRef.current));
            e.currentTarget.blur();
          }
        }}
        className={`min-h-[44px] w-full rounded-xl border bg-slate-50 pl-2.5 pr-6 text-right text-base font-semibold tabular-nums outline-none focus:ring-2 dark:bg-slate-800 ${
          invalid
            ? 'border-rose-400 text-rose-700 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-700 dark:text-rose-300'
            : 'border-slate-300 text-slate-900 focus:border-emerald-500 focus:ring-emerald-500/20 dark:border-slate-700 dark:text-slate-100'
        }`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400"
      >
        %
      </span>
    </div>
  );
}
