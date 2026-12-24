import { AlertCircle, Folder, Tag, X } from 'lucide-react';
import {
  computeEffectiveWeights,
  roundPct2,
  type DraftNode,
  type DraftValidationResult,
} from '../../domain/allocationEditor.ts';
import { formatPercent } from '../../format.ts';

interface FullTreePreviewModalProps {
  nodes: DraftNode[];
  validation: DraftValidationResult;
  onJumpToNode: (nodeId: string | null) => void;
  onClose: () => void;
}

export function FullTreePreviewModal({
  nodes,
  validation,
  onJumpToNode,
  onClose,
}: FullTreePreviewModalProps) {
  const effectiveMap = computeEffectiveWeights(nodes);

  const renderLevel = (level: DraftNode[], depth: number) =>
    level.map((node) => {
      const effective = effectiveMap.get(node.id) ?? 0;
      const hasDirectError = validation.invalidNodeIds.has(node.id);
      const hasDescendantError = validation.ancestorErrorNodeIds.has(node.id);
      const showError = hasDirectError || hasDescendantError;

      return (
        <div key={node.id} className="space-y-1">
          <button
            type="button"
            onClick={() => {
              onJumpToNode(node.id);
              onClose();
            }}
            style={{
              marginLeft: `${depth * 12}px`,
              width: `calc(100% - ${depth * 12}px)`,
            }}
            className={`flex min-h-[48px] items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
              showError
                ? 'border-rose-300 bg-rose-50/70 hover:bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30'
                : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70'
            }`}
          >
            <div className="flex min-w-0 items-start gap-2">
              {node.kind === 'group' ? (
                <Folder className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Tag className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`truncate text-sm ${
                      node.kind === 'group' ? 'font-bold' : 'font-semibold'
                    }`}
                  >
                    {node.name.trim() || '(unnamed)'}
                  </span>
                  {node.kind === 'leaf' && node.allowSell && (
                    <span className="shrink-0 rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-semibold text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                      Sellable
                    </span>
                  )}
                  {showError && (
                    <AlertCircle
                      aria-label="Validation issue"
                      className="h-3.5 w-3.5 shrink-0 text-rose-500"
                    />
                  )}
                </div>
                {node.kind === 'leaf' ? (
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {node.holdings.length > 0 ? (
                      <>
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {node.holdings[0]}
                        </strong>
                        {node.holdings.length > 1 ? `, ${node.holdings.slice(1).join(', ')}` : ''}
                      </>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400">No tickers yet</span>
                    )}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {node.children.length} child{node.children.length === 1 ? '' : 'ren'}
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0 text-right tabular-nums">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {roundPct2(node.relativeWeightPct)}%
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {formatPercent(effective)} total
              </p>
            </div>
          </button>

          {node.kind === 'group' && node.children.length > 0 && (
            <div className="space-y-1">{renderLevel(node.children, depth + 1)}</div>
          )}
        </div>
      );
    });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tree-preview-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl bg-slate-50 shadow-2xl dark:bg-slate-950 safe-bottom"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5 rounded-t-3xl dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 id="tree-preview-title" className="text-base font-semibold">
              Full Tree Preview
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tap any item to jump right to it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto p-4 pb-8">
          <button
            type="button"
            onClick={() => {
              onJumpToNode(null);
              onClose();
            }}
            className="flex min-h-[42px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <span>Total Portfolio</span>
            <span className="tabular-nums text-emerald-700 dark:text-emerald-400">100%</span>
          </button>

          {nodes.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No asset classes yet.
            </p>
          ) : (
            renderLevel(nodes, 0)
          )}
        </div>
      </div>
    </div>
  );
}
