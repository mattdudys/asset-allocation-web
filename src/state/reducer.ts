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
  createDefaultState,
  type AppStateV1,
  type SessionStep,
  type TradeLogEntry,
} from './schema.ts';
import { trimHistory } from './storage.ts';

export type AppAction =
  | { type: 'HYDRATE'; state: AppStateV1 }
  | { type: 'START_SESSION'; plan: BuyPlan; sessionId?: string }
  | { type: 'MARK_BOUGHT'; ticker: string; tradeLogId?: string; nowIso?: string }
  | { type: 'SKIP_STEP'; ticker: string }
  | { type: 'SELECT_STEP'; ticker: string }
  | { type: 'UNDO_BUY'; tradeLogId: string }
  | { type: 'FINISH_SESSION' }
  | { type: 'CANCEL_SESSION' }
  | { type: 'UPDATE_CASH_AND_TARGET'; cashValue: number; cashTarget: number | null }
  | { type: 'UPDATE_HOLDING_SHARES'; ticker: string; shares: number }
  | { type: 'IMPORT_PORTFOLIO'; config: PortfolioConfig }
  | { type: 'LOAD_DEMO'; config: PortfolioConfig; mockQuotes: Record<string, Quote> }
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

function pruneManualPrices(
  manualPrices: Record<string, ManualPrice>,
  config: PortfolioConfig,
): Record<string, ManualPrice> {
  const validTickers = new Set<string>();
  collectReferencedTickers(config.assetClasses, validTickers);
  const next: Record<string, ManualPrice> = {};
  for (const [ticker, entry] of Object.entries(manualPrices)) {
    if (validTickers.has(ticker)) {
      next[ticker] = entry;
    }
  }
  return next;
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

export function appReducer(state: AppStateV1, action: AppAction): AppStateV1 {
  switch (action.type) {
    case 'HYDRATE':
      return action.state;

    case 'START_SESSION': {
      // Idempotent guard: never overwrite an active session.
      if (state.activeSession !== null || !state.portfolio || action.plan.orders.length === 0) {
        return state;
      }
      const steps: SessionStep[] = action.plan.orders.map((order) => ({
        ticker: order.ticker,
        assetClassPath: order.assetClassPath,
        leafAssetClassName: order.leafAssetClassName,
        plannedShares: order.shares,
        estimatedUnitPrice: order.unitPrice,
        estimatedAmount: order.estimatedAmount,
        status: 'pending',
      }));
      return {
        ...state,
        activeSession: {
          id: action.sessionId ?? generateId(),
          currentStepIndex: 0,
          steps,
        },
      };
    }

    case 'MARK_BOUGHT': {
      const session = state.activeSession;
      const portfolio = state.portfolio;
      if (!session || !portfolio) return state;

      const stepIndex = session.steps.findIndex((s) => s.ticker === action.ticker);
      const step = stepIndex >= 0 ? session.steps[stepIndex] : undefined;
      if (!step || step.status === 'bought') return state; // Idempotent on double-tap

      const tradeLogId = action.tradeLogId ?? generateId();
      const prevShares = portfolio.holdings[step.ticker] ?? 0;
      const nextShares = roundShares(prevShares + step.plannedShares);
      const prevCash = portfolio.cashValue;
      const nextCash = roundCash(Math.max(0, prevCash - step.estimatedAmount));
      const cashDeducted = roundCash(Math.max(0, prevCash - nextCash));

      const nextSteps = session.steps.map((s, idx) =>
        idx === stepIndex ? { ...s, status: 'bought' as const, tradeLogId } : s,
      );

      const newEntry: TradeLogEntry = {
        id: tradeLogId,
        date: action.nowIso ?? new Date().toISOString(),
        ticker: step.ticker,
        shares: step.plannedShares,
        cashDeducted,
        sessionId: session.id,
        undone: false,
      };

      return {
        ...state,
        portfolio: {
          ...portfolio,
          cashValue: nextCash,
          holdings: {
            ...portfolio.holdings,
            [step.ticker]: nextShares,
          },
        },
        activeSession: {
          ...session,
          steps: nextSteps,
          currentStepIndex: findNextPendingIndex(nextSteps, stepIndex),
        },
        history: trimHistory([newEntry, ...state.history], session.id),
      };
    }

    case 'SKIP_STEP': {
      const session = state.activeSession;
      if (!session) return state;
      const stepIndex = session.steps.findIndex((s) => s.ticker === action.ticker);
      const step = stepIndex >= 0 ? session.steps[stepIndex] : undefined;
      if (!step || step.status === 'bought') return state;

      const nextSteps = session.steps.map((s, idx) =>
        idx === stepIndex ? { ...s, status: 'skipped' as const } : s,
      );
      return {
        ...state,
        activeSession: {
          ...session,
          steps: nextSteps,
          currentStepIndex: findNextPendingIndex(nextSteps, stepIndex),
        },
      };
    }

    case 'SELECT_STEP': {
      const session = state.activeSession;
      if (!session) return state;
      const stepIndex = session.steps.findIndex((s) => s.ticker === action.ticker);
      if (stepIndex < 0) return state;
      return {
        ...state,
        activeSession: {
          ...session,
          currentStepIndex: stepIndex,
        },
      };
    }

    case 'UNDO_BUY': {
      // Option B: Undo is strictly in-session only.
      const session = state.activeSession;
      const portfolio = state.portfolio;
      if (!session || !portfolio) return state;

      const entry = state.history.find((e) => e.id === action.tradeLogId);
      if (!entry || entry.undone || entry.sessionId !== session.id) return state;

      const stepIndex = session.steps.findIndex((s) => s.tradeLogId === entry.id);
      if (stepIndex < 0) return state;

      const currentShares = portfolio.holdings[entry.ticker] ?? 0;
      const nextShares = roundShares(Math.max(0, currentShares - entry.shares));
      const nextCash = roundCash(portfolio.cashValue + entry.cashDeducted);

      const nextSteps = session.steps.map((s, idx) => {
        if (idx !== stepIndex) return s;
        const { tradeLogId: _removed, ...rest } = s;
        return { ...rest, status: 'pending' as const };
      });

      const nextHistory = state.history.map((e) =>
        e.id === entry.id ? { ...e, undone: true } : e,
      );

      return {
        ...state,
        portfolio: {
          ...portfolio,
          cashValue: nextCash,
          holdings: {
            ...portfolio.holdings,
            [entry.ticker]: nextShares,
          },
        },
        activeSession: {
          ...session,
          steps: nextSteps,
          currentStepIndex: stepIndex,
        },
        history: nextHistory,
      };
    }

    case 'FINISH_SESSION':
    case 'CANCEL_SESSION':
      if (state.activeSession === null) return state;
      return { ...state, activeSession: null };

    case 'UPDATE_CASH_AND_TARGET': {
      if (state.activeSession !== null || !state.portfolio) return state;
      if (!Number.isFinite(action.cashValue) || action.cashValue < 0) return state;
      if (
        action.cashTarget !== null &&
        (!Number.isFinite(action.cashTarget) || action.cashTarget < 0)
      ) {
        return state;
      }
      return {
        ...state,
        portfolio: {
          ...state.portfolio,
          cashValue: roundCash(action.cashValue),
          cashTarget: action.cashTarget === null ? null : roundCash(action.cashTarget),
        },
      };
    }

    case 'UPDATE_HOLDING_SHARES': {
      if (state.activeSession !== null || !state.portfolio) return state;
      const ticker = action.ticker.trim().toUpperCase();
      if (!ticker || !Number.isFinite(action.shares) || action.shares < 0) return state;
      return {
        ...state,
        portfolio: {
          ...state.portfolio,
          holdings: {
            ...state.portfolio.holdings,
            [ticker]: roundShares(action.shares),
          },
        },
      };
    }

    case 'IMPORT_PORTFOLIO': {
      if (state.activeSession !== null) return state;
      if (validatePortfolioConfig(action.config).length > 0) return state;
      return {
        ...state,
        portfolio: action.config,
        manualPrices: pruneManualPrices(state.manualPrices, action.config),
      };
    }

    case 'LOAD_DEMO':
      return {
        ...state,
        portfolio: action.config,
        quotes: action.mockQuotes,
        manualPrices: {},
        activeSession: null,
        history: [],
        settings: {
          ...state.settings,
          quoteProvider: 'mock',
        },
      };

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
      if (state.activeSession !== null) return state;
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
