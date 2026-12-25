import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download } from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { YamlImportPanel } from '../components/YamlImportPanel.tsx';
import { parseNonNegativeDecimal } from '../domain/parseNumeric.ts';
import { isCompositeConfig, type AssetClassConfig, type PortfolioConfig } from '../domain/types.ts';
import { serializePortfolioYaml } from '../domain/yaml.ts';
import { formatShares, slugifyFilename } from '../format.ts';

interface HoldingsViewProps {
  accountName: string;
  portfolio: PortfolioConfig;
  lockedBySession: boolean;
  onUpdateShares: (ticker: string, shares: number) => void;
  onImportPortfolio: (config: PortfolioConfig) => void;
}

interface HoldingMeta {
  ticker: string;
  leafName: string;
  isPrimaryBuyTarget: boolean;
}

function listAllHoldings(nodes: AssetClassConfig[]): HoldingMeta[] {
  const out: HoldingMeta[] = [];
  const walk = (list: AssetClassConfig[]) => {
    for (const node of list) {
      if (isCompositeConfig(node)) {
        walk(node.assetClasses);
      } else {
        for (let i = 0; i < node.holdings.length; i += 1) {
          const ticker = node.holdings[i];
          if (!ticker) continue;
          out.push({ ticker, leafName: node.name, isPrimaryBuyTarget: i === 0 });
        }
      }
    }
  };
  walk(nodes);
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

function ShareRow({
  meta,
  shares,
  disabled,
  onSave,
}: {
  meta: HoldingMeta;
  shares: number;
  disabled: boolean;
  onSave: (ticker: string, nextShares: number) => void;
}) {
  const [text, setText] = useState(String(shares));
  const [error, setError] = useState<string | null>(null);
  const [quoteNeededHint, setQuoteNeededHint] = useState(false);
  const latestTextRef = useRef(text);
  const latestSharesRef = useRef(shares);
  const disabledRef = useRef(disabled);
  const onSaveRef = useRef(onSave);

  latestTextRef.current = text;
  latestSharesRef.current = shares;
  disabledRef.current = disabled;
  onSaveRef.current = onSave;

  useEffect(() => {
    setText(String(shares));
    setError(null);
  }, [shares]);

  const commit = () => {
    if (disabledRef.current) return;
    const raw = latestTextRef.current;
    const parsed = parseNonNegativeDecimal(raw);
    if (parsed === null) {
      setError('Invalid number');
      setText(String(latestSharesRef.current));
      return;
    }
    setError(null);
    if (parsed !== latestSharesRef.current) {
      if (!meta.isPrimaryBuyTarget && latestSharesRef.current === 0 && parsed > 0) {
        setQuoteNeededHint(true);
      }
      onSaveRef.current(meta.ticker, parsed);
    }
  };

  // Flush uncommitted inline share edits when switching tabs on iOS.
  useEffect(() => {
    return () => {
      if (disabledRef.current) return;
      const parsed = parseNonNegativeDecimal(latestTextRef.current);
      if (parsed !== null && parsed !== latestSharesRef.current) {
        onSaveRef.current(meta.ticker, parsed);
      }
    };
  }, [meta.ticker]);

  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold">{meta.ticker}</span>
            {meta.isPrimaryBuyTarget && (
              <Badge tone={shares === 0 ? 'amber' : 'emerald'} variant="tag" className="font-bold">
                #1 BUY
              </Badge>
            )}
          </div>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{meta.leafName}</p>
        </div>

        <div className="w-28 shrink-0">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${meta.ticker} shares`}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? `share-error-${meta.ticker}` : undefined}
            disabled={disabled}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                const reverted = String(latestSharesRef.current);
                latestTextRef.current = reverted;
                setText(reverted);
                setError(null);
                e.currentTarget.blur();
              }
            }}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-right text-base font-semibold tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
      </div>
      {error && (
        <p
          id={`share-error-${meta.ticker}`}
          role="alert"
          className="mt-1 text-right text-[11px] text-rose-600 dark:text-rose-400"
        >
          {error}
        </p>
      )}
      {quoteNeededHint && (
        <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
          Added shares to secondary ticker — refresh quotes on Invest before buying.
        </p>
      )}
    </div>
  );
}

export function HoldingsView({
  accountName,
  portfolio,
  lockedBySession,
  onUpdateShares,
  onImportPortfolio,
}: HoldingsViewProps) {
  const [segment, setSegment] = useState<'holdings' | 'yaml'>('holdings');
  const [copied, setCopied] = useState(false);

  const holdingsList = useMemo(() => listAllHoldings(portfolio.assetClasses), [portfolio]);
  const exportedYaml = useMemo(() => serializePortfolioYaml(portfolio), [portfolio]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportedYaml);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: user can select text in preview.
    }
  };

  const handleDownload = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([exportedYaml], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyFilename(accountName)}-${dateStamp}.yaml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Holdings</h1>

      {/* Segmented control: Holdings | YAML (v1 Option B) */}
      <div
        role="tablist"
        aria-label="Holdings view"
        className="grid grid-cols-2 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800"
      >
        {(['holdings', 'yaml'] as const).map((id) => (
          <button
            key={id}
            id={`holdings-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={segment === id}
            aria-controls={`holdings-panel-${id}`}
            onClick={() => setSegment(id)}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
              segment === id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {id === 'holdings' ? 'Holdings' : 'YAML Import / Export'}
          </button>
        ))}
      </div>

      {lockedBySession && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Finish or cancel your active buying session before editing your portfolio.</span>
        </div>
      )}

      {segment === 'holdings' ? (
        <section
          role="tabpanel"
          id="holdings-panel-holdings"
          aria-labelledby="holdings-tab-holdings"
          className="space-y-2"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tap any share count to reconcile against your brokerage. Total tickers:{' '}
            {formatShares(holdingsList.length)}
          </p>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {holdingsList.map((meta) => (
              <ShareRow
                key={meta.ticker}
                meta={meta}
                shares={portfolio.holdings[meta.ticker] ?? 0}
                disabled={lockedBySession}
                onSave={onUpdateShares}
              />
            ))}
          </div>
        </section>
      ) : (
        <div
          role="tabpanel"
          id="holdings-panel-yaml"
          aria-labelledby="holdings-tab-yaml"
          className="space-y-5"
        >
          <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">Export {accountName} (YAML)</h2>
            <textarea
              readOnly
              value={exportedYaml}
              rows={8}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-base leading-relaxed dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 text-xs font-semibold dark:border-slate-700"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? 'Copied!' : 'Copy YAML'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
              >
                <Download className="h-4 w-4" />
                Download .yaml
              </button>
            </div>
          </section>

          <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">Replace {accountName} via YAML</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Edit target weights, asset classes, or ticker preference order by importing updated
              YAML.
            </p>
            <YamlImportPanel
              currentConfig={portfolio}
              confirmLabel="Replace Portfolio"
              disabled={lockedBySession}
              onImport={(config) => {
                onImportPortfolio(config);
                setSegment('holdings');
              }}
            />
          </section>
        </div>
      )}
    </div>
  );
}
