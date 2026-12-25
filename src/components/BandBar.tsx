import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatPercent } from '../format.ts';

interface BandBarProps {
  name: string;
  actualWeight: number;
  targetWeight: number;
  minTargetWeight: number;
  maxTargetWeight: number;
  rebalanceBand: number;
  underweight: boolean;
  overweight: boolean;
  previousWeight?: number;
}

export function BandBar({
  name,
  actualWeight,
  targetWeight,
  minTargetWeight,
  maxTargetWeight,
  rebalanceBand,
  underweight,
  overweight,
  previousWeight,
}: BandBarProps) {
  const domainMin = Math.max(0, minTargetWeight - rebalanceBand);
  const domainMax = Math.min(1, maxTargetWeight + rebalanceBand);
  const span = Math.max(0.0001, domainMax - domainMin);

  const toPct = (weight: number) => Math.max(0, Math.min(100, ((weight - domainMin) / span) * 100));

  const zoneLeft = toPct(minTargetWeight);
  const zoneWidth = Math.max(0, toPct(maxTargetWeight) - zoneLeft);
  const targetPos = toPct(targetWeight);
  const actualPos = toPct(actualWeight);
  const prevPos = previousWeight !== undefined ? toPct(previousWeight) : null;

  const clampedLow = actualWeight < domainMin;
  const clampedHigh = actualWeight > domainMax;

  const markerColor = underweight ? 'bg-amber-500' : overweight ? 'bg-rose-500' : 'bg-emerald-500';
  const statusText = underweight ? 'underweight' : overweight ? 'overweight' : 'in band';
  const beforeLabel =
    previousWeight !== undefined ? `, before ${formatPercent(previousWeight)}` : '';

  return (
    <div
      role="img"
      aria-label={`${name}: actual ${formatPercent(actualWeight)}, target ${formatPercent(targetWeight)}, band ${formatPercent(minTargetWeight)} to ${formatPercent(maxTargetWeight)} (${statusText})${beforeLabel}`}
      className="flex w-full items-center gap-1"
    >
      {clampedLow && (
        <ChevronLeft
          aria-hidden="true"
          data-testid="bandbar-clamp-low"
          className="h-3 w-3 shrink-0 text-amber-700 dark:text-amber-400"
        />
      )}
      <div className="relative flex h-4 flex-1 items-center">
        <div
          data-testid="bandbar-track"
          className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
        >
          <div
            className="absolute inset-y-0 bg-emerald-200/90 dark:bg-emerald-900/70"
            style={{ left: `${zoneLeft}%`, width: `${zoneWidth}%` }}
          />
        </div>
        <div
          aria-hidden="true"
          className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-600/80 dark:bg-slate-300/80"
          style={{ left: `${targetPos}%` }}
        />
        {prevPos !== null && (
          <div
            aria-hidden="true"
            data-testid="bandbar-ghost-marker"
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-500/80 bg-white/90 dark:border-slate-300/80 dark:bg-slate-900"
            style={{ left: `clamp(6px, ${prevPos}%, calc(100% - 6px))` }}
          />
        )}
        <div
          aria-hidden="true"
          data-testid="bandbar-actual-marker"
          className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white motion-safe:transition-[left] motion-safe:duration-300 dark:ring-slate-900 ${markerColor}`}
          style={{ left: `clamp(7px, ${actualPos}%, calc(100% - 7px))` }}
        />
      </div>
      {clampedHigh && (
        <ChevronRight
          aria-hidden="true"
          data-testid="bandbar-clamp-high"
          className="h-3 w-3 shrink-0 text-rose-600 dark:text-rose-400"
        />
      )}
    </div>
  );
}
