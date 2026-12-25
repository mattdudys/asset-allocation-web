import { useState } from 'react';
import { FileCode2, Layers, Play, ShieldCheck, Smartphone } from 'lucide-react';
import { YamlImportPanel } from '../components/YamlImportPanel.tsx';
import type { PortfolioConfig } from '../domain/types.ts';
import { isIosStandalone } from '../format.ts';

interface OnboardingViewProps {
  onImportYaml: (config: PortfolioConfig, accountName: string) => void;
  onLoadDemo: () => void;
  onBuildVisually: () => void;
}

export function OnboardingView({ onImportYaml, onLoadDemo, onBuildVisually }: OnboardingViewProps) {
  const [showYaml, setShowYaml] = useState(false);
  const [accountName, setAccountName] = useState('My Portfolio');
  const standalone = isIosStandalone();

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-between px-5 pb-10 safe-top">
      <div className="space-y-6 pt-6">
        <header className="space-y-1.5 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 shadow-sm dark:bg-emerald-500/20">
            <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden="true">
              <rect x="4" y="17" width="6" height="10" rx="2" fill="#34d399" />
              <rect x="13" y="11" width="6" height="16" rx="2" fill="#22c55e" />
              <rect x="22" y="5" width="6" height="22" rx="2" fill="#10b981" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Asset Allocation</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Buy-only lazy rebalancing for your phone
          </p>
        </header>

        {!standalone && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>On iOS?</strong> Tap <strong>Share → Add to Home Screen</strong>{' '}
              <em>before</em> importing your YAML. Safari and Home Screen apps store data separately
              on iOS.
            </div>
          </div>
        )}

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Build Visually</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Start from a template or blank layout using relative percentages per level.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBuildVisually}
            className="min-h-[46px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
          >
            Build Visually
          </button>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <FileCode2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Import Your Portfolio</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Paste YAML or upload a file compatible with Python <code>PortfolioLoader</code>.
              </p>
            </div>
          </div>

          {showYaml ? (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="onboarding-account-name"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Account Name
                </label>
                <input
                  id="onboarding-account-name"
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="e.g. Brokerage, Roth IRA"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <YamlImportPanel
                currentConfig={null}
                confirmLabel="Import Portfolio"
                onImport={(config) => onImportYaml(config, accountName.trim() || 'My Portfolio')}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowYaml(true)}
              className="min-h-[46px] w-full rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Paste or Upload YAML
            </button>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Play className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Try Demo Portfolio</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Loads a sample 8-ETF portfolio with deterministic mock prices — no API key needed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLoadDemo}
            className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Load Demo Portfolio
          </button>
        </div>
      </div>

      <footer className="mt-8 flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
        <span>100% private · Stored locally on this device</span>
      </footer>
    </div>
  );
}
