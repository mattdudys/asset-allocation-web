import type { PortfolioConfig } from '../domain/types.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';

export const STORAGE_KEY = 'asset_allocation_web:v1';
export const CURRENT_SCHEMA_VERSION = 2;
export const MAX_HISTORY_ENTRIES = 500;
export const DEFAULT_ACCOUNT_NAME = 'My Portfolio';

export type TabId = 'invest' | 'portfolio' | 'holdings' | 'history' | 'settings';

export interface SessionStep {
  readonly side?: 'buy' | 'sell';
  readonly ticker: string;
  readonly assetClassPath: string[];
  readonly leafAssetClassName: string;
  readonly plannedShares: number;
  readonly estimatedUnitPrice: number;
  readonly estimatedAmount: number;
  readonly status: 'pending' | 'bought' | 'skipped';
  readonly tradeLogId?: string;
}

export interface BuyingSession {
  readonly id: string;
  readonly currentStepIndex: number | null;
  readonly steps: SessionStep[];
}

export interface TradeLogEntry {
  readonly id: string;
  readonly date: string;
  readonly side?: 'buy' | 'sell';
  readonly ticker: string;
  readonly shares: number;
  readonly cashDeducted: number;
  readonly cashProceeds?: number;
  readonly sessionId: string;
  readonly undone: boolean;
}

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly portfolio: PortfolioConfig;
  readonly activeSession: BuyingSession | null;
  readonly history: TradeLogEntry[];
}

export interface AppSettings {
  readonly quoteProvider: 'finnhub' | 'mock';
  readonly finnhubApiKey: string;
  readonly dismissedInstallBanner: boolean;
}

export interface AppStateV2 {
  readonly schemaVersion: 2;
  readonly accounts: Account[];
  readonly activeAccountId: string | null;
  readonly quotes: Record<string, Quote>;
  readonly manualPrices: Record<string, ManualPrice>;
  readonly settings: AppSettings;
}

export type AppState = AppStateV2;

export function getActiveAccount(state: AppStateV2): Account | null {
  if (state.accounts.length === 0) return null;
  if (state.activeAccountId !== null) {
    const match = state.accounts.find((a) => a.id === state.activeAccountId);
    if (match) return match;
  }
  return state.accounts[0] ?? null;
}

export function createDefaultState(): AppStateV2 {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    accounts: [],
    activeAccountId: null,
    quotes: {},
    manualPrices: {},
    settings: {
      quoteProvider: 'finnhub',
      finnhubApiKey: '',
      dismissedInstallBanner: false,
    },
  };
}
