const PLAIN_DECIMAL_RE = /^\d+(\.\d+)?$/;
const GROUPED_DECIMAL_RE = /^\d{1,3}(,\d{3})+(\.\d+)?$/;

/**
 * Strictly parses a non-negative decimal or USD currency string (e.g. "$3,500.00").
 * Rejects negatives, NaN, Infinity, malformed commas, and trailing non-numeric text.
 */
export function parseNonNegativeDecimal(raw: string): number | null {
  let cleaned = raw.trim();
  if (cleaned.startsWith('$')) {
    cleaned = cleaned.slice(1).trim();
  }
  if (!cleaned) {
    return null;
  }
  if (!PLAIN_DECIMAL_RE.test(cleaned) && !GROUPED_DECIMAL_RE.test(cleaned)) {
    return null;
  }
  const normalized = cleaned.replaceAll(',', '');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed === 0 ? 0 : parsed;
}
