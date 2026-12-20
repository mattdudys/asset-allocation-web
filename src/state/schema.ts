import type { PortfolioConfig } from '../domain/types.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';

export const STORAGE_KEY = 'asset_allocation_web:v1';
export const CURRENT_SCHEMA_VERSION = 1;
export const MAX_HISTORY_ENTRIES = 500;

export type TabId = 'invest' | 'portfolio' | 'holdings' | 'history' | 'settings';

export interface SessionStep {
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
  readonly ticker: string;
  readonly shares: number;
  readonly cashDeducted: number;
  readonly sessionId: string;
  readonly undone: boolean;
}

export interface AppSettings {
  readonly quoteProvider: 'finnhub' | 'mock';
  readonly finnhubApiKey: string;
  readonly dismissedInstallBanner: boolean;
}

export interface AppStateV1 {
  readonly schemaVersion: 1;
  readonly portfolio: PortfolioConfig | null;
  readonly quotes: Record<string, Quote>;
  readonly manualPrices: Record<string, ManualPrice>;
  readonly activeSession: BuyingSession | null;
  readonly history: TradeLogEntry[];
  readonly settings: AppSettings;
}

export function createDefaultState(): AppStateV1 {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    portfolio: null,
    quotes: {},
    manualPrices: {},
    activeSession: null,
    history: [],
    settings: {
      quoteProvider: 'finnhub',
      finnhubApiKey: '',
      dismissedInstallBanner: false,
    },
  };
}
