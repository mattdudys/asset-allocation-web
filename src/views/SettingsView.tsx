import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, Eye, EyeOff, RefreshCw, Smartphone, Trash2, Upload } from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { formatCurrency, isIosStandalone } from '../format.ts';
import { FinnhubQuoteProvider } from '../quotes/finnhubProvider.ts';
import type { AppStateV2 } from '../state/schema.ts';
import { parseBackupJson, serializeBackupJson, type BackupPayloadV2 } from '../state/storage.ts';

interface SettingsViewProps {
  state: AppStateV2;
  hasAnyActiveSession: boolean;
  onSetQuoteProvider: (provider: 'finnhub' | 'mock') => void;
  onSetApiKey: (key: string) => void;
  onDismissInstallBanner: () => void;
  onRestoreBackup: (backup: BackupPayloadV2) => void;
  onLoadDemo: () => void;
  onResetAll: () => void;
}

export function SettingsView({
  state,
  hasAnyActiveSession,
  onSetQuoteProvider,
  onSetApiKey,
  onDismissInstallBanner,
  onRestoreBackup,
  onLoadDemo,
  onResetAll,
}: SettingsViewProps) {
  const { settings } = state;
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.finnhubApiKey);
  const [showKey, setShowKey] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<BackupPayloadV2 | null>(null);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  const standalone = isIosStandalone();

  const handleSaveKey = () => {
    if (apiKeyDraft !== settings.finnhubApiKey) {
      onSetApiKey(apiKeyDraft);
      setKeySaved(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setKeySaved(false), 2000);
    } else {
      onSetApiKey(apiKeyDraft);
    }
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

  const handleDownloadBackup = () => {
    const json = serializeBackupJson(state);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `asset-allocation-backup-${dateStamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupError(null);
  };

  const handleRestoreFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseBackupJson(content);
      if (!parsed.ok) {
        setBackupError(parsed.error);
        setPendingBackup(null);
      } else {
        setBackupError(null);
        setPendingBackup(parsed.backup);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>

      {/* Quote Provider */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold">Quote Provider</h2>
        <div role="radiogroup" aria-label="Quote Provider" className="grid grid-cols-2 gap-2">
          {(
            [
              { id: 'finnhub', label: 'Finnhub (Live)' },
              { id: 'mock', label: 'Mock (Offline)' },
            ] as const
          ).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.quoteProvider === id}
              disabled={hasAnyActiveSession}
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
        {hasAnyActiveSession && (
          <p className="text-[11px] text-amber-700 dark:text-amber-400">
            Finish or cancel any active buying session to switch providers.
          </p>
        )}
      </section>

      {/* Finnhub API Key */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">Finnhub API Key</h2>
            {keySaved && (
              <Badge tone="emerald" variant="pill">
                Saved
              </Badge>
            )}
          </div>
          <a
            href="https://finnhub.io/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400"
          >
            Get free key ↗
          </a>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Shared across all accounts. Stored only in this browser&apos;s <code>localStorage</code>{' '}
          and never included in backups or YAML exports.
        </p>
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            aria-label="Finnhub API key"
            value={apiKeyDraft}
            onChange={(e) => {
              setApiKeyDraft(e.target.value);
              setKeySaved(false);
              setTestResult(null);
            }}
            onBlur={handleSaveKey}
            placeholder="Paste Finnhub API key"
            autoComplete="off"
            spellCheck={false}
            className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 pl-3 pr-12 font-mono text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
            className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700"
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTestKey()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {testing && (
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 motion-safe:animate-spin" />
            )}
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
                Safari can purge browser storage after 7 days of inactivity. Adding this app to your
                Home Screen avoids that cap.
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
            className="-ml-2 inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs font-semibold text-sky-700 underline dark:text-sky-300"
          >
            Dismiss
          </button>
        </section>
      )}

      {/* Backup & Restore All Accounts */}
      <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold">Backup &amp; Restore All Accounts</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Saves all {state.accounts.length} account{state.accounts.length === 1 ? '' : 's'}, buy
          history, and manual prices to JSON (excludes your Finnhub API key).
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <Download className="h-3.5 w-3.5" />
            Download Backup (.json)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Restore Backup (.json)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleRestoreFileChange}
            className="hidden"
          />
        </div>
        {backupError && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
            {backupError}
          </p>
        )}
      </section>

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

      {pendingBackup && (
        <ConfirmDialog
          title={`Restore ${pendingBackup.accounts.length} account${pendingBackup.accounts.length === 1 ? '' : 's'}?`}
          description={`Accounts: ${pendingBackup.accounts.map((a) => a.name).join(', ')}. Replaces all current accounts, history, and manual prices. Your Finnhub API key will be kept.`}
          confirmLabel="Restore Backup"
          destructive
          onConfirm={() => {
            const toRestore = pendingBackup;
            setPendingBackup(null);
            onRestoreBackup(toRestore);
          }}
          onCancel={() => setPendingBackup(null)}
        />
      )}

      {confirmDemo && (
        <ConfirmDialog
          title="Load demo portfolio?"
          description="This replaces all current accounts and history with a single Demo Portfolio account and switches quote provider to Mock. Your Finnhub API key will be kept."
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
            hasAnyActiveSession
              ? 'This permanently clears all accounts, history, API key, and cancels any active buying sessions.'
              : 'This permanently clears all accounts, quotes, history, and saved API key from this browser.'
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
