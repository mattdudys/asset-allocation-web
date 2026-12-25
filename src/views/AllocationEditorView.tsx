import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderPlus,
  Layers,
  ListTree,
  MoreHorizontal,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '../components/Badge.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ToggleSwitch } from '../components/ToggleSwitch.tsx';
import { FullTreePreviewModal } from '../components/editor/FullTreePreviewModal.tsx';
import { NodeActionsSheet } from '../components/editor/NodeActionsSheet.tsx';
import { WeightInput } from '../components/editor/WeightInput.tsx';
import {
  LEVEL_WEIGHT_TOLERANCE_PCT,
  addGroup,
  addLeaf,
  addTickerToLeaf,
  buildPortfolioFromDraft,
  collectTickerLocations,
  computeEffectiveWeights,
  configToDraft,
  convertLeafToGroup,
  deleteNode,
  evenlyAllocateLevel,
  findNodeById,
  findNodePath,
  findParentId,
  getDroppedHeldTickers,
  getLevelChildren,
  getLevelRemainingPct,
  getSubtreeSellSummary,
  moveNode,
  moveTickerAcrossLeaves,
  moveTickerInLeaf,
  normalizeLevel,
  promoteTickerToPrimary,
  removeTickerFromLeaf,
  roundPct2,
  setSubtreeAllowSell,
  ungroupNode,
  updateLeafAllowSell,
  updateNodeName,
  updateNodeWeight,
  validateDraftTree,
  wrapNodesInGroup,
  type DraftNode,
  type DroppedHeldTicker,
} from '../domain/allocationEditor.ts';
import { parseNonNegativeDecimal } from '../domain/parseNumeric.ts';
import {
  ALLOCATION_TEMPLATES,
  createDraftFromTemplate,
  type AllocationTemplateId,
} from '../domain/templates.ts';
import type { PortfolioConfig } from '../domain/types.ts';
import { formatPercent, formatShares } from '../format.ts';

type AllocationEditorViewProps =
  | {
      mode: 'edit';
      accountName: string;
      initialConfig: PortfolioConfig;
      onSave: (config: PortfolioConfig) => void;
      onCancel: () => void;
    }
  | {
      mode: 'create';
      initialAccountName: string;
      onCreateAccount: (name: string, config: PortfolioConfig) => void;
      onCancel: () => void;
    };

function collectHeldSharesInNode(
  node: DraftNode,
  originalHoldings: Record<string, number>,
): Array<{ ticker: string; shares: number }> {
  const out: Array<{ ticker: string; shares: number }> = [];
  const walk = (n: DraftNode) => {
    if (n.kind === 'group') {
      n.children.forEach(walk);
    } else {
      for (const t of n.holdings) {
        const shares = originalHoldings[t.toUpperCase()] ?? 0;
        if (shares > 0) {
          out.push({ ticker: t.toUpperCase(), shares });
        }
      }
    }
  };
  walk(node);
  return out;
}

export function AllocationEditorView(props: AllocationEditorViewProps) {
  const isCreate = props.mode === 'create';
  const originalHoldings = useMemo(
    () => (props.mode === 'edit' ? props.initialConfig.holdings : {}),
    [props],
  );

  const [step, setStep] = useState<'template' | 'editor'>(isCreate ? 'template' : 'editor');
  const [draftNodes, setDraftNodes] = useState<DraftNode[]>(() =>
    props.mode === 'edit' ? configToDraft(props.initialConfig) : [],
  );
  const [isDirty, setIsDirty] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Create-mode account metadata & optional starting cash.
  const [accountName, setAccountName] = useState(
    props.mode === 'create' ? props.initialAccountName : props.accountName,
  );
  const [cashText, setCashText] = useState('0');
  const [cashTargetText, setCashTargetText] = useState('0');
  const [noCashTarget, setNoCashTarget] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  // UI overlays & transient controls.
  const [showTreePreview, setShowTreePreview] = useState(false);
  const [showIssuesList, setShowIssuesList] = useState(false);
  const [actionSheetState, setActionSheetState] = useState<{
    nodeId: string;
    initialMode: 'menu' | 'rename' | 'move';
  } | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [pendingDroppedSave, setPendingDroppedSave] = useState<{
    config: PortfolioConfig;
    dropped: DroppedHeldTicker[];
  } | null>(null);

  // Multi-select Wrap / Group mode.
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [wrapGroupName, setWrapGroupName] = useState('');

  // Inline Add Leaf / Add Group state.
  const [addingKind, setAddingKind] = useState<'leaf' | 'group' | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [newItemTicker, setNewItemTicker] = useState('');

  // Leaf ticker entry state.
  const [tickerInput, setTickerInput] = useState('');

  const validation = useMemo(() => validateDraftTree(draftNodes), [draftNodes]);
  const effectiveMap = useMemo(() => computeEffectiveWeights(draftNodes), [draftNodes]);
  const tickerLocations = useMemo(() => collectTickerLocations(draftNodes), [draftNodes]);

  const focusedNode = useMemo(
    () => (focusedId === null ? null : findNodeById(draftNodes, focusedId)),
    [draftNodes, focusedId],
  );
  const breadcrumbPath = useMemo(
    () => (focusedId === null ? [] : (findNodePath(draftNodes, focusedId) ?? [])),
    [draftNodes, focusedId],
  );

  // If the focused node was removed, gracefully fall back to Total.
  const effectiveFocusedId = focusedId !== null && focusedNode === null ? null : focusedId;
  const breadcrumbRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = breadcrumbRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [effectiveFocusedId]);

  const activeLeaf = focusedNode?.kind === 'leaf' ? focusedNode : null;
  const currentParentId = activeLeaf ? null : effectiveFocusedId;
  const levelChildren = activeLeaf ? [] : getLevelChildren(draftNodes, currentParentId);
  const levelSumPct = roundPct2(
    levelChildren.reduce(
      (sum, c) => sum + (Number.isFinite(c.relativeWeightPct) ? c.relativeWeightPct : 0),
      0,
    ),
  );
  const levelRemainingPct = getLevelRemainingPct(draftNodes, currentParentId);
  const levelIsExact = Math.abs(levelRemainingPct) < LEVEL_WEIGHT_TOLERANCE_PCT;
  const levelParentName =
    focusedNode?.kind === 'group' ? focusedNode.name.trim() || '(unnamed)' : 'Total';

  const applyDraft = (next: DraftNode[]) => {
    if (next === draftNodes) return;
    setDraftNodes(next);
    setIsDirty(true);
  };

  const resetTransientLevelState = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
    setWrapGroupName('');
    setAddingKind(null);
    setNewItemName('');
    setNewItemTicker('');
    setTickerInput('');
  };

  const navigateTo = (nodeId: string | null) => {
    setFocusedId(nodeId);
    resetTransientLevelState();
  };

  const handleSelectTemplate = (templateId: AllocationTemplateId) => {
    setDraftNodes(createDraftFromTemplate(templateId));
    setFocusedId(null);
    setIsDirty(false);
    setStep('editor');
    resetTransientLevelState();
  };

  const handleCancelClick = () => {
    if (step === 'editor' && isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    props.onCancel();
  };

  const handleAddItemSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = newItemName.trim();
    if (!trimmedName || !addingKind) return;

    if (addingKind === 'leaf') {
      const initialTicker = newItemTicker.trim().toUpperCase();
      const result = addLeaf(draftNodes, currentParentId, {
        name: trimmedName,
        holdings: initialTicker ? [initialTicker] : [],
      });
      applyDraft(result.nodes);
    } else {
      const result = addGroup(draftNodes, currentParentId, { name: trimmedName });
      applyDraft(result.nodes);
    }

    setAddingKind(null);
    setNewItemName('');
    setNewItemTicker('');
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedCombinedWeight = roundPct2(
    levelChildren
      .filter((c) => selectedIds.has(c.id))
      .reduce(
        (sum, c) =>
          sum +
          (Number.isFinite(c.relativeWeightPct) && c.relativeWeightPct > 0
            ? c.relativeWeightPct
            : 0),
        0,
      ),
  );

  const handleWrapSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = wrapGroupName.trim();
    if (!trimmed || selectedIds.size === 0) return;
    const result = wrapNodesInGroup(draftNodes, currentParentId, Array.from(selectedIds), trimmed);
    if (result.newGroupId) {
      applyDraft(result.nodes);
      resetTransientLevelState();
    }
  };

  const handleAddTickerSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeLeaf) return;
    const normalized = tickerInput.trim().toUpperCase();
    if (!normalized) return;
    applyDraft(addTickerToLeaf(draftNodes, activeLeaf.id, normalized));
    setTickerInput('');
  };

  const handleSave = () => {
    setMetaError(null);
    if (!validation.valid) {
      setShowIssuesList(true);
      return;
    }

    if (props.mode === 'create') {
      const trimmedName = accountName.trim();
      if (!trimmedName) {
        setMetaError('Enter an account name on the Total screen.');
        setFocusedId(null);
        return;
      }
      const parsedCash = parseNonNegativeDecimal(cashText.trim() || '0');
      if (parsedCash === null) {
        setMetaError('Enter a valid non-negative starting cash balance.');
        setFocusedId(null);
        return;
      }
      let parsedTarget: number | null = null;
      if (!noCashTarget) {
        const t = parseNonNegativeDecimal(cashTargetText.trim() || '0');
        if (t === null) {
          setMetaError('Enter a valid non-negative cash target.');
          setFocusedId(null);
          return;
        }
        parsedTarget = t;
      }
      const config = buildPortfolioFromDraft(draftNodes, {
        cashValue: parsedCash,
        cashTarget: parsedTarget,
        holdings: {},
      });
      props.onCreateAccount(trimmedName, config);
      return;
    }

    const config = buildPortfolioFromDraft(draftNodes, {
      cashValue: props.initialConfig.cashValue,
      cashTarget: props.initialConfig.cashTarget,
      holdings: props.initialConfig.holdings,
    });
    const dropped = getDroppedHeldTickers(draftNodes, props.initialConfig.holdings);
    if (dropped.length > 0) {
      setPendingDroppedSave({ config, dropped });
      return;
    }
    props.onSave(config);
  };

  const actionSheetNode = actionSheetState
    ? findNodeById(draftNodes, actionSheetState.nodeId)
    : null;

  const trimmedCandidateTicker = tickerInput.trim().toUpperCase();
  const candidateOtherLocations =
    activeLeaf && trimmedCandidateTicker
      ? (tickerLocations.get(trimmedCandidateTicker) ?? []).filter(
          (loc) => loc.nodeId !== activeLeaf.id,
        )
      : [];

  // Create Mode Step 1: Starter Template Picker
  if (step === 'template' && isCreate) {
    return (
      <div className="min-h-screen bg-slate-50 pb-10 dark:bg-slate-950">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 safe-top">
          <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 pb-3">
            <button
              type="button"
              onClick={handleCancelClick}
              className="inline-flex min-h-[44px] items-center rounded-xl px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <h1 className="text-base font-bold tracking-tight">Build Visually</h1>
            <div className="w-16" />
          </div>
        </header>

        <main className="mx-auto max-w-md space-y-4 px-4 pt-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold tracking-tight">Choose a starting layout</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every template uses relative percentages per level — you can rename, group, move, and
              swap ETFs next.
            </p>
          </div>

          <div className="space-y-3">
            {ALLOCATION_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl.id)}
                className="flex w-full items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-emerald-400 hover:bg-emerald-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/20"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {tpl.name}
                    </span>
                    <Badge tone="emerald" variant="pill" className="font-bold">
                      {tpl.badge}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{tpl.description}</p>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {tpl.preview}
                  </p>
                </div>
                <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              </button>
            ))}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-12 dark:bg-slate-950">
      {/* Sticky Top Header Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 safe-top">
        <div className="mx-auto flex max-w-md items-center justify-between gap-1.5 px-3 pb-2.5">
          <button
            type="button"
            onClick={handleCancelClick}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>

          <h1 className="min-w-0 truncate text-sm font-bold tracking-tight">
            {isCreate ? 'New Account' : 'Edit Allocation'}
          </h1>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setShowTreePreview(true)}
              aria-label="Full Tree Preview"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>Tree</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              aria-disabled={!validation.valid}
              className={`inline-flex min-h-[44px] items-center rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 ${
                !validation.valid ? 'opacity-50' : ''
              }`}
            >
              {isCreate ? 'Create' : 'Save'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-3">
        {/* Breadcrumbs */}
        <nav
          ref={breadcrumbRef}
          aria-label="Allocation breadcrumb"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 text-xs"
        >
          {effectiveFocusedId !== null && (
            <button
              type="button"
              aria-label="Go up one level"
              onClick={() => {
                const parent = findParentId(draftNodes, effectiveFocusedId);
                navigateTo(parent ?? null);
              }}
              className="mr-1 inline-flex min-h-[44px] shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Up
            </button>
          )}

          <button
            type="button"
            onClick={() => navigateTo(null)}
            className={`min-h-[44px] shrink-0 rounded-lg px-2 font-semibold ${
              effectiveFocusedId === null
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            Total
          </button>

          {breadcrumbPath.map((node, index) => {
            const isLast = index === breadcrumbPath.length - 1;
            return (
              <div key={node.id} className="flex shrink-0 items-center gap-1">
                <ChevronRight className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                <button
                  type="button"
                  onClick={() => navigateTo(node.id)}
                  className={`min-h-[44px] max-w-[140px] truncate rounded-lg px-2 font-semibold ${
                    isLast
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {node.name.trim() || '(unnamed)'}
                </button>
              </div>
            );
          })}
        </nav>

        {/* Validation Summary Banner */}
        {!validation.valid && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50/90 p-3 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <button
              type="button"
              aria-expanded={showIssuesList}
              aria-controls="editor-validation-issues"
              onClick={() => setShowIssuesList((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left font-semibold"
            >
              <span className="flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                {validation.issues.length} issue{validation.issues.length === 1 ? '' : 's'} to fix
                before saving
              </span>
              <span className="shrink-0 underline">{showIssuesList ? 'Hide' : 'Show'}</span>
            </button>
            {showIssuesList && (
              <ul
                id="editor-validation-issues"
                className="mt-2 space-y-1.5 border-t border-rose-200 pt-2 dark:border-rose-900/70"
              >
                {validation.issues.map((issue, idx) => (
                  <li key={`${issue.levelParentId ?? 'root'}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => navigateTo(issue.levelParentId)}
                      className="text-left underline decoration-rose-400/70 underline-offset-2"
                    >
                      {issue.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Create-Mode Account Name & Optional Starting Cash Card (Total level only) */}
        {isCreate && effectiveFocusedId === null && (
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div>
              <label htmlFor="editor-account-name" className="mb-1 block text-xs font-medium">
                Account Name
              </label>
              <input
                id="editor-account-name"
                type="text"
                value={accountName}
                onChange={(e) => {
                  setAccountName(e.target.value);
                  setMetaError(null);
                }}
                placeholder="e.g. Roth IRA, Brokerage"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="editor-cash-balance"
                  className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Starting Cash ($)
                </label>
                <input
                  id="editor-cash-balance"
                  type="text"
                  inputMode="decimal"
                  value={cashText}
                  onChange={(e) => {
                    setCashText(e.target.value);
                    setMetaError(null);
                  }}
                  placeholder="0"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base font-semibold tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label
                    htmlFor="editor-cash-target"
                    className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
                  >
                    Cash Target
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={noCashTarget}
                      onChange={(e) => setNoCashTarget(e.target.checked)}
                      className="h-4 w-4 rounded accent-emerald-600"
                    />
                    None
                  </label>
                </div>
                <input
                  id="editor-cash-target"
                  type="text"
                  inputMode="decimal"
                  disabled={noCashTarget}
                  value={noCashTarget ? '' : cashTargetText}
                  onChange={(e) => {
                    setCashTargetText(e.target.value);
                    setMetaError(null);
                  }}
                  placeholder={noCashTarget ? 'No reserve' : '0'}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base font-semibold tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {metaError && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {metaError}
              </p>
            )}
          </section>
        )}

        {/* LEAF DETAIL VIEW */}
        {activeLeaf ? (
          <div className="space-y-4">
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div>
                <label htmlFor="leaf-name-input" className="mb-1 block text-xs font-medium">
                  Asset Class Name
                </label>
                <input
                  id="leaf-name-input"
                  type="text"
                  value={activeLeaf.name}
                  onChange={(e) =>
                    applyDraft(updateNodeName(draftNodes, activeLeaf.id, e.target.value))
                  }
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base font-semibold outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Target Weight (this level)
                  </p>
                  <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    Effective total: {formatPercent(effectiveMap.get(activeLeaf.id) ?? 0)}
                  </p>
                </div>
                <WeightInput
                  label={`${activeLeaf.name || 'Asset class'} weight percent`}
                  value={activeLeaf.relativeWeightPct}
                  invalid={
                    !Number.isFinite(activeLeaf.relativeWeightPct) ||
                    activeLeaf.relativeWeightPct <= 0 ||
                    activeLeaf.relativeWeightPct > 100
                  }
                  onChange={(val) => applyDraft(updateNodeWeight(draftNodes, activeLeaf.id, val))}
                />
              </div>

              <label
                htmlFor="leaf-allow-sell"
                className="flex cursor-pointer items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Allow selling to rebalance
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    When Rebalance is on, overweight shares can be sold to buy underweight holdings.
                  </span>
                </span>
                <ToggleSwitch
                  id="leaf-allow-sell"
                  checked={activeLeaf.allowSell === true}
                  onChange={(checked) =>
                    applyDraft(updateLeafAllowSell(draftNodes, activeLeaf.id, checked))
                  }
                />
              </label>
            </section>

            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold">Tickers (Preference Order)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Buy-only mode only purchases <strong>#1 BUY</strong>. Secondary tickers count
                  toward this asset class&apos;s balance.
                </p>
              </div>

              {activeLeaf.holdings.length === 0 ? (
                <div className="rounded-xl border border-dashed border-rose-300 bg-rose-50/50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                  Add at least one ETF ticker below (e.g. VTI, VOO, SGOV).
                </div>
              ) : (
                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {activeLeaf.holdings.map((ticker, idx) => {
                    const heldShares = originalHoldings[ticker.toUpperCase()] ?? 0;
                    const dupLocations = (tickerLocations.get(ticker.toUpperCase()) ?? []).filter(
                      (loc) => loc.nodeId !== activeLeaf.id,
                    );
                    return (
                      <div key={`${ticker}-${idx}`} className="space-y-2 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold">{ticker}</span>
                              {idx === 0 && (
                                <Badge tone="emerald" variant="tag" className="font-bold">
                                  #1 BUY
                                </Badge>
                              )}
                              {heldShares > 0 && (
                                <Badge tone="sky" variant="tag" className="tabular-nums">
                                  {formatShares(heldShares)} sh held
                                </Badge>
                              )}
                            </div>
                            {dupLocations.length > 0 && (
                              <p className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">
                                Also in: {dupLocations.map((d) => d.leafName).join(', ')}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Move ${ticker} up`}
                              disabled={idx === 0}
                              onClick={() =>
                                applyDraft(
                                  moveTickerInLeaf(draftNodes, activeLeaf.id, idx, idx - 1),
                                )
                              }
                              className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <ArrowUp className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${ticker} down`}
                              disabled={idx === activeLeaf.holdings.length - 1}
                              onClick={() =>
                                applyDraft(
                                  moveTickerInLeaf(draftNodes, activeLeaf.id, idx, idx + 1),
                                )
                              }
                              className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <ArrowDown className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${ticker}`}
                              onClick={() =>
                                applyDraft(removeTickerFromLeaf(draftNodes, activeLeaf.id, ticker))
                              }
                              className="flex h-11 w-11 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              applyDraft(promoteTickerToPrimary(draftNodes, activeLeaf.id, ticker))
                            }
                            className="inline-flex min-h-[44px] items-center rounded-lg bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                          >
                            Make #1 BUY
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <form onSubmit={handleAddTickerSubmit} className="space-y-2 pt-1">
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Add ticker symbol"
                    value={tickerInput}
                    onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                    placeholder="Add ticker (e.g. VTI)"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-base font-semibold uppercase placeholder:normal-case outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={!trimmedCandidateTicker}
                    className="min-h-[44px] shrink-0 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900"
                  >
                    Add
                  </button>
                </div>

                {candidateOtherLocations.length > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    <span className="min-w-0">
                      <strong>{trimmedCandidateTicker}</strong> is currently in{' '}
                      <strong>{candidateOtherLocations[0]?.leafName}</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        applyDraft(
                          moveTickerAcrossLeaves(draftNodes, trimmedCandidateTicker, activeLeaf.id),
                        );
                        setTickerInput('');
                      }}
                      className="min-h-[44px] shrink-0 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800"
                    >
                      Move here
                    </button>
                  </div>
                )}
              </form>
            </section>

            {/* Leaf Actions Footer */}
            <section className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  const res = convertLeafToGroup(draftNodes, activeLeaf.id);
                  applyDraft(res.nodes);
                  resetTransientLevelState();
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <FolderPlus className="h-4 w-4" />
                Convert to Group
              </button>
              <button
                type="button"
                onClick={() => setActionSheetState({ nodeId: activeLeaf.id, initialMode: 'move' })}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Move to…
              </button>
              <button
                type="button"
                onClick={() => {
                  const parent = findParentId(draftNodes, activeLeaf.id);
                  applyDraft(deleteNode(draftNodes, activeLeaf.id));
                  navigateTo(parent ?? null);
                }}
                className="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
                Delete Asset Class
              </button>
            </section>
          </div>
        ) : (
          /* LEVEL VIEW (Total or Composite Group) */
          <div className="space-y-4">
            {/* Level Weight Summary Card */}
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-base font-bold">{levelParentName}</h2>
                    {focusedNode?.kind === 'group' && (
                      <button
                        type="button"
                        aria-label={`Edit ${levelParentName} options`}
                        onClick={() =>
                          setActionSheetState({ nodeId: focusedNode.id, initialMode: 'menu' })
                        }
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {focusedNode?.kind === 'group'
                      ? `${roundPct2(focusedNode.relativeWeightPct)}% of parent · ${formatPercent(effectiveMap.get(focusedNode.id) ?? 0)} of total`
                      : 'Top-level allocation (percentages sum to 100%)'}
                  </p>
                </div>

                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                    levelIsExact
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : levelRemainingPct > 0
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  }`}
                >
                  {levelSumPct}% / 100%
                </span>
              </div>

              {/* 100% Level Progress Bar */}
              <div className="space-y-1">
                <div
                  role="progressbar"
                  aria-label="Level weight total"
                  aria-valuenow={Math.round(levelSumPct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      levelIsExact
                        ? 'bg-emerald-500'
                        : levelRemainingPct > 0
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, levelSumPct))}%` }}
                  />
                </div>
                <p className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                  {levelIsExact
                    ? 'Balanced at 100%'
                    : levelRemainingPct > 0
                      ? `${roundPct2(levelRemainingPct)}% remaining to allocate`
                      : `${roundPct2(Math.abs(levelRemainingPct))}% over 100%`}
                </p>
              </div>

              {/* Group Sellability Toggle */}
              {focusedNode?.kind === 'group' &&
                (() => {
                  const summary = getSubtreeSellSummary(draftNodes, focusedNode.id);
                  if (summary.totalLeafCount === 0) return null;
                  const allSellable = summary.sellableCount === summary.totalLeafCount;
                  const partial = summary.sellableCount > 0 && !allSellable;
                  return (
                    <label
                      htmlFor="group-allow-sell"
                      className="flex cursor-pointer items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800"
                    >
                      <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                        <span>Allow selling in this group</span>
                        {partial && (
                          <Badge tone="violet" variant="tag" className="tabular-nums">
                            {summary.sellableCount}/{summary.totalLeafCount} asset classes
                          </Badge>
                        )}
                      </span>
                      <ToggleSwitch
                        id="group-allow-sell"
                        checked={allSellable}
                        onChange={() =>
                          applyDraft(setSubtreeAllowSell(draftNodes, focusedNode.id, !allSellable))
                        }
                      />
                    </label>
                  );
                })()}

              {/* Level Quick Helpers */}
              {levelChildren.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => applyDraft(evenlyAllocateLevel(draftNodes, currentParentId))}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Evenly allocate
                  </button>
                  {!levelIsExact && levelSumPct > 0 && (
                    <button
                      type="button"
                      onClick={() => applyDraft(normalizeLevel(draftNodes, currentParentId))}
                      className="min-h-[44px] rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Normalize to 100%
                    </button>
                  )}
                  {levelChildren.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectMode) {
                          setSelectMode(false);
                          setSelectedIds(new Set());
                          setWrapGroupName('');
                        } else {
                          setSelectMode(true);
                          setAddingKind(null);
                        }
                      }}
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl px-3 text-xs font-semibold ${
                        selectMode
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      {selectMode ? 'Done selecting' : 'Group items'}
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Wrap Selected Items Inline Bar */}
            {selectMode && (
              <form
                onSubmit={handleWrapSubmit}
                className="space-y-2.5 rounded-2xl border border-emerald-300 bg-emerald-50/80 p-3.5 dark:border-emerald-800 dark:bg-emerald-950/40"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    {selectedIds.size} selected · {selectedCombinedWeight}% combined
                  </span>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    Weights rescale to 100% inside
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="New group name"
                    value={wrapGroupName}
                    onChange={(e) => setWrapGroupName(e.target.value)}
                    placeholder="New group name (e.g. Equity)"
                    className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-emerald-300 bg-white px-3 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-emerald-700 dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={selectedIds.size === 0 || !wrapGroupName.trim()}
                    className="min-h-[44px] shrink-0 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-45"
                  >
                    Wrap {selectedIds.size > 0 ? selectedIds.size : ''}
                  </button>
                </div>
              </form>
            )}

            {/* Children Cards */}
            {levelChildren.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                This group is empty. Add an asset class or nested group below.
              </div>
            ) : (
              <div className="space-y-2.5">
                {levelChildren.map((child) => {
                  const effective = effectiveMap.get(child.id) ?? 0;
                  const isSelected = selectedIds.has(child.id);
                  const hasError =
                    validation.invalidNodeIds.has(child.id) ||
                    validation.ancestorErrorNodeIds.has(child.id);
                  const sellSummary =
                    child.kind === 'group' ? getSubtreeSellSummary(draftNodes, child.id) : null;

                  return (
                    <div
                      key={child.id}
                      className={`flex items-center gap-2 rounded-2xl border bg-white p-3 shadow-sm transition-colors dark:bg-slate-900 ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-50/40 dark:border-emerald-500 dark:bg-emerald-950/30'
                          : hasError
                            ? 'border-rose-300 dark:border-rose-800'
                            : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {selectMode && (
                        <button
                          type="button"
                          aria-label={`Select ${child.name}`}
                          aria-pressed={isSelected}
                          onClick={() => toggleSelected(child.id)}
                          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                        >
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
                              isSelected
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                            }`}
                          >
                            {isSelected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (selectMode) {
                            toggleSelected(child.id);
                          } else {
                            navigateTo(child.id);
                          }
                        }}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        {child.kind === 'group' ? (
                          <Folder className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Tag className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">
                              {child.name.trim() || '(unnamed)'}
                            </span>
                            {child.kind === 'leaf' && child.allowSell && (
                              <Badge tone="violet" variant="tag">
                                Sellable
                              </Badge>
                            )}
                            {sellSummary &&
                              sellSummary.totalLeafCount > 0 &&
                              sellSummary.sellableCount > 0 && (
                                <Badge tone="violet" variant="tag" className="tabular-nums">
                                  {sellSummary.sellableCount === sellSummary.totalLeafCount
                                    ? 'Sellable'
                                    : `${sellSummary.sellableCount}/${sellSummary.totalLeafCount} sellable`}
                                </Badge>
                              )}
                            {hasError && (
                              <AlertTriangle
                                aria-label="Has issue"
                                className="h-3.5 w-3.5 shrink-0 text-rose-500"
                              />
                            )}
                          </div>
                          <p className="truncate text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {child.kind === 'group'
                              ? `${child.children.length} item${child.children.length === 1 ? '' : 's'}`
                              : child.holdings.length > 0
                                ? child.holdings.join(', ')
                                : 'No tickers'}
                            {' · '}
                            {formatPercent(effective)} of total
                          </p>
                        </div>
                        {!selectMode && (
                          <ChevronRight
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400"
                          />
                        )}
                      </button>

                      {!selectMode && (
                        <div className="flex shrink-0 items-center gap-1">
                          <WeightInput
                            label={`${child.name || 'Item'} weight percent`}
                            value={child.relativeWeightPct}
                            invalid={
                              !Number.isFinite(child.relativeWeightPct) ||
                              child.relativeWeightPct <= 0 ||
                              child.relativeWeightPct > 100
                            }
                            onChange={(val) =>
                              applyDraft(updateNodeWeight(draftNodes, child.id, val))
                            }
                          />
                          <button
                            type="button"
                            aria-label={`More actions for ${child.name}`}
                            onClick={() =>
                              setActionSheetState({ nodeId: child.id, initialMode: 'menu' })
                            }
                            className="-mr-1 flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add Asset Class / Add Group */}
            {!selectMode &&
              (addingKind ? (
                <form
                  onSubmit={handleAddItemSubmit}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">
                      {addingKind === 'leaf' ? 'Add Asset Class' : 'Add Group'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingKind(null);
                        setNewItemName('');
                        setNewItemTicker('');
                      }}
                      aria-label="Cancel add"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div>
                    <label htmlFor="new-item-name" className="mb-1 block text-xs font-medium">
                      Name
                    </label>
                    <input
                      id="new-item-name"
                      type="text"
                      autoFocus
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder={
                        addingKind === 'leaf' ? 'e.g. Cash Equivalent' : 'e.g. Fixed Income'
                      }
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>

                  {addingKind === 'leaf' && (
                    <div>
                      <label htmlFor="new-item-ticker" className="mb-1 block text-xs font-medium">
                        Initial Ticker (optional)
                      </label>
                      <input
                        id="new-item-ticker"
                        type="text"
                        value={newItemTicker}
                        onChange={(e) => setNewItemTicker(e.target.value.toUpperCase())}
                        placeholder="e.g. SGOV"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-base font-semibold uppercase placeholder:normal-case outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  )}

                  <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    Starts at {Math.max(0, roundPct2(levelRemainingPct))}% (fills remaining weight
                    on this level).
                  </p>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingKind(null);
                        setNewItemName('');
                        setNewItemTicker('');
                      }}
                      className="min-h-[44px] flex-1 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!newItemName.trim()}
                      className="min-h-[44px] flex-1 rounded-xl bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-45"
                    >
                      Add {addingKind === 'leaf' ? 'Asset Class' : 'Group'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAddingKind('leaf');
                      setNewItemName('');
                      setNewItemTicker('');
                    }}
                    className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Plus className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Add Asset Class
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingKind('group');
                      setNewItemName('');
                      setNewItemTicker('');
                    }}
                    className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <FolderPlus className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Add Group
                  </button>
                </div>
              ))}
          </div>
        )}
      </main>

      {/* Modals & Sheets */}
      {showTreePreview && (
        <FullTreePreviewModal
          nodes={draftNodes}
          validation={validation}
          onJumpToNode={(id) => navigateTo(id)}
          onClose={() => setShowTreePreview(false)}
        />
      )}

      {actionSheetNode && actionSheetState && (
        <NodeActionsSheet
          node={actionSheetNode}
          nodes={draftNodes}
          heldSharesInSubtree={collectHeldSharesInNode(actionSheetNode, originalHoldings)}
          initialMode={actionSheetState.initialMode}
          onRename={(name) => applyDraft(updateNodeName(draftNodes, actionSheetNode.id, name))}
          onMove={(targetParentId) => {
            applyDraft(moveNode(draftNodes, actionSheetNode.id, targetParentId));
            if (effectiveFocusedId === actionSheetNode.id && actionSheetNode.kind === 'leaf') {
              // Stay on leaf view; breadcrumb updates automatically.
            }
          }}
          onUngroup={() => {
            const parent = findParentId(draftNodes, actionSheetNode.id);
            applyDraft(ungroupNode(draftNodes, actionSheetNode.id));
            if (effectiveFocusedId === actionSheetNode.id) {
              navigateTo(parent ?? null);
            }
          }}
          onConvertToGroup={() => {
            applyDraft(convertLeafToGroup(draftNodes, actionSheetNode.id).nodes);
          }}
          onDelete={() => {
            const parent = findParentId(draftNodes, actionSheetNode.id);
            applyDraft(deleteNode(draftNodes, actionSheetNode.id));
            if (effectiveFocusedId === actionSheetNode.id) {
              navigateTo(parent ?? null);
            }
          }}
          onClose={() => setActionSheetState(null)}
        />
      )}

      {showDiscardConfirm && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          description="Your draft allocation edits have not been saved yet."
          confirmLabel="Discard"
          destructive
          onConfirm={() => {
            setShowDiscardConfirm(false);
            props.onCancel();
          }}
          onCancel={() => setShowDiscardConfirm(false)}
        />
      )}

      {pendingDroppedSave && (
        <ConfirmDialog
          title="Remove held ticker(s)?"
          description={`Saving will drop held share tracking for: ${pendingDroppedSave.dropped
            .map((d) => `${d.ticker} (${formatShares(d.shares)} shares)`)
            .join(', ')}. To keep shares, cancel and move the ticker into another asset class.`}
          confirmLabel="Save & Drop"
          destructive
          onConfirm={() => {
            const cfg = pendingDroppedSave.config;
            setPendingDroppedSave(null);
            if (props.mode === 'edit') {
              props.onSave(cfg);
            }
          }}
          onCancel={() => setPendingDroppedSave(null)}
        />
      )}
    </div>
  );
}
