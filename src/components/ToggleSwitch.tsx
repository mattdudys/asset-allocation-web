interface ToggleSwitchProps {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  accent?: 'violet' | 'emerald';
  ariaLabel?: string;
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  disabled = false,
  accent = 'violet',
  ariaLabel,
}: ToggleSwitchProps) {
  const checkedTrack =
    accent === 'violet' ? 'peer-checked:bg-violet-600' : 'peer-checked:bg-emerald-700';

  return (
    <span className="relative inline-flex h-6 w-11 shrink-0 items-center">
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`h-6 w-11 rounded-full bg-slate-300 transition-colors peer-disabled:opacity-50 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-700 dark:bg-slate-700 dark:peer-focus-visible:outline-emerald-400 ${checkedTrack}`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5"
      />
    </span>
  );
}
