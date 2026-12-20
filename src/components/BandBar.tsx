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
}: BandBarProps) {
  const domainMin = Math.max(0, minTargetWeight - rebalanceBand);
  const domainMax = Math.min(1, maxTargetWeight + rebalanceBand);
  const span = Math.max(0.0001, domainMax - domainMin);

  const toPct = (weight: number) => Math.max(0, Math.min(100, ((weight - domainMin) / span) * 100));

  const zoneLeft = toPct(minTargetWeight);
  const zoneWidth = Math.max(0, toPct(maxTargetWeight) - zoneLeft);
  const targetPos = toPct(targetWeight);
  const actualPos = toPct(actualWeight);

  const markerColor = underweight ? 'bg-amber-500' : overweight ? 'bg-rose-500' : 'bg-emerald-500';

  const statusText = underweight ? 'underweight' : overweight ? 'overweight' : 'in band';

  return (
    <div
      role="img"
      aria-label={`${name}: actual ${formatPercent(actualWeight)}, target ${formatPercent(targetWeight)}, band ${formatPercent(minTargetWeight)} to ${formatPercent(maxTargetWeight)} (${statusText})`}
      className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
    >
      <div
        className="absolute inset-y-0 bg-emerald-200/80 dark:bg-emerald-900/60"
        style={{ left: `${zoneLeft}%`, width: `${zoneWidth}%` }}
      />
      <div
        className="absolute inset-y-0 w-0.5 bg-slate-600/70 dark:bg-slate-300/70"
        style={{ left: `${targetPos}%`, transform: 'translateX(-50%)' }}
      />
      <div
        className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-slate-900 ${markerColor}`}
        style={{ left: `${actualPos}%` }}
      />
    </div>
  );
}
