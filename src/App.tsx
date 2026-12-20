import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import type { QuoteError } from './quotes/types.ts';
import type { TabId } from './state/schema.ts';
import { useAppState } from './state/useAppState.tsx';
import { GuidedBuyingView } from './views/GuidedBuyingView.tsx';
import { HistoryView } from './views/HistoryView.tsx';
import { HoldingsView } from './views/HoldingsView.tsx';
import { InvestView } from './views/InvestView.tsx';
import { OnboardingView } from './views/OnboardingView.tsx';
import { PortfolioView } from './views/PortfolioView.tsx';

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
  const [historyInitialSegment, setHistoryInitialSegment] = useState<'history' | 'settings'>(
    'history',
  );
  const [overrideTicker, setOverrideTicker] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [quoteErrors, setQuoteErrors] = useState<QuoteError[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const portfolio = state.portfolio;
  const activeProvider = state.settings.quoteProvider;

  const effective = useMemo(() => {
    if (!portfolio) return null;
    return resolveEffectivePrices(portfolio, state.quotes, state.manualPrices, activeProvider);
  }, [portfolio, state.quotes, state.manualPrices, activeProvider]);

  const cancelRefresh = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRefreshing(false);
  }, []);

  const refreshQuotes = useCallback(
    async (targetPortfolio?: PortfolioConfig, providerOverride?: 'finnhub' | 'mock') => {
      const cfg = targetPortfolio ?? portfolio;
      const provId = providerOverride ?? activeProvider;
      if (!cfg) return;

      const required = getRequiredTickers(cfg).filter((t) => !(t in state.manualPrices));
      if (required.length === 0) {
        setQuoteErrors([]);
        return;
      }

      if (provId === 'finnhub' && !state.settings.finnhubApiKey.trim()) {
        setQuoteErrors([]);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsRefreshing(true);
      setQuoteErrors([]);

      const provider = provId === 'mock' ? new MockQuoteProvider() : new FinnhubQuoteProvider();

      const res = await provider.fetchQuotes(
        required,
        state.settings.finnhubApiKey,
        controller.signal,
      );

      if (controller.signal.aborted) {
        return;
      }

      abortRef.current = null;
      setIsRefreshing(false);
      if (Object.keys(res.quotes).length > 0) {
        dispatch({ type: 'MERGE_QUOTES', quotes: res.quotes, provider: provId });
      }
      setQuoteErrors(res.errors);
    },
    [portfolio, activeProvider, state.manualPrices, state.settings.finnhubApiKey, dispatch],
  );

  // Clean up any in-flight refresh on unmount or provider change.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, [activeProvider]);

  const handleLoadDemo = useCallback(async () => {
    const provider = new MockQuoteProvider();
    const required = getRequiredTickers(DEMO_PORTFOLIO);
    const res = await provider.fetchQuotes(required);
    dispatch({ type: 'LOAD_DEMO', config: DEMO_PORTFOLIO, mockQuotes: res.quotes });
    setQuoteErrors([]);
    setActiveTab('invest');
  }, [dispatch]);

  const handleImportPortfolio = useCallback(
    (config: PortfolioConfig) => {
      dispatch({ type: 'IMPORT_PORTFOLIO', config });
      setQuoteErrors([]);
      setActiveTab('invest');
      if (activeProvider === 'mock' || state.settings.finnhubApiKey.trim()) {
        void refreshQuotes(config, activeProvider);
      }
    },
    [dispatch, activeProvider, state.settings.finnhubApiKey, refreshQuotes],
  );

  if (loadIssue && (loadIssue.status === 'corrupt' || loadIssue.status === 'future_version')) {
    return <CorruptRecoveryView issue={loadIssue} onReset={resetFromCorruptState} />;
  }

  if (!portfolio || !effective) {
    return (
      <>
        <OnboardingView
          onImportYaml={handleImportPortfolio}
          onLoadDemo={() => void handleLoadDemo()}
        />
        <UpdatePromptToast suppressed={false} />
      </>
    );
  }

  const goToSettings = () => {
    setHistoryInitialSegment('settings');
    setActiveTab('history');
  };

  return (
    <div className="min-h-screen pb-24">
      <main className="mx-auto max-w-md px-4 pb-6 safe-top">
        {storageError && <StorageBanner message={storageError} onDismiss={dismissStorageError} />}
        {externalUpdateNotice && (
          <StorageBanner
            message="Portfolio was updated in another browser tab."
            onDismiss={dismissExternalUpdateNotice}
          />
        )}

        {activeTab === 'invest' &&
          (state.activeSession ? (
            <GuidedBuyingView
              session={state.activeSession}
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
                cancelRefresh();
                dispatch({ type: 'SET_QUOTE_PROVIDER', provider: 'mock' });
                void refreshQuotes(portfolio, 'mock');
              }}
            />
          ))}

        {activeTab === 'portfolio' && (
          <PortfolioView
            portfolio={portfolio}
            effective={effective}
            onOpenPriceOverride={(ticker) => setOverrideTicker(ticker)}
          />
        )}

        {activeTab === 'holdings' && (
          <HoldingsView
            portfolio={portfolio}
            lockedBySession={state.activeSession !== null}
            onUpdateShares={(ticker, shares) =>
              dispatch({ type: 'UPDATE_HOLDING_SHARES', ticker, shares })
            }
            onImportPortfolio={handleImportPortfolio}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            key={historyInitialSegment}
            initialSegment={historyInitialSegment}
            history={state.history}
            settings={state.settings}
            hasActiveSession={state.activeSession !== null}
            onSetQuoteProvider={(provider) => {
              cancelRefresh();
              dispatch({ type: 'SET_QUOTE_PROVIDER', provider });
              setQuoteErrors([]);
              void refreshQuotes(portfolio, provider);
            }}
            onSetApiKey={(apiKey) => dispatch({ type: 'SET_API_KEY', apiKey })}
            onDismissInstallBanner={() => dispatch({ type: 'DISMISS_INSTALL_BANNER' })}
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
        onSelect={(tab) => {
          if (tab !== 'history') setHistoryInitialSegment('history');
          setActiveTab(tab);
        }}
        hasActiveSession={state.activeSession !== null}
      />

      <UpdatePromptToast suppressed={state.activeSession !== null} />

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
