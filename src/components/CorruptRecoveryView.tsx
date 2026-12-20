import { useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import type { LoadStateResult } from '../state/storage.ts';

interface CorruptRecoveryViewProps {
  issue: Exclude<LoadStateResult, { status: 'ok' } | { status: 'empty' }>;
  onReset: () => void;
}

export function CorruptRecoveryView({ issue, onReset }: CorruptRecoveryViewProps) {
  const [copied, setCopied] = useState(false);

  if (issue.status === 'future_version') {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <div className="space-y-4 rounded-2xl border border-amber-300 bg-white p-5 shadow-sm dark:border-amber-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-semibold">Newer Data Version</h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Saved data uses schema version {issue.schemaVersion}, which is newer than this app
            supports. Your saved data has been left untouched. Refresh or update the app to
            continue.
          </p>
        </div>
      </div>
    );
  }

  if (issue.status !== 'corrupt') return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(issue.redactedRaw);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: user can select text inside the box.
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-5">
      <div className="space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-sm dark:border-rose-900 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <AlertTriangle className="h-5 w-5" />
          <h1 className="text-base font-semibold">Could Not Read Saved Data</h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">{issue.message}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Copy the raw backup below before resetting (any API key has been redacted):
        </p>
        <textarea
          readOnly
          value={issue.redactedRaw}
          rows={7}
          className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800"
        />
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 text-sm font-medium dark:border-slate-700"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copied' : 'Copy Redacted Backup'}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] w-full rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Reset Local Data
          </button>
        </div>
      </div>
    </div>
  );
}
