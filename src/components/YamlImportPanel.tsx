import { useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Upload } from 'lucide-react';
import { parsePortfolioYaml } from '../domain/yaml.ts';
import {
  isCompositeConfig,
  type AssetClassConfig,
  type PortfolioConfig,
  type YamlParseResult,
} from '../domain/types.ts';
import { formatCurrency, formatShares } from '../format.ts';

interface YamlImportPanelProps {
  currentConfig: PortfolioConfig | null;
  confirmLabel: string;
  disabled?: boolean;
  onImport: (config: PortfolioConfig) => void;
}

function countLeavesAndWeight(nodes: AssetClassConfig[]): { leaves: number; weight: number } {
  let leaves = 0;
  let weight = 0;
  for (const node of nodes) {
    if (isCompositeConfig(node)) {
      const sub = countLeavesAndWeight(node.assetClasses);
      leaves += sub.leaves;
      weight += sub.weight;
    } else {
      leaves += 1;
      weight += node.targetWeight;
    }
  }
  return { leaves, weight };
}

export function YamlImportPanel({
  currentConfig,
  confirmLabel,
  disabled = false,
  onImport,
}: YamlImportPanelProps) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<YamlParseResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleValidate = () => {
    setResult(parsePortfolioYaml(text));
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setText(content);
      setResult(parsePortfolioYaml(content));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const previewSummary = result?.ok ? countLeavesAndWeight(result.config.assetClasses) : null;

  const shareDiffs: Array<{ ticker: string; before: number; after: number }> = [];
  if (result?.ok && currentConfig) {
    const tickers = new Set([
      ...Object.keys(currentConfig.holdings),
      ...Object.keys(result.config.holdings),
    ]);
    for (const ticker of Array.from(tickers).sort()) {
      const before = currentConfig.holdings[ticker] ?? 0;
      const after = result.config.holdings[ticker] ?? 0;
      if (before !== after) {
        shareDiffs.push({ ticker, before, after });
      }
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
          PortfolioLoader YAML
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload .yaml
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".yaml,.yml,text/yaml,text/plain"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      <textarea
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        placeholder={`cash_value: 5000.0\ncash_target: 2000.0\nholdings:\n  VOO: 20\nasset_classes:\n  - name: Equity\n    target_weight: 1.0\n    holdings: ["VOO"]`}
        rows={8}
        spellCheck={false}
        className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-base leading-relaxed outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900"
      />

      <button
        type="button"
        disabled={disabled || !text.trim()}
        onClick={handleValidate}
        className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
      >
        Validate &amp; Preview
      </button>

      {result && !result.ok && (
        <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Fix these issues before importing:</span>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {result.errors.map((err, idx) => (
              <li key={idx}>
                {err.line ? `Line ${err.line}${err.column ? `:${err.column}` : ''}: ` : ''}
                {err.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {result && result.ok && previewSummary && (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/40">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Valid YAML — ready to import</span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-slate-700 tabular-nums dark:text-slate-200">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Cash:</span>{' '}
              {formatCurrency(result.config.cashValue)}
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Target:</span>{' '}
              {result.config.cashTarget === null
                ? 'None'
                : formatCurrency(result.config.cashTarget)}
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Asset classes:</span>{' '}
              {previewSummary.leaves}
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Weight sum:</span>{' '}
              {(previewSummary.weight * 100).toFixed(1)}%
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg bg-amber-50 p-2.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Warnings</span>
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {result.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {shareDiffs.length > 0 && (
            <div className="space-y-1 rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/60">
              <div className="font-semibold text-slate-700 dark:text-slate-200">
                Share count changes vs. current
              </div>
              <div className="space-y-0.5 tabular-nums text-slate-600 dark:text-slate-300">
                {shareDiffs.slice(0, 8).map((d) => (
                  <div key={d.ticker} className="flex justify-between">
                    <span className="font-medium">{d.ticker}</span>
                    <span>
                      {formatShares(d.before)} → {formatShares(d.after)}
                    </span>
                  </div>
                ))}
                {shareDiffs.length > 8 && (
                  <div className="text-slate-500 dark:text-slate-400">
                    …and {shareDiffs.length - 8} more
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => onImport(result.config)}
            className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      )}
    </div>
  );
}
