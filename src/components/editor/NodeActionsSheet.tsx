import { useState, type FormEvent } from 'react';
import { ChevronLeft, FolderInput, FolderPlus, Layers, Pencil, Trash2, X } from 'lucide-react';
import { findParentId, listMoveTargets, type DraftNode } from '../../domain/allocationEditor.ts';
import { formatShares } from '../../format.ts';

interface NodeActionsSheetProps {
  node: DraftNode;
  nodes: DraftNode[];
  heldSharesInSubtree: Array<{ ticker: string; shares: number }>;
  initialMode?: 'menu' | 'rename' | 'move';
  onRename: (name: string) => void;
  onMove: (targetParentId: string | null) => void;
  onUngroup: () => void;
  onConvertToGroup: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function NodeActionsSheet({
  node,
  nodes,
  heldSharesInSubtree,
  initialMode = 'menu',
  onRename,
  onMove,
  onUngroup,
  onConvertToGroup,
  onDelete,
  onClose,
}: NodeActionsSheetProps) {
  const [mode, setMode] = useState<'menu' | 'rename' | 'move'>(initialMode);
  const [nameDraft, setNameDraft] = useState(node.name);

  const currentParentId = findParentId(nodes, node.id);
  const moveTargets = listMoveTargets(nodes, node.id);

  const handleRenameSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    onRename(trimmed);
    onClose();
  };

  const heldTotalCount = heldSharesInSubtree.length;
  const heldSummary =
    heldTotalCount > 0
      ? heldSharesInSubtree
          .slice(0, 3)
          .map((h) => `${h.ticker} (${formatShares(h.shares)})`)
          .join(', ') + (heldTotalCount > 3 ? ` +${heldTotalCount - 3} more` : '')
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="node-actions-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl dark:bg-slate-900 safe-bottom"
      >
        {mode === 'menu' && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 id="node-actions-title" className="truncate text-base font-semibold">
                  {node.name.trim() || '(unnamed)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {node.kind === 'group'
                    ? `Group · ${node.children.length} item${node.children.length === 1 ? '' : 's'}`
                    : `Asset class · ${node.holdings.length} ticker${node.holdings.length === 1 ? '' : 's'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setNameDraft(node.name);
                  setMode('rename');
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 text-left text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Pencil className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                Rename
              </button>

              <button
                type="button"
                onClick={() => setMode('move')}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 text-left text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <FolderInput className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <span className="flex-1">Move to…</span>
              </button>

              {node.kind === 'group' && node.children.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onUngroup();
                    onClose();
                  }}
                  className="flex min-h-[48px] w-full items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-left hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800"
                >
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Ungroup / Flatten
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      Moves children up one level while preserving exact effective weights.
                    </span>
                  </span>
                </button>
              )}

              {node.kind === 'leaf' && (
                <button
                  type="button"
                  onClick={() => {
                    onConvertToGroup();
                    onClose();
                  }}
                  className="flex min-h-[48px] w-full items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-left hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800"
                >
                  <FolderPlus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Convert to Group
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      Wraps current tickers into a 100% child asset class so you can add siblings.
                    </span>
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onDelete();
                  onClose();
                }}
                className="flex min-h-[48px] w-full items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-left hover:bg-rose-100/80 dark:border-rose-900/70 dark:bg-rose-950/30 dark:hover:bg-rose-950/50"
              >
                <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  <span className="block text-sm font-semibold text-rose-700 dark:text-rose-300">
                    Delete {node.kind === 'group' ? 'Group' : 'Asset Class'}
                  </span>
                  {heldSummary && (
                    <span className="block text-xs text-rose-600/90 dark:text-rose-400">
                      Contains held shares: {heldSummary}. You will be asked to confirm on Save if
                      removed.
                    </span>
                  )}
                </span>
              </button>
            </div>
          </div>
        )}

        {mode === 'rename' && (
          <form onSubmit={handleRenameSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMode('menu')}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              <h2 id="node-actions-title" className="text-base font-semibold">
                Rename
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
              <label htmlFor="rename-node-input" className="mb-1 block text-xs font-medium">
                Name
              </label>
              <input
                id="rename-node-input"
                type="text"
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!nameDraft.trim()}
                className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Save Name
              </button>
            </div>
          </form>
        )}

        {mode === 'move' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMode('menu')}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              <h2 id="node-actions-title" className="text-base font-semibold">
                Move to…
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

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sibling weights on both levels stay untouched so you can adjust or normalize to 100%.
            </p>

            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {moveTargets.map((target) => {
                const isCurrent = target.id === currentParentId;
                return (
                  <button
                    key={target.id ?? '__root__'}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      onMove(target.id);
                      onClose();
                    }}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm transition-colors ${
                      isCurrent
                        ? 'cursor-default bg-slate-50 text-slate-400 dark:bg-slate-800/40 dark:text-slate-500'
                        : 'bg-white font-medium text-slate-800 hover:bg-emerald-50/70 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-emerald-950/30'
                    }`}
                    style={{ paddingLeft: `${16 + target.depth * 14}px` }}
                  >
                    <span className="min-w-0 truncate">{target.name}</span>
                    {isCurrent && (
                      <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                        Current
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
