const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const sharesFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 6,
});

export function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}

export function formatShares(value: number): string {
  return sharesFormatter.format(value);
}

export function formatPercent(fraction: number, decimals = 1): string {
  return `${(fraction * 100).toFixed(decimals)}%`;
}

export function formatSignedPercent(fraction: number, decimals = 1): string {
  const factor = 10 ** decimals;
  const rounded = Math.round(fraction * 100 * factor) / factor;
  if (rounded === 0) {
    return `${(0).toFixed(decimals)}%`;
  }
  const formatted = rounded.toFixed(decimals);
  return rounded > 0 ? `+${formatted}%` : `${formatted}%`;
}

export function formatClockTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatShortDate(isoOrEpoch: string | number): string {
  return new Date(isoOrEpoch).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function slugifyFilename(name: string, fallback = 'portfolio'): string {
  const slug = name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

export function isIosStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaMatch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const legacyStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  return mediaMatch || legacyStandalone;
}
