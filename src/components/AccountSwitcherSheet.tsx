import { useState, type FormEvent } from 'react';
import { Check, ChevronLeft, FileCode2, Layers, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { buildPortfolio } from '../domain/portfolio.ts';
import type { PortfolioConfig } from '../domain/types.ts';
import { formatCurrency } from '../format.ts';
import { resolveEffectivePrices } from '../quotes/resolvePrices.ts';
import type { ManualPrice, Quote } from '../quotes/types.ts';
import type { Account } from '../state/schema.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { YamlImportPanel } from './YamlImportPanel.tsx';

interface AccountSwitcherSheetProps {
  accounts: Account[];
  activeAccountId: string;
  quotes: Record<string, Quote>;
  manualPrices: Record<string, ManualPrice>;
  quoteProvider: 'finnhub' | 'mock';
  onSelect: (accountId: string) => void;
  onRename: (accountId: string, name: string) => void;
  onDelete: (accountId: string) => void;
  onAddYamlAccount: (name: string, config: PortfolioConfig) => void;
  onAddDemoAccount: (name: string) => void;
  onBuildVisually: (name: string) => void;
  onClose: () => void;
}

function getAccountSubtitle(
  account: Account,
  quotes: Record<string, Quote>,
  manualPrices: Record<string, ManualPrice>,
  quoteProvider: 'finnhub' | 'mock',
): string {
  const effective = resolveEffectivePrices(account.portfolio, quotes, manualPrices, quoteProvider);
  if (effective.missingRequiredTickers.length === 0) {
    try {
      const built = buildPortfolio(account.portfolio, effective.prices);
      return formatCurrency(built.investments.value + built.cashValue);
    } catch {
      // Fall back to cash summary below.
    }
  }
  const heldCount = Object.values(account.portfolio.holdings).filter((s) => s > 0).length;
  return `Cash ${formatCurrency(account.portfolio.cashValue)} · ${heldCount} held`;
}

export function AccountSwitcherSheet({
  accounts,
  activeAccountId,
  quotes,
  manualPrices,
  quoteProvider,
  onSelect,
  onRename,
  onDelete,
  onAddYamlAccount,
  onAddDemoAccount,
  onBuildVisually,
  onClose,
}: AccountSwitcherSheetProps) {
  const [mode, setMode] = useState<'list' | 'add'>('list');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);
  const [newAccountName, setNewAccountName] = useState('');

  const defaultNewName = `Account ${accounts.length + 1}`;

  const beginRename = (account: Account) => {
    setRenamingId(account.id);
    setRenameDraft(account.name);
  };

  const handleRenameSubmit = (e: FormEvent, accountId: string) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    onRename(accountId, trimmed);
    setRenamingId(null);
    setRenameDraft('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="accounts-sheet-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl dark:bg-slate-900 safe-bottom"
      >
        {mode === 'list' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="accounts-sheet-title" className="text-lg font-semibold">
                Accounts
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {accounts.map((account) => {
                const isActive = account.id === activeAccountId;
                const isRenaming = renamingId === account.id;
                const subtitle = getAccountSubtitle(account, quotes, manualPrices, quoteProvider);

                if (isRenaming) {
                  return (
                    <form
                      key={account.id}
                      onSubmit={(e) => handleRenameSubmit(e, account.id)}
                      className="space-y-2.5 bg-slate-50 p-3 dark:bg-slate-800/60"
                    >
                      <input
                        type="text"
                        aria-label="Account name"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        autoFocus
                        className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(null);
                            setRenameDraft('');
                          }}
                          className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={!renameDraft.trim()}
                          className="min-h-[40px] flex-1 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Save
                        </button>
                      </div>
                    </form>
                  );
                }

                return (
                  <div
                    key={account.id}
                    className={`flex items-center gap-1 px-3 py-2.5 transition-colors ${
                      isActive
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(account.id);
                        onClose();
                      }}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                          isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-transparent'
                        }`}
                      >
                        <Check className="h-4 w-4" strokeWidth={2.6} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold">{account.name}</span>
                          {account.activeSession !== null && (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              Buying
                            </span>
                          )}
                        </span>
                        <span className="block text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          {subtitle}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`Rename ${account.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        beginRename(account);
                      }}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${account.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingAccount(account);
                      }}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setNewAccountName('');
                setMode('add');
              }}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              Add Account
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMode('list')}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              <h2 id="accounts-sheet-title" className="text-base font-semibold">
                Add Account
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label htmlFor="new-account-name" className="mb-1 block text-xs font-medium">
                Account Name
              </label>
              <input
                id="new-account-name"
                type="text"
                value={newAccountName}
                onChange={(e) => setNewAccountName(e.target.value)}
                placeholder="e.g. Roth IRA, Wife's Brokerage"
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="space-y-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 dark:border-emerald-900/70 dark:bg-emerald-950/30">
              <div className="flex items-start gap-2.5">
                <Layers className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3 className="text-sm font-semibold">Build Visually</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Start from a template or blank layout with relative percentages per level.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onBuildVisually(newAccountName.trim() || defaultNewName)}
                className="min-h-[44px] w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Build Visually
              </button>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-start gap-2.5">
                <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3 className="text-sm font-semibold">Import YAML</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Paste or upload a <code>PortfolioLoader</code> YAML file.
                  </p>
                </div>
              </div>
              <YamlImportPanel
                currentConfig={null}
                confirmLabel="Create Account"
                onImport={(config) => {
                  onAddYamlAccount(newAccountName.trim() || defaultNewName, config);
                  onClose();
                }}
              />
            </div>

            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-start gap-2.5">
                <Play className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
                <div>
                  <h3 className="text-sm font-semibold">Start with Demo Portfolio</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Creates a sample 8-ETF account you can customize.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onAddDemoAccount(newAccountName.trim() || 'Demo Account');
                  onClose();
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                Create Demo Account
              </button>
            </div>
          </div>
        )}
      </div>

      {deletingAccount && (
        <ConfirmDialog
          title={`Delete "${deletingAccount.name}"?`}
          description={
            accounts.length === 1
              ? 'This removes your last account and returns to onboarding. Export a backup first if you want to keep it.'
              : deletingAccount.activeSession !== null
                ? 'This cancels its active buying session and permanently removes its portfolio and buy history from this device.'
                : 'This permanently removes its portfolio and buy history from this device. Export YAML or a backup first if needed.'
          }
          confirmLabel="Delete Account"
          destructive
          onConfirm={() => {
            const targetId = deletingAccount.id;
            const deletingLast = accounts.length === 1;
            setDeletingAccount(null);
            onDelete(targetId);
            if (deletingLast) onClose();
          }}
          onCancel={() => setDeletingAccount(null)}
        />
      )}
    </div>
  );
}
