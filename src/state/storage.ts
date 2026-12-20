import { validatePortfolioConfig } from '../domain/validation.ts';
import type { PortfolioConfig } from '../domain/types.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';
import {
  CURRENT_SCHEMA_VERSION,
  MAX_HISTORY_ENTRIES,
  STORAGE_KEY,
  createDefaultState,
  type AppSettings,
  type AppStateV1,
  type BuyingSession,
  type SessionStep,
  type TradeLogEntry,
} from './schema.ts';

export type LoadStateResult =
  | { readonly status: 'ok'; readonly state: AppStateV1 }
  | { readonly status: 'empty'; readonly state: AppStateV1 }
  | { readonly status: 'future_version'; readonly schemaVersion: number }
  | { readonly status: 'corrupt'; readonly message: string; readonly redactedRaw: string }
  | {
      readonly status: 'storage_unavailable';
      readonly state: AppStateV1;
      readonly message: string;
    };

export type SaveStateResult =
  { readonly ok: true } | { readonly ok: false; readonly error: string };

function redactApiKey(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'settings' in parsed) {
      const settings = (parsed as { settings?: Record<string, unknown> }).settings;
      if (settings && typeof settings === 'object' && typeof settings.finnhubApiKey === 'string') {
        settings.finnhubApiKey = settings.finnhubApiKey ? '[REDACTED]' : '';
        return JSON.stringify(parsed, null, 2);
      }
    }
  } catch {
    // Fallback regex redaction for truncated JSON.
    return raw.replace(/"finnhubApiKey"\s*:\s*"[^"]*"/g, '"finnhubApiKey":"[REDACTED]"');
  }
  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateQuotes(raw: unknown): Record<string, Quote> {
  if (!isRecord(raw)) return {};
  const out: Record<string, Quote> = {};
  for (const [ticker, val] of Object.entries(raw)) {
    if (!isRecord(val)) continue;
    const price = val.price;
    const fetchedAt = val.fetchedAt;
    const source = val.source;
    if (
      typeof price === 'number' &&
      Number.isFinite(price) &&
      price > 0 &&
      typeof fetchedAt === 'number' &&
      Number.isFinite(fetchedAt) &&
      (source === 'finnhub' || source === 'mock')
    ) {
      out[ticker] = {
        ticker,
        price,
        fetchedAt,
        source,
        ...(typeof val.marketTimestamp === 'number' && Number.isFinite(val.marketTimestamp)
          ? { marketTimestamp: val.marketTimestamp }
          : {}),
      };
    }
  }
  return out;
}

function validateManualPrices(raw: unknown): Record<string, ManualPrice> {
  if (!isRecord(raw)) return {};
  const out: Record<string, ManualPrice> = {};
  for (const [ticker, val] of Object.entries(raw)) {
    if (!isRecord(val)) continue;
    if (
      typeof val.price === 'number' &&
      Number.isFinite(val.price) &&
      val.price > 0 &&
      typeof val.updatedAt === 'number' &&
      Number.isFinite(val.updatedAt)
    ) {
      out[ticker] = {
        price: val.price,
        updatedAt: val.updatedAt,
        ...(typeof val.note === 'string' && val.note.trim() ? { note: val.note.trim() } : {}),
      };
    }
  }
  return out;
}

function validateSession(raw: unknown): BuyingSession | null {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw) || typeof raw.id !== 'string' || !Array.isArray(raw.steps)) return null;
  const steps: SessionStep[] = [];
  for (const s of raw.steps) {
    if (!isRecord(s)) return null;
    if (
      typeof s.ticker !== 'string' ||
      typeof s.leafAssetClassName !== 'string' ||
      !Array.isArray(s.assetClassPath) ||
      typeof s.plannedShares !== 'number' ||
      !Number.isFinite(s.plannedShares) ||
      s.plannedShares <= 0 ||
      typeof s.estimatedUnitPrice !== 'number' ||
      !Number.isFinite(s.estimatedUnitPrice) ||
      s.estimatedUnitPrice <= 0 ||
      typeof s.estimatedAmount !== 'number' ||
      !Number.isFinite(s.estimatedAmount) ||
      (s.status !== 'pending' && s.status !== 'bought' && s.status !== 'skipped')
    ) {
      return null;
    }
    steps.push({
      ticker: s.ticker,
      leafAssetClassName: s.leafAssetClassName,
      assetClassPath: s.assetClassPath.filter((p): p is string => typeof p === 'string'),
      plannedShares: s.plannedShares,
      estimatedUnitPrice: s.estimatedUnitPrice,
      estimatedAmount: s.estimatedAmount,
      status: s.status,
      ...(typeof s.tradeLogId === 'string' ? { tradeLogId: s.tradeLogId } : {}),
    });
  }
  if (steps.length === 0) return null;

  let currentStepIndex: number | null = null;
  if (
    typeof raw.currentStepIndex === 'number' &&
    Number.isInteger(raw.currentStepIndex) &&
    raw.currentStepIndex >= 0 &&
    raw.currentStepIndex < steps.length
  ) {
    currentStepIndex = raw.currentStepIndex;
  }

  return { id: raw.id, currentStepIndex, steps };
}

function validateHistory(raw: unknown): TradeLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: TradeLogEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.id === 'string' &&
      typeof item.date === 'string' &&
      typeof item.ticker === 'string' &&
      typeof item.shares === 'number' &&
      Number.isFinite(item.shares) &&
      item.shares > 0 &&
      typeof item.cashDeducted === 'number' &&
      Number.isFinite(item.cashDeducted) &&
      item.cashDeducted >= 0 &&
      typeof item.sessionId === 'string' &&
      typeof item.undone === 'boolean'
    ) {
      entries.push({
        id: item.id,
        date: item.date,
        ticker: item.ticker,
        shares: item.shares,
        cashDeducted: item.cashDeducted,
        sessionId: item.sessionId,
        undone: item.undone,
      });
    }
  }
  return entries;
}

function validateSettings(raw: unknown): AppSettings {
  const defaults = createDefaultState().settings;
  if (!isRecord(raw)) return defaults;
  return {
    quoteProvider: raw.quoteProvider === 'mock' ? 'mock' : 'finnhub',
    finnhubApiKey: typeof raw.finnhubApiKey === 'string' ? raw.finnhubApiKey : '',
    dismissedInstallBanner: raw.dismissedInstallBanner === true,
  };
}

export function trimHistory(
  history: TradeLogEntry[],
  activeSessionId: string | null,
): TradeLogEntry[] {
  if (history.length <= MAX_HISTORY_ENTRIES) {
    return history;
  }
  // Never evict entries belonging to the active session so in-session Undo always works.
  const result: TradeLogEntry[] = [];
  const activeCount = activeSessionId
    ? history.filter((e) => e.sessionId === activeSessionId).length
    : 0;
  let remainingBudget = Math.max(0, MAX_HISTORY_ENTRIES - activeCount);

  for (const entry of history) {
    if (activeSessionId && entry.sessionId === activeSessionId) {
      result.push(entry);
    } else if (remainingBudget > 0) {
      result.push(entry);
      remainingBudget -= 1;
    }
  }
  return result;
}

export function loadAppState(): LoadStateResult {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return {
      status: 'storage_unavailable',
      state: createDefaultState(),
      message: 'Browser storage is unavailable. Changes will not persist after closing.',
    };
  }

  if (raw === null) {
    return { status: 'empty', state: createDefaultState() };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupt',
      message: 'Saved portfolio data could not be parsed as JSON.',
      redactedRaw: redactApiKey(raw),
    };
  }

  if (!isRecord(parsed) || typeof parsed.schemaVersion !== 'number') {
    return {
      status: 'corrupt',
      message: 'Saved portfolio data is missing a valid schemaVersion.',
      redactedRaw: redactApiKey(raw),
    };
  }

  if (parsed.schemaVersion > CURRENT_SCHEMA_VERSION) {
    return { status: 'future_version', schemaVersion: parsed.schemaVersion };
  }

  if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    return {
      status: 'corrupt',
      message: `Unsupported schema version: ${parsed.schemaVersion}.`,
      redactedRaw: redactApiKey(raw),
    };
  }

  let portfolio: PortfolioConfig | null = null;
  if (parsed.portfolio !== null && parsed.portfolio !== undefined) {
    const errors = validatePortfolioConfig(parsed.portfolio as PortfolioConfig);
    if (errors.length > 0) {
      return {
        status: 'corrupt',
        message: `Saved portfolio failed validation: ${errors[0]}`,
        redactedRaw: redactApiKey(raw),
      };
    }
    portfolio = parsed.portfolio as PortfolioConfig;
  }

  const activeSession = portfolio ? validateSession(parsed.activeSession) : null;
  const history = trimHistory(validateHistory(parsed.history), activeSession?.id ?? null);

  return {
    status: 'ok',
    state: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      portfolio,
      quotes: validateQuotes(parsed.quotes),
      manualPrices: validateManualPrices(parsed.manualPrices),
      activeSession,
      history,
      settings: validateSettings(parsed.settings),
    },
  };
}

export function saveAppState(state: AppStateV1): SaveStateResult {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Storage quota exceeded. Export a YAML backup and clear old data.'
        : 'Unable to save to browser storage.';
    return { ok: false, error: message };
  }
}

export function clearAppState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in restricted environments.
  }
}
