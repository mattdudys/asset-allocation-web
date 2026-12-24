import { roundCash, roundShares } from '../domain/rounding.ts';
import {
  isCompositeConfig,
  type AssetClassConfig,
  type BuyPlan,
  type PortfolioConfig,
} from '../domain/types.ts';
import { validatePortfolioConfig } from '../domain/validation.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';
import { generateId } from './ids.ts';
import {
  DEFAULT_ACCOUNT_NAME,
  createDefaultState,
  getActiveAccount,
  type Account,
  type AppStateV2,
  type SessionStep,
  type TradeLogEntry,
} from './schema.ts';
import { trimHistory, type BackupPayloadV2 } from './storage.ts';

export type AppAction =
  | { type: 'HYDRATE'; state: AppStateV2 }
  | { type: 'START_SESSION'; plan: BuyPlan; sessionId?: string }
  | { type: 'MARK_BOUGHT'; ticker: string; tradeLogId?: string; nowIso?: string }
  | { type: 'SKIP_STEP'; ticker: string }
  | { type: 'SELECT_STEP'; ticker: string }
  | { type: 'UNDO_BUY'; tradeLogId: string }
  | { type: 'FINISH_SESSION' }
  | { type: 'CANCEL_SESSION' }
  | { type: 'UPDATE_CASH_AND_TARGET'; cashValue: number; cashTarget: number | null }
  | { type: 'UPDATE_HOLDING_SHARES'; ticker: string; shares: number; accountId?: string }
  | {
      type: 'IMPORT_PORTFOLIO';
      config: PortfolioConfig;
      accountName?: string;
      accountId?: string;
    }
  | {
      type: 'UPDATE_PORTFOLIO_STRUCTURE';
      config: PortfolioConfig;
      accountId?: string;
    }
  | {
      type: 'ADD_ACCOUNT';
      name: string;
      config: PortfolioConfig;
      accountId?: string;
      mockQuotes?: Record<string, Quote>;
    }
  | { type: 'SELECT_ACCOUNT'; accountId: string }
  | { type: 'RENAME_ACCOUNT'; accountId: string; name: string }
  | { type: 'DELETE_ACCOUNT'; accountId: string }
  | { type: 'RESTORE_BACKUP'; backup: BackupPayloadV2 }
  | {
      type: 'LOAD_DEMO';
      config: PortfolioConfig;
      mockQuotes: Record<string, Quote>;
      accountId?: string;
    }
  | { type: 'MERGE_QUOTES'; quotes: Record<string, Quote>; provider: 'finnhub' | 'mock' }
  | { type: 'SET_QUOTE_PROVIDER'; provider: 'finnhub' | 'mock' }
  | { type: 'SET_MANUAL_PRICE'; ticker: string; manualPrice: ManualPrice }
  | { type: 'CLEAR_MANUAL_PRICE'; ticker: string }
  | { type: 'SET_API_KEY'; apiKey: string }
  | { type: 'DISMISS_INSTALL_BANNER' }
  | { type: 'RESET_ALL_DATA' };

function collectReferencedTickers(nodes: AssetClassConfig[], out: Set<string>): void {
  for (const node of nodes) {
    if (isCompositeConfig(node)) {
      collectReferencedTickers(node.assetClasses, out);
    } else {
      for (const ticker of node.holdings) {
        out.add(ticker.trim().toUpperCase());
      }
    }
  }
}

function pruneManualPricesAcrossAccounts(
  manualPrices: Record<string, ManualPrice>,
  accounts: Account[],
): Record<string, ManualPrice> {
  const validTickers = new Set<string>();
  for (const account of accounts) {
    collectReferencedTickers(account.portfolio.assetClasses, validTickers);
  }
  const next: Record<string, ManualPrice> = {};
  for (const [ticker, entry] of Object.entries(manualPrices)) {
    if (validTickers.has(ticker)) {
      next[ticker] = entry;
    }
  }
  return next;
}

function updateAccount(
  state: AppStateV2,
  accountId: string,
  updater: (account: Account) => Account,
): AppStateV2 {
  const idx = state.accounts.findIndex((a) => a.id === accountId);
  if (idx < 0) return state;
  const current = state.accounts[idx];
  if (!current) return state;
  const updated = updater(current);
  if (updated === current) return state;
  const nextAccounts = state.accounts.slice();
  nextAccounts[idx] = updated;
  return { ...state, accounts: nextAccounts };
}

function findNextPendingIndex(steps: SessionStep[], fromIndex: number): number | null {
  for (let i = fromIndex + 1; i < steps.length; i += 1) {
    if (steps[i]?.status === 'pending') return i;
  }
  for (let i = 0; i < fromIndex; i += 1) {
    if (steps[i]?.status === 'pending') return i;
  }
  return null;
}

export function appReducer(state: AppStateV2, action: AppAction): AppStateV2 {
  switch (action.type) {
    case 'HYDRATE':
      return action.state;

    case 'START_SESSION': {
      const account = getActiveAccount(state);
      // Idempotent guard: never overwrite an active session.
      if (!account || account.activeSession !== null || action.plan.orders.length === 0) {
        return state;
      }
      const steps: SessionStep[] = action.plan.orders.map((order) => ({
        side: order.side,
        ticker: order.ticker,
        assetClassPath: order.assetClassPath,
        leafAssetClassName: order.leafAssetClassName,
        plannedShares: order.shares,
        estimatedUnitPrice: order.unitPrice,
        estimatedAmount: order.estimatedAmount,
        status: 'pending',
      }));
      return updateAccount(state, account.id, (acct) => ({
        ...acct,
        activeSession: {
          id: action.sessionId ?? generateId(),
          currentStepIndex: 0,
          steps,
        },
      }));
    }

    case 'MARK_BOUGHT': {
      const account = getActiveAccount(state);
      const session = account?.activeSession;
      if (!account || !session) return state;

      const stepIndex = session.steps.findIndex((s) => s.ticker === action.ticker);
      const step = stepIndex >= 0 ? session.steps[stepIndex] : undefined;
      if (!step || step.status === 'bought') return state; // Idempotent on double-tap

      const tradeLogId = action.tradeLogId ?? generateId();
      const prevShares = account.portfolio.holdings[step.ticker] ?? 0;
      const prevCash = account.portfolio.cashValue;
      const isSell = step.side === 'sell';

      let nextShares: number;
      let nextCash: number;
      let newEntry: TradeLogEntry;

      if (isSell) {
        nextShares = roundShares(Math.max(0, prevShares - step.plannedShares));
        const actualSharesSold = roundShares(Math.max(0, prevShares - nextShares));
        const cashProceeds =
          actualSharesSold === step.plannedShares
            ? roundCash(step.estimatedAmount)
            : roundCash(actualSharesSold * step.estimatedUnitPrice);
        nextCash = roundCash(prevCash + cashProceeds);
        newEntry = {
          id: tradeLogId,
          date: action.nowIso ?? new Date().toISOString(),
          side: 'sell',
          ticker: step.ticker,
          shares: actualSharesSold,
          cashDeducted: 0,
          cashProceeds,
          sessionId: session.id,
          undone: false,
        };
      } else {
        nextShares = roundShares(prevShares + step.plannedShares);
        nextCash = roundCash(Math.max(0, prevCash - step.estimatedAmount));
        const cashDeducted = roundCash(Math.max(0, prevCash - nextCash));
        newEntry = {
          id: tradeLogId,
          date: action.nowIso ?? new Date().toISOString(),
          side: 'buy',
          ticker: step.ticker,
          shares: step.plannedShares,
          cashDeducted,
          sessionId: session.id,
          undone: false,
        };
      }

      const nextSteps = session.steps.map((s, idx) =>
        idx === stepIndex ? { ...s, status: 'bought' as const, tradeLogId } : s,
      );

      return updateAccount(state, account.id, (acct) => ({
        ...acct,
        portfolio: {
          ...acct.portfolio,
          cashValue: nextCash,
          holdings: {
            ...acct.portfolio.holdings,
            [step.ticker]: nextShares,
          },
        },
        activeSession: {
          ...session,
          steps: nextSteps,
          currentStepIndex: findNextPendingIndex(nextSteps, stepIndex),
        },
        history: trimHistory([newEntry, ...acct.history], session.id),
      }));
    }

    case 'SKIP_STEP': {
      const account = getActiveAccount(state);
      const session = account?.activeSession;
      if (!account || !session) return state;
      const stepIndex = session.steps.findIndex((s) => s.ticker === action.ticker);
      const step = stepIndex >= 0 ? session.steps[stepIndex] : undefined;
      if (!step || step.status === 'bought') return state;

      const nextSteps = session.steps.map((s, idx) =>
        idx === stepIndex ? { ...s, status: 'skipped' as const } : s,
      );
      return updateAccount(state, account.id, (acct) => ({
        ...acct,
        activeSession: {
          ...session,
          steps: nextSteps,
          currentStepIndex: findNextPendingIndex(nextSteps, stepIndex),
        },
      }));
    }

    case 'SELECT_STEP': {
      const account = getActiveAccount(state);
      const session = account?.activeSession;
      if (!account || !session) return state;
      const stepIndex = session.steps.findIndex((s) => s.ticker === action.ticker);
      if (stepIndex < 0) return state;
      return updateAccount(state, account.id, (acct) => ({
        ...acct,
        activeSession: {
          ...session,
          currentStepIndex: stepIndex,
        },
      }));
    }

    case 'UNDO_BUY': {
      // Option B: Undo is strictly in-session only.
      const account = getActiveAccount(state);
      const session = account?.activeSession;
      if (!account || !session) return state;

      const entry = account.history.find((e) => e.id === action.tradeLogId);
      if (!entry || entry.undone || entry.sessionId !== session.id) return state;

      const stepIndex = session.steps.findIndex((s) => s.tradeLogId === entry.id);
      if (stepIndex < 0) return state;

      const currentShares = account.portfolio.holdings[entry.ticker] ?? 0;
      const isSell = entry.side === 'sell';
      const nextShares = isSell
        ? roundShares(currentShares + entry.shares)
        : roundShares(Math.max(0, currentShares - entry.shares));
      const nextCash = isSell
        ? roundCash(Math.max(0, account.portfolio.cashValue - (entry.cashProceeds ?? 0)))
        : roundCash(account.portfolio.cashValue + entry.cashDeducted);

      const nextSteps = session.steps.map((s, idx) => {
        if (idx !== stepIndex) return s;
        const { tradeLogId: _removed, ...rest } = s;
        return { ...rest, status: 'pending' as const };
      });

      const nextHistory = account.history.map((e) =>
        e.id === entry.id ? { ...e, undone: true } : e,
      );

      return updateAccount(state, account.id, (acct) => ({
        ...acct,
        portfolio: {
          ...acct.portfolio,
          cashValue: nextCash,
          holdings: {
            ...acct.portfolio.holdings,
            [entry.ticker]: nextShares,
          },
        },
        activeSession: {
          ...session,
          steps: nextSteps,
          currentStepIndex: stepIndex,
        },
        history: nextHistory,
      }));
    }

    case 'FINISH_SESSION':
    case 'CANCEL_SESSION': {
      const account = getActiveAccount(state);
      if (!account || account.activeSession === null) return state;
      return updateAccount(state, account.id, (acct) => ({ ...acct, activeSession: null }));
    }

    case 'UPDATE_CASH_AND_TARGET': {
      const account = getActiveAccount(state);
      if (!account || account.activeSession !== null) return state;
      if (!Number.isFinite(action.cashValue) || action.cashValue < 0) return state;
      if (
        action.cashTarget !== null &&
        (!Number.isFinite(action.cashTarget) || action.cashTarget < 0)
      ) {
        return state;
      }
      return updateAccount(state, account.id, (acct) => ({
        ...acct,
        portfolio: {
          ...acct.portfolio,
          cashValue: roundCash(action.cashValue),
          cashTarget: action.cashTarget === null ? null : roundCash(action.cashTarget),
        },
      }));
    }

    case 'UPDATE_HOLDING_SHARES': {
      const targetAccount = action.accountId
        ? state.accounts.find((a) => a.id === action.accountId)
        : getActiveAccount(state);
      if (!targetAccount || targetAccount.activeSession !== null) return state;
      const ticker = action.ticker.trim().toUpperCase();
      if (!ticker || !Number.isFinite(action.shares) || action.shares < 0) return state;
      return updateAccount(state, targetAccount.id, (acct) => ({
        ...acct,
        portfolio: {
          ...acct.portfolio,
          holdings: {
            ...acct.portfolio.holdings,
            [ticker]: roundShares(action.shares),
          },
        },
      }));
    }

    case 'IMPORT_PORTFOLIO': {
      if (validatePortfolioConfig(action.config).length > 0) return state;
      const activeAccount = getActiveAccount(state);
      if (!activeAccount) {
        const newAccount: Account = {
          id: action.accountId ?? generateId(),
          name: action.accountName?.trim() || DEFAULT_ACCOUNT_NAME,
          portfolio: action.config,
          activeSession: null,
          history: [],
        };
        return {
          ...state,
          accounts: [newAccount],
          activeAccountId: newAccount.id,
          manualPrices: pruneManualPricesAcrossAccounts(state.manualPrices, [newAccount]),
        };
      }
      if (activeAccount.activeSession !== null) return state;
      const updatedState = updateAccount(state, activeAccount.id, (acct) => ({
        ...acct,
        portfolio: action.config,
      }));
      return {
        ...updatedState,
        manualPrices: pruneManualPricesAcrossAccounts(
          updatedState.manualPrices,
          updatedState.accounts,
        ),
      };
    }

    case 'UPDATE_PORTFOLIO_STRUCTURE': {
      if (validatePortfolioConfig(action.config).length > 0) return state;
      const targetAccount = action.accountId
        ? state.accounts.find((a) => a.id === action.accountId)
        : getActiveAccount(state);
      if (!targetAccount || targetAccount.activeSession !== null) return state;
      const updatedState = updateAccount(state, targetAccount.id, (acct) => ({
        ...acct,
        portfolio: action.config,
      }));
      return {
        ...updatedState,
        manualPrices: pruneManualPricesAcrossAccounts(
          updatedState.manualPrices,
          updatedState.accounts,
        ),
      };
    }

    case 'ADD_ACCOUNT': {
      if (validatePortfolioConfig(action.config).length > 0) return state;
      const newId = action.accountId ?? generateId();
      const newName = action.name.trim() || `Account ${state.accounts.length + 1}`;
      const newAccount: Account = {
        id: newId,
        name: newName,
        portfolio: action.config,
        activeSession: null,
        history: [],
      };
      const nextQuotes =
        action.mockQuotes && state.settings.quoteProvider === 'mock'
          ? { ...state.quotes, ...action.mockQuotes }
          : state.quotes;
      return {
        ...state,
        accounts: [...state.accounts, newAccount],
        activeAccountId: newId,
        quotes: nextQuotes,
      };
    }

    case 'SELECT_ACCOUNT': {
      if (!state.accounts.some((a) => a.id === action.accountId)) return state;
      if (state.activeAccountId === action.accountId) return state;
      return {
        ...state,
        activeAccountId: action.accountId,
      };
    }

    case 'RENAME_ACCOUNT': {
      const trimmed = action.name.trim();
      if (!trimmed) return state;
      return updateAccount(state, action.accountId, (acct) =>
        acct.name === trimmed ? acct : { ...acct, name: trimmed },
      );
    }

    case 'DELETE_ACCOUNT': {
      const remaining = state.accounts.filter((a) => a.id !== action.accountId);
      if (remaining.length === state.accounts.length) return state;
      const nextActiveId =
        state.activeAccountId === action.accountId
          ? (remaining[0]?.id ?? null)
          : state.activeAccountId;
      return {
        ...state,
        accounts: remaining,
        activeAccountId: nextActiveId,
        manualPrices: pruneManualPricesAcrossAccounts(state.manualPrices, remaining),
      };
    }

    case 'RESTORE_BACKUP': {
      const { backup } = action;
      if (backup.accounts.length === 0) return state;
      const nextActiveId =
        backup.activeAccountId && backup.accounts.some((a) => a.id === backup.activeAccountId)
          ? backup.activeAccountId
          : (backup.accounts[0]?.id ?? null);
      return {
        ...state,
        accounts: backup.accounts,
        activeAccountId: nextActiveId,
        quotes: {},
        manualPrices: pruneManualPricesAcrossAccounts(backup.manualPrices, backup.accounts),
        settings: {
          ...state.settings,
          quoteProvider: backup.quoteProvider,
        },
      };
    }

    case 'LOAD_DEMO': {
      const demoAccount: Account = {
        id: action.accountId ?? generateId(),
        name: 'Demo Portfolio',
        portfolio: action.config,
        activeSession: null,
        history: [],
      };
      return {
        ...state,
        accounts: [demoAccount],
        activeAccountId: demoAccount.id,
        quotes: action.mockQuotes,
        manualPrices: {},
        settings: {
          ...state.settings,
          quoteProvider: 'mock',
        },
      };
    }

    case 'MERGE_QUOTES': {
      // Ignore late responses from a provider that is no longer active.
      if (action.provider !== state.settings.quoteProvider) return state;
      if (Object.keys(action.quotes).length === 0) return state;
      return {
        ...state,
        quotes: {
          ...state.quotes,
          ...action.quotes,
        },
      };
    }

    case 'SET_QUOTE_PROVIDER': {
      if (state.accounts.some((a) => a.activeSession !== null)) return state;
      if (state.settings.quoteProvider === action.provider) return state;
      return {
        ...state,
        quotes: {},
        settings: {
          ...state.settings,
          quoteProvider: action.provider,
        },
      };
    }

    case 'SET_MANUAL_PRICE': {
      const ticker = action.ticker.trim().toUpperCase();
      if (!ticker || !Number.isFinite(action.manualPrice.price) || action.manualPrice.price <= 0) {
        return state;
      }
      return {
        ...state,
        manualPrices: {
          ...state.manualPrices,
          [ticker]: action.manualPrice,
        },
      };
    }

    case 'CLEAR_MANUAL_PRICE': {
      const ticker = action.ticker.trim().toUpperCase();
      if (!(ticker in state.manualPrices)) return state;
      const next = { ...state.manualPrices };
      delete next[ticker];
      return {
        ...state,
        manualPrices: next,
      };
    }

    case 'SET_API_KEY':
      return {
        ...state,
        settings: {
          ...state.settings,
          finnhubApiKey: action.apiKey.trim(),
        },
      };

    case 'DISMISS_INSTALL_BANNER':
      return {
        ...state,
        settings: {
          ...state.settings,
          dismissedInstallBanner: true,
        },
      };

    case 'RESET_ALL_DATA':
      return createDefaultState();
  }
}
