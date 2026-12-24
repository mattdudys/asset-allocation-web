import { validatePortfolioConfig } from '../domain/validation.ts';
import type { PortfolioConfig } from '../domain/types.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_ACCOUNT_NAME,
  MAX_HISTORY_ENTRIES,
  STORAGE_KEY,
  createDefaultState,
  type Account,
  type AppSettings,
  type AppStateV2,
  type BuyingSession,
  type SessionStep,
  type TradeLogEntry,
} from './schema.ts';

export type LoadStateResult =
  | { readonly status: 'ok'; readonly state: AppStateV2; readonly migratedFromV1?: boolean }
  | { readonly status: 'empty'; readonly state: AppStateV2 }
  | { readonly status: 'future_version'; readonly schemaVersion: number }
  | { readonly status: 'corrupt'; readonly message: string; readonly redactedRaw: string }
  | {
      readonly status: 'storage_unavailable';
      readonly state: AppStateV2;
      readonly message: string;
    };

export type SaveStateResult =
  { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface BackupPayloadV2 {
  readonly app: 'asset-allocation-web';
  readonly schemaVersion: 2;
  readonly exportedAt: string;
  readonly accounts: Account[];
  readonly activeAccountId: string | null;
  readonly manualPrices: Record<string, ManualPrice>;
  readonly quoteProvider: 'finnhub' | 'mock';
}

export type BackupParseResult =
  | { readonly ok: true; readonly backup: BackupPayloadV2 }
  | { readonly ok: false; readonly error: string };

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
        ...(val.fixed === true ? { fixed: true } : {}),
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
      (s.status !== 'pending' && s.status !== 'bought' && s.status !== 'skipped') ||
      (s.side !== undefined && s.side !== 'buy' && s.side !== 'sell')
    ) {
      return null;
    }
    steps.push({
      ...(s.side === 'buy' || s.side === 'sell' ? { side: s.side } : {}),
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
      typeof item.undone === 'boolean' &&
      (item.side === undefined || item.side === 'buy' || item.side === 'sell')
    ) {
      entries.push({
        id: item.id,
        date: item.date,
        ...(item.side === 'buy' || item.side === 'sell' ? { side: item.side } : {}),
        ticker: item.ticker,
        shares: item.shares,
        cashDeducted: item.cashDeducted,
        ...(typeof item.cashProceeds === 'number' &&
        Number.isFinite(item.cashProceeds) &&
        item.cashProceeds >= 0
          ? { cashProceeds: item.cashProceeds }
          : {}),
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

function validateAccountsArray(
  raw: unknown,
):
  | { readonly ok: true; readonly accounts: Account[] }
  | { readonly ok: false; readonly error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'accounts must be an array.' };
  }
  const accounts: Account[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) {
      return { ok: false, error: `Account at index ${i} is not an object.` };
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id) {
      return { ok: false, error: `Account at index ${i} is missing a valid id.` };
    }
    if (seenIds.has(id)) {
      return { ok: false, error: `Duplicate account id "${id}".` };
    }
    seenIds.add(id);

    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name) {
      return { ok: false, error: `Account "${id}" must have a non-empty name.` };
    }

    if (!isRecord(item.portfolio)) {
      return { ok: false, error: `Account "${name}" is missing a valid portfolio.` };
    }
    const portfolioErrors = validatePortfolioConfig(item.portfolio as unknown as PortfolioConfig);
    if (portfolioErrors.length > 0) {
      return { ok: false, error: `Account "${name}" failed validation: ${portfolioErrors[0]}` };
    }

    const activeSession = validateSession(item.activeSession);
    const history = trimHistory(validateHistory(item.history), activeSession?.id ?? null);
    accounts.push({
      id,
      name,
      portfolio: item.portfolio as unknown as PortfolioConfig,
      activeSession,
      history,
    });
  }
  return { ok: true, accounts };
}

function resolveActiveAccountId(rawActiveId: unknown, accounts: Account[]): string | null {
  if (accounts.length === 0) return null;
  if (typeof rawActiveId === 'string' && accounts.some((a) => a.id === rawActiveId)) {
    return rawActiveId;
  }
  return accounts[0]?.id ?? null;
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

  if (parsed.schemaVersion === 1) {
    let portfolio: PortfolioConfig | null = null;
    if (parsed.portfolio !== null && parsed.portfolio !== undefined) {
      if (!isRecord(parsed.portfolio)) {
        return {
          status: 'corrupt',
          message: 'Saved portfolio must be an object.',
          redactedRaw: redactApiKey(raw),
        };
      }
      const errors = validatePortfolioConfig(parsed.portfolio as unknown as PortfolioConfig);
      if (errors.length > 0) {
        return {
          status: 'corrupt',
          message: `Saved portfolio failed validation: ${errors[0]}`,
          redactedRaw: redactApiKey(raw),
        };
      }
      portfolio = parsed.portfolio as unknown as PortfolioConfig;
    }

    const accounts: Account[] = [];
    if (portfolio !== null) {
      const activeSession = validateSession(parsed.activeSession);
      const history = trimHistory(validateHistory(parsed.history), activeSession?.id ?? null);
      accounts.push({
        id: 'account-default',
        name: DEFAULT_ACCOUNT_NAME,
        portfolio,
        activeSession,
        history,
      });
    }

    return {
      status: 'ok',
      migratedFromV1: true,
      state: {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        accounts,
        activeAccountId: accounts[0]?.id ?? null,
        quotes: validateQuotes(parsed.quotes),
        manualPrices: validateManualPrices(parsed.manualPrices),
        settings: validateSettings(parsed.settings),
      },
    };
  }

  if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    return {
      status: 'corrupt',
      message: `Unsupported schema version: ${parsed.schemaVersion}.`,
      redactedRaw: redactApiKey(raw),
    };
  }

  const accountsResult = validateAccountsArray(parsed.accounts);
  if (!accountsResult.ok) {
    return {
      status: 'corrupt',
      message: `Saved accounts failed validation: ${accountsResult.error}`,
      redactedRaw: redactApiKey(raw),
    };
  }

  return {
    status: 'ok',
    state: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      accounts: accountsResult.accounts,
      activeAccountId: resolveActiveAccountId(parsed.activeAccountId, accountsResult.accounts),
      quotes: validateQuotes(parsed.quotes),
      manualPrices: validateManualPrices(parsed.manualPrices),
      settings: validateSettings(parsed.settings),
    },
  };
}

export function serializeBackupJson(
  state: AppStateV2,
  nowIso: string = new Date().toISOString(),
): string {
  const payload: BackupPayloadV2 = {
    app: 'asset-allocation-web',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: nowIso,
    accounts: state.accounts,
    activeAccountId: state.activeAccountId,
    manualPrices: state.manualPrices,
    quoteProvider: state.settings.quoteProvider,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupJson(raw: string): BackupParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }

  if (!isRecord(parsed) || typeof parsed.schemaVersion !== 'number') {
    return { ok: false, error: 'Backup file is missing a valid schemaVersion.' };
  }

  if (parsed.schemaVersion === 1) {
    if (!isRecord(parsed.portfolio)) {
      return { ok: false, error: 'Backup file contains no portfolio to restore.' };
    }
    const portfolioErrors = validatePortfolioConfig(parsed.portfolio as unknown as PortfolioConfig);
    if (portfolioErrors.length > 0) {
      return { ok: false, error: `Invalid portfolio: ${portfolioErrors[0]}` };
    }
    const activeSession = validateSession(parsed.activeSession);
    const history = trimHistory(validateHistory(parsed.history), activeSession?.id ?? null);
    const account: Account = {
      id: 'account-default',
      name: DEFAULT_ACCOUNT_NAME,
      portfolio: parsed.portfolio as unknown as PortfolioConfig,
      activeSession,
      history,
    };
    const settingsRaw = isRecord(parsed.settings) ? parsed.settings : undefined;
    const quoteProvider = settingsRaw?.quoteProvider === 'mock' ? 'mock' : 'finnhub';
    return {
      ok: true,
      backup: {
        app: 'asset-allocation-web',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        exportedAt:
          typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
        accounts: [account],
        activeAccountId: account.id,
        manualPrices: validateManualPrices(parsed.manualPrices),
        quoteProvider,
      },
    };
  }

  if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup schema version: ${parsed.schemaVersion}.` };
  }

  const accountsResult = validateAccountsArray(parsed.accounts);
  if (!accountsResult.ok) {
    return { ok: false, error: accountsResult.error };
  }
  if (accountsResult.accounts.length === 0) {
    return { ok: false, error: 'Backup file contains zero accounts.' };
  }

  const quoteProviderRaw =
    parsed.quoteProvider ?? (isRecord(parsed.settings) ? parsed.settings.quoteProvider : undefined);
  const quoteProvider = quoteProviderRaw === 'mock' ? 'mock' : 'finnhub';

  return {
    ok: true,
    backup: {
      app: 'asset-allocation-web',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt:
        typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
      accounts: accountsResult.accounts,
      activeAccountId: resolveActiveAccountId(parsed.activeAccountId, accountsResult.accounts),
      manualPrices: validateManualPrices(parsed.manualPrices),
      quoteProvider,
    },
  };
}

export function saveAppState(state: AppStateV2): SaveStateResult {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Storage quota exceeded. Export a backup and clear old data.'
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
