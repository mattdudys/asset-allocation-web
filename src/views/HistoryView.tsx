import { useState } from 'react';
import { Eye, EyeOff, Smartphone, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { formatCurrency, formatShares, formatShortDate, isIosStandalone } from '../format.ts';
import { FinnhubQuoteProvider } from '../quotes/finnhubProvider.ts';
import type { AppSettings, TradeLogEntry } from '../state/schema.ts';

interface HistoryViewProps {
  initialSegment?: 'history' | 'settings';
  history: TradeLogEntry[];
  settings: AppSettings;
  hasActiveSession: boolean;
  onSetQuoteProvider: (provider: 'finnhub' | 'mock') => void;
  onSetApiKey: (key: string) => void;
  onDismissInstallBanner: () => void;
  onLoadDemo: () => void;
  onResetAll: () => void;
}

export function HistoryView({
  initialSegment = 'history',
  history,
  settings,
  hasActiveSession,
  onSetQuoteProvider,
  onSetApiKey,
  onDismissInstallBanner,
  onLoadDemo,
  onResetAll,
}: HistoryViewProps) {
  const [segment, setSegment] = useState<'history' | 'settings'>(initialSegment);
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.finnhubApiKey);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const standalone = isIosStandalone();

  const handleSaveKey = () => {
    onSetApiKey(apiKeyDraft);
    setTestResult(null);
  };

  const handleClearKey = () => {
    setApiKeyDraft('');
    onSetApiKey('');
    setTestResult(null);
  };

  const handleTestKey = async () => {
    const key = apiKeyDraft.trim();
    onSetApiKey(key);
    if (!key) {
      setTestResult({ ok: false, message: 'Enter a Finnhub API key first.' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    const provider = new FinnhubQuoteProvider();
    const res = await provider.fetchQuotes(['SPY'], key);
    setTesting(false);
    const spy = res.quotes.SPY;
    if (spy) {
      setTestResult({
        ok: true,
        message: `Connected! SPY = ${formatCurrency(spy.price)} (CORS verified).`,
      });
    } else {
      setTestResult({
        ok: false,
        message: res.errors[0]?.message ?? 'Connection test failed.',
      });
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">
        {segment === 'history' ? 'History' : 'Settings'}
      </h1>

      <div className="grid grid-cols-2 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
        {(['history', 'settings'] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setSegment(id)}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
              segment === id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {id === 'history' ? 'History' : 'Settings'}
          </button>
        ))}
      </div>

      {segment === 'history' ? (
        <section className="space-y-2">
          {history.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No purchases logged yet.
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Read-only buy log. To correct older sessions, update cash on Invest and share counts
                on Holdings.
              </p>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {history.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between px-4 py-3 text-sm ${
                      entry.undone ? 'opacity-55' : ''
                    }`}
                  >
                    <div>
                      <p
                        className={`font-semibold tabular-nums ${entry.undone ? 'line-through' : ''}`}
                      >
                        +{formatShares(entry.shares)} {entry.ticker}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatShortDate(entry.date)}
                      </p>
                    </div>
                    {entry.undone && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Undone
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {/* Quote Provider */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">Quote Provider</h2>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'finnhub', label: 'Finnhub (Live)' },
                  { id: 'mock', label: 'Mock (Offline)' },
                ] as const
              ).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  disabled={hasActiveSession}
                  onClick={() => onSetQuoteProvider(id)}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    settings.quoteProvider === id
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {hasActiveSession && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Finish or cancel your active buying session to switch providers.
              </p>
            )}
          </section>

          {/* Finnhub API Key */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Finnhub API Key</h2>
              <a
                href="https://finnhub.io/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400"
              >
                Get free key ↗
              </a>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stored only in this browser&apos;s <code>localStorage</code> and never exported in
              YAML.
            </p>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                aria-label="Finnhub API key"
                value={apiKeyDraft}
                onChange={(e) => {
                  setApiKeyDraft(e.target.value);
                  setTestResult(null);
                }}
                onBlur={handleSaveKey}
                placeholder="Paste Finnhub API key"
                autoComplete="off"
                spellCheck={false}
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 pl-3 pr-11 font-mono text-xs outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTestKey()}
                className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {testing ? 'Testing…' : 'Test API Key'}
              </button>
              <button
                type="button"
                onClick={handleClearKey}
                className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Clear Key
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Checks key &amp; browser connection using SPY.
            </p>
            {testResult && (
              <p
                className={`rounded-lg px-3 py-2 text-xs ${
                  testResult.ok
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {testResult.message}
              </p>
            )}
          </section>

          {/* iOS PWA Install Status */}
          {!standalone && !settings.dismissedInstallBanner && (
            <section className="space-y-2 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
              <div className="flex items-start gap-2">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold">Install to iOS Home Screen</p>
                  <p>
                    Safari can purge browser storage after 7 days of inactivity. Adding this app to
                    your Home Screen avoids that cap.
                  </p>
                  <ol className="list-decimal space-y-0.5 pl-4">
                    <li>Tap the Share button in Safari</li>
                    <li>Select Add to Home Screen</li>
                    <li>Launch &ldquo;Alloc&rdquo; from your Home Screen</li>
                  </ol>
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissInstallBanner}
                className="min-h-[36px] text-xs font-semibold text-sky-700 underline dark:text-sky-300"
              >
                Dismiss
              </button>
            </section>
          )}

          {/* Danger Zone */}
          <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">Data &amp; Reset</h2>
            <button
              type="button"
              onClick={() => setConfirmDemo(true)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Load Demo Portfolio
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-rose-300 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset All Local Data
            </button>
          </section>
        </div>
      )}

      {confirmDemo && (
        <ConfirmDialog
          title="Load demo portfolio?"
          description="This replaces your current portfolio, history, and switches quote provider to Mock. Your Finnhub API key will be kept."
          confirmLabel="Load Demo"
          destructive
          onConfirm={() => {
            setConfirmDemo(false);
            onLoadDemo();
          }}
          onCancel={() => setConfirmDemo(false)}
        />
      )}

      {confirmReset && (
        <ConfirmDialog
          title="Reset all local data?"
          description={
            hasActiveSession
              ? 'This permanently clears your portfolio, history, API key, and cancels your active buying session.'
              : 'This permanently clears your portfolio, quotes, history, and saved API key from this browser.'
          }
          confirmLabel="Reset Everything"
          destructive
          onConfirm={() => {
            setConfirmReset(false);
            onResetAll();
          }}
          onCancel={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}
