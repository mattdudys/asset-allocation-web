import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AccountSwitcherSheet } from './components/AccountSwitcherSheet.tsx';
import { BottomNav } from './components/BottomNav.tsx';
import { CorruptRecoveryView } from './components/CorruptRecoveryView.tsx';
import { PriceOverrideSheet } from './components/PriceOverrideSheet.tsx';
import { StorageBanner } from './components/StorageBanner.tsx';
import { UpdatePromptToast } from './components/UpdatePromptToast.tsx';
import { DEMO_PORTFOLIO } from './domain/demoPortfolio.ts';
import { getRequiredTickers } from './domain/requiredTickers.ts';
import type { PortfolioConfig } from './domain/types.ts';
import { FinnhubQuoteProvider } from './quotes/finnhubProvider.ts';
import { MockQuoteProvider } from './quotes/mockProvider.ts';
import { resolveEffectivePrices } from './quotes/resolvePrices.ts';
import type { ManualPrice, QuoteError } from './quotes/types.ts';
import { getActiveAccount, type TabId } from './state/schema.ts';
import type { BackupPayloadV2 } from './state/storage.ts';
import { useAppState } from './state/useAppState.tsx';
import { AllocationEditorView } from './views/AllocationEditorView.tsx';
import { GuidedBuyingView } from './views/GuidedBuyingView.tsx';
import { HistoryView } from './views/HistoryView.tsx';
import { HoldingsView } from './views/HoldingsView.tsx';
import { InvestView } from './views/InvestView.tsx';
import { OnboardingView } from './views/OnboardingView.tsx';
import { PortfolioView } from './views/PortfolioView.tsx';
import { SettingsView } from './views/SettingsView.tsx';

type EditorMode =
  | { kind: 'edit'; accountId: string }
  | { kind: 'create'; initialAccountName: string; fromOnboarding: boolean };

export function App() {
  const {
    state,
    dispatch,
    storageError,
    dismissStorageError,
    externalUpdateNotice,
    dismissExternalUpdateNotice,
    loadIssue,
    resetFromCorruptState,
  } = useAppState();

  const [activeTab, setActiveTab] = useState<TabId>('invest');
  const [overrideTicker, setOverrideTicker] = useState<string | null>(null);
  const [showAccountSheet, setShowAccountSheet] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [quoteErrors, setQuoteErrors] = useState<QuoteError[]>([]);
  const inFlightRef = useRef<{ controller: AbortController; provider: 'finnhub' | 'mock' } | null>(
    null,
  );

  const activeAccount = getActiveAccount(state);
  const portfolio = activeAccount?.portfolio ?? null;
  const activeSession = activeAccount?.activeSession ?? null;
  const anyActiveSession = state.accounts.some((a) => a.activeSession !== null);
  const activeProvider = state.settings.quoteProvider;

  const effective = useMemo(() => {
    if (!portfolio) return null;
    return resolveEffectivePrices(portfolio, state.quotes, state.manualPrices, activeProvider);
  }, [portfolio, state.quotes, state.manualPrices, activeProvider]);

  const cancelRefresh = useCallback(() => {
    inFlightRef.current?.controller.abort();
    inFlightRef.current = null;
    setIsRefreshing(false);
  }, []);

  const refreshQuotes = useCallback(
    async (
      targetPortfolio?: PortfolioConfig,
      providerOverride?: 'finnhub' | 'mock',
      manualPricesOverride?: Record<string, ManualPrice>,
    ) => {
      const cfg = targetPortfolio ?? portfolio;
      const provId = providerOverride ?? activeProvider;
      if (!cfg) return;

      const activeManualPrices = manualPricesOverride ?? state.manualPrices;
      const required = getRequiredTickers(cfg).filter((t) => !(t in activeManualPrices));
      if (required.length === 0) {
        setQuoteErrors([]);
        return;
      }

      if (provId === 'finnhub' && !state.settings.finnhubApiKey.trim()) {
        setQuoteErrors([]);
        return;
      }

      inFlightRef.current?.controller.abort();
      const controller = new AbortController();
      inFlightRef.current = { controller, provider: provId };

      setIsRefreshing(true);
      setQuoteErrors([]);

      const provider = provId === 'mock' ? new MockQuoteProvider() : new FinnhubQuoteProvider();

      let res;
      try {
        res = await provider.fetchQuotes(required, state.settings.finnhubApiKey, controller.signal);
      } catch (err) {
        if (inFlightRef.current?.controller === controller) {
          inFlightRef.current = null;
          setIsRefreshing(false);
        }
        if (controller.signal.aborted) {
          return;
        }
        const detail = err instanceof Error ? err.message : 'Unexpected quote refresh error.';
        setQuoteErrors([
          {
            ticker: required[0] ?? 'QUOTES',
            code: 'NETWORK',
            message: detail,
          },
        ]);
        return;
      }

      if (inFlightRef.current?.controller === controller) {
        inFlightRef.current = null;
        setIsRefreshing(false);
      }

      if (controller.signal.aborted) {
        return;
      }

      if (Object.keys(res.quotes).length > 0) {
        dispatch({ type: 'MERGE_QUOTES', quotes: res.quotes, provider: provId });
      }
      setQuoteErrors(res.errors);
    },
    [portfolio, activeProvider, state.manualPrices, state.settings.finnhubApiKey, dispatch],
  );

  // Abort any in-flight refresh on unmount.
  useEffect(() => {
    return () => {
      inFlightRef.current?.controller.abort();
      inFlightRef.current = null;
    };
  }, []);

  // Abort an in-flight refresh only if it belongs to a different provider than activeProvider.
  useEffect(() => {
    if (inFlightRef.current && inFlightRef.current.provider !== activeProvider) {
      inFlightRef.current.controller.abort();
      inFlightRef.current = null;
      setIsRefreshing(false);
    }
  }, [activeProvider]);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      typeof window.scrollTo === 'function' &&
      !/jsdom/i.test(navigator.userAgent)
    ) {
      window.scrollTo(0, 0);
    }
  }, [activeTab]);

  const maybeRefreshForPortfolio = useCallback(
    (targetPortfolio: PortfolioConfig, provider: 'finnhub' | 'mock') => {
      const nextEffective = resolveEffectivePrices(
        targetPortfolio,
        state.quotes,
        state.manualPrices,
        provider,
      );
      if (
        nextEffective.missingRequiredTickers.length > 0 &&
        (provider === 'mock' || state.settings.finnhubApiKey.trim())
      ) {
        void refreshQuotes(targetPortfolio, provider);
      }
    },
    [state.quotes, state.manualPrices, state.settings.finnhubApiKey, refreshQuotes],
  );

  const handleLoadDemo = useCallback(async () => {
    cancelRefresh();
    const provider = new MockQuoteProvider();
    const required = getRequiredTickers(DEMO_PORTFOLIO);
    const res = await provider.fetchQuotes(required);
    dispatch({ type: 'LOAD_DEMO', config: DEMO_PORTFOLIO, mockQuotes: res.quotes });
    setQuoteErrors([]);
    setActiveTab('invest');
  }, [cancelRefresh, dispatch]);

  const handleImportPortfolio = useCallback(
    (config: PortfolioConfig, accountName?: string) => {
      cancelRefresh();
      dispatch({ type: 'IMPORT_PORTFOLIO', config, accountName });
      setQuoteErrors([]);
      setActiveTab('invest');
      maybeRefreshForPortfolio(config, activeProvider);
    },
    [cancelRefresh, dispatch, activeProvider, maybeRefreshForPortfolio],
  );

  const handleSelectAccount = useCallback(
    (accountId: string) => {
      const target = state.accounts.find((a) => a.id === accountId);
      if (!target || target.id === activeAccount?.id) return;
      cancelRefresh();
      setQuoteErrors([]);
      dispatch({ type: 'SELECT_ACCOUNT', accountId });
      maybeRefreshForPortfolio(target.portfolio, activeProvider);
    },
    [
      state.accounts,
      activeAccount?.id,
      cancelRefresh,
      dispatch,
      activeProvider,
      maybeRefreshForPortfolio,
    ],
  );

  const handleAddYamlAccount = useCallback(
    (name: string, config: PortfolioConfig) => {
      cancelRefresh();
      setQuoteErrors([]);
      dispatch({ type: 'ADD_ACCOUNT', name, config });
      setActiveTab('invest');
      maybeRefreshForPortfolio(config, activeProvider);
    },
    [cancelRefresh, dispatch, activeProvider, maybeRefreshForPortfolio],
  );

  const handleAddDemoAccount = useCallback(
    async (name: string) => {
      cancelRefresh();
      setQuoteErrors([]);
      const mockQuotes =
        activeProvider === 'mock'
          ? (await new MockQuoteProvider().fetchQuotes(getRequiredTickers(DEMO_PORTFOLIO))).quotes
          : undefined;
      dispatch({ type: 'ADD_ACCOUNT', name, config: DEMO_PORTFOLIO, mockQuotes });
      setActiveTab('invest');
      if (activeProvider === 'finnhub' && state.settings.finnhubApiKey.trim()) {
        void refreshQuotes(DEMO_PORTFOLIO, 'finnhub');
      }
    },
    [cancelRefresh, activeProvider, dispatch, state.settings.finnhubApiKey, refreshQuotes],
  );

  const handleSaveAllocation = useCallback(
    (accountId: string, config: PortfolioConfig) => {
      cancelRefresh();
      setQuoteErrors([]);
      dispatch({ type: 'UPDATE_PORTFOLIO_STRUCTURE', accountId, config });
      setEditorMode(null);
      maybeRefreshForPortfolio(config, activeProvider);
    },
    [cancelRefresh, dispatch, activeProvider, maybeRefreshForPortfolio],
  );

  const handleCreateVisualAccount = useCallback(
    (name: string, config: PortfolioConfig) => {
      cancelRefresh();
      setQuoteErrors([]);
      dispatch({ type: 'ADD_ACCOUNT', name, config });
      setEditorMode(null);
      setActiveTab('invest');
      maybeRefreshForPortfolio(config, activeProvider);
    },
    [cancelRefresh, dispatch, activeProvider, maybeRefreshForPortfolio],
  );

  const handleRestoreBackup = useCallback(
    (backup: BackupPayloadV2) => {
      cancelRefresh();
      setQuoteErrors([]);
      dispatch({ type: 'RESTORE_BACKUP', backup });
      setActiveTab('invest');
      const restoredActive =
        backup.accounts.find((a) => a.id === backup.activeAccountId) ?? backup.accounts[0];
      if (
        restoredActive &&
        (backup.quoteProvider === 'mock' || state.settings.finnhubApiKey.trim())
      ) {
        void refreshQuotes(restoredActive.portfolio, backup.quoteProvider, backup.manualPrices);
      }
    },
    [cancelRefresh, dispatch, state.settings.finnhubApiKey, refreshQuotes],
  );

  if (loadIssue && (loadIssue.status === 'corrupt' || loadIssue.status === 'future_version')) {
    return <CorruptRecoveryView issue={loadIssue} onReset={resetFromCorruptState} />;
  }

  if (editorMode) {
    if (editorMode.kind === 'edit') {
      const targetAccount = state.accounts.find((a) => a.id === editorMode.accountId);
      if (targetAccount && targetAccount.activeSession === null) {
        return (
          <>
            <div aria-hidden="true" className="status-bar-shield" />
            <AllocationEditorView
              mode="edit"
              accountName={targetAccount.name}
              initialConfig={targetAccount.portfolio}
              onSave={(config) => handleSaveAllocation(targetAccount.id, config)}
              onCancel={() => setEditorMode(null)}
            />
            <UpdatePromptToast suppressed={true} />
          </>
        );
      }
    } else {
      return (
        <>
          <div aria-hidden="true" className="status-bar-shield" />
          <AllocationEditorView
            mode="create"
            initialAccountName={editorMode.initialAccountName}
            onCreateAccount={handleCreateVisualAccount}
            onCancel={() => setEditorMode(null)}
          />
          <UpdatePromptToast suppressed={true} />
        </>
      );
    }
  }

  if (!activeAccount || !portfolio || !effective) {
    return (
      <>
        <div aria-hidden="true" className="status-bar-shield" />
        <OnboardingView
          onImportYaml={(config, accountName) => handleImportPortfolio(config, accountName)}
          onLoadDemo={() => void handleLoadDemo()}
          onBuildVisually={() =>
            setEditorMode({
              kind: 'create',
              initialAccountName: 'My Portfolio',
              fromOnboarding: true,
            })
          }
        />
        <UpdatePromptToast suppressed={false} />
      </>
    );
  }

  const goToSettings = () => setActiveTab('settings');
  const otherAccountBuying = state.accounts.some(
    (a) => a.id !== activeAccount.id && a.activeSession !== null,
  );

  return (
    <div className="min-h-dvh pb-[var(--bottom-nav-height)]">
      <div aria-hidden="true" className="status-bar-shield" />
      <main className="mx-auto max-w-md px-4 pb-6 safe-top">
        {/* Global Account Switcher & Provider Utility Bar */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={`Switch account, current: ${activeAccount.name}`}
            onClick={() => setShowAccountSheet(true)}
            className="inline-flex min-h-[44px] max-w-[220px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {(activeSession !== null || otherAccountBuying) && (
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
            )}
            <span className="truncate">{activeAccount.name}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
          </button>

          <button
            type="button"
            onClick={goToSettings}
            aria-label={`${activeProvider === 'mock' ? 'Mock Quotes' : 'Finnhub Live'} — change quote provider`}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition active:scale-[0.98] ${
              activeProvider === 'mock'
                ? 'bg-slate-200 text-slate-700 hover:bg-slate-300/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200/80 dark:bg-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-900/70'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                activeProvider === 'mock'
                  ? 'bg-slate-500 dark:bg-slate-400'
                  : 'bg-emerald-600 dark:bg-emerald-400'
              }`}
            />
            {activeProvider === 'mock' ? 'Mock Quotes' : 'Finnhub Live'}
          </button>
        </div>

        {storageError && <StorageBanner message={storageError} onDismiss={dismissStorageError} />}
        {externalUpdateNotice && (
          <StorageBanner
            message="Portfolio was updated in another browser tab."
            onDismiss={dismissExternalUpdateNotice}
          />
        )}

        {activeTab === 'invest' &&
          (activeSession ? (
            <GuidedBuyingView
              key={activeAccount.id}
              session={activeSession}
              portfolio={portfolio}
              onMarkBought={(ticker) => dispatch({ type: 'MARK_BOUGHT', ticker })}
              onSkip={(ticker) => dispatch({ type: 'SKIP_STEP', ticker })}
              onSelectStep={(ticker) => dispatch({ type: 'SELECT_STEP', ticker })}
              onUndoBuy={(tradeLogId) => dispatch({ type: 'UNDO_BUY', tradeLogId })}
              onFinish={() => dispatch({ type: 'FINISH_SESSION' })}
              onCancel={() => dispatch({ type: 'CANCEL_SESSION' })}
            />
          ) : (
            <InvestView
              key={activeAccount.id}
              portfolio={portfolio}
              quoteProvider={activeProvider}
              hasApiKey={state.settings.finnhubApiKey.trim().length > 0}
              effective={effective}
              isRefreshing={isRefreshing}
              quoteErrors={quoteErrors}
              onRefresh={() => void refreshQuotes()}
              onCancelRefresh={cancelRefresh}
              onUpdateCashAndTarget={(cashValue, cashTarget) =>
                dispatch({ type: 'UPDATE_CASH_AND_TARGET', cashValue, cashTarget })
              }
              onStartSession={(plan) => dispatch({ type: 'START_SESSION', plan })}
              onOpenPriceOverride={(ticker) => setOverrideTicker(ticker)}
              onGoToSettings={goToSettings}
              onSwitchToMock={() => {
                if (anyActiveSession) return;
                cancelRefresh();
                dispatch({ type: 'SET_QUOTE_PROVIDER', provider: 'mock' });
                void refreshQuotes(portfolio, 'mock');
              }}
            />
          ))}

        {activeTab === 'portfolio' && (
          <PortfolioView
            key={activeAccount.id}
            portfolio={portfolio}
            effective={effective}
            manualPrices={state.manualPrices}
            lockedBySession={activeSession !== null}
            onOpenPriceOverride={(ticker) => setOverrideTicker(ticker)}
            onEditAllocation={() => setEditorMode({ kind: 'edit', accountId: activeAccount.id })}
          />
        )}

        {activeTab === 'holdings' && (
          <HoldingsView
            key={activeAccount.id}
            accountName={activeAccount.name}
            portfolio={portfolio}
            lockedBySession={activeSession !== null}
            onUpdateShares={(ticker, shares) =>
              dispatch({
                type: 'UPDATE_HOLDING_SHARES',
                accountId: activeAccount.id,
                ticker,
                shares,
              })
            }
            onImportPortfolio={(config) => handleImportPortfolio(config)}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            key={activeAccount.id}
            history={activeAccount.history}
            onGoToInvest={() => setActiveTab('invest')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            state={state}
            hasAnyActiveSession={anyActiveSession}
            onSetQuoteProvider={(provider) => {
              cancelRefresh();
              dispatch({ type: 'SET_QUOTE_PROVIDER', provider });
              setQuoteErrors([]);
              void refreshQuotes(portfolio, provider);
            }}
            onSetApiKey={(apiKey) => dispatch({ type: 'SET_API_KEY', apiKey })}
            onDismissInstallBanner={() => dispatch({ type: 'DISMISS_INSTALL_BANNER' })}
            onRestoreBackup={handleRestoreBackup}
            onLoadDemo={() => void handleLoadDemo()}
            onResetAll={() => {
              cancelRefresh();
              dispatch({ type: 'RESET_ALL_DATA' });
              setQuoteErrors([]);
              setActiveTab('invest');
            }}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelect={setActiveTab}
        hasActiveSession={activeSession !== null}
      />

      <UpdatePromptToast
        suppressed={activeSession !== null}
        raised={activeTab === 'invest' && !activeSession}
      />

      {showAccountSheet && (
        <AccountSwitcherSheet
          accounts={state.accounts}
          activeAccountId={activeAccount.id}
          quotes={state.quotes}
          manualPrices={state.manualPrices}
          quoteProvider={activeProvider}
          onSelect={handleSelectAccount}
          onRename={(accountId, name) => dispatch({ type: 'RENAME_ACCOUNT', accountId, name })}
          onDelete={(accountId) => {
            if (accountId === activeAccount.id) {
              cancelRefresh();
              setQuoteErrors([]);
            }
            const remaining = state.accounts.filter((a) => a.id !== accountId);
            const fallbackAccount = accountId === activeAccount.id ? remaining[0] : undefined;
            dispatch({ type: 'DELETE_ACCOUNT', accountId });
            if (fallbackAccount) {
              maybeRefreshForPortfolio(fallbackAccount.portfolio, activeProvider);
            }
          }}
          onAddYamlAccount={handleAddYamlAccount}
          onAddDemoAccount={(name) => void handleAddDemoAccount(name)}
          onBuildVisually={(name) => {
            setShowAccountSheet(false);
            setEditorMode({ kind: 'create', initialAccountName: name, fromOnboarding: false });
          }}
          onClose={() => setShowAccountSheet(false)}
        />
      )}

      {overrideTicker && (
        <PriceOverrideSheet
          ticker={overrideTicker}
          currentPrice={effective.prices[overrideTicker] ?? null}
          existingManual={state.manualPrices[overrideTicker]}
          onSave={(manualPrice) => {
            dispatch({ type: 'SET_MANUAL_PRICE', ticker: overrideTicker, manualPrice });
            setQuoteErrors((prev) => prev.filter((e) => e.ticker !== overrideTicker));
          }}
          onClear={() => dispatch({ type: 'CLEAR_MANUAL_PRICE', ticker: overrideTicker })}
          onClose={() => setOverrideTicker(null)}
        />
      )}
    </div>
  );
}
