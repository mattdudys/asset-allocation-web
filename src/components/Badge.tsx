import type { ReactNode } from 'react';

export type BadgeTone = 'emerald' | 'amber' | 'rose' | 'violet' | 'sky' | 'slate';
export type BadgeVariant = 'tag' | 'pill';

interface BadgeProps {
  tone: BadgeTone;
  variant?: BadgeVariant;
  className?: string;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  rose: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
  violet: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
  sky: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  slate: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  tag: 'rounded-md px-1.5 py-1',
  pill: 'rounded-full px-2 py-1',
};

export function Badge({ tone, variant = 'tag', className = '', children }: BadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center text-[11px] leading-none font-semibold ${VARIANT_CLASSES[variant]} ${TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
