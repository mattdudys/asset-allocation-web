import { roundCash, roundShares } from './rounding.ts';
import { isCompositeConfig, type AssetClassConfig, type PortfolioConfig } from './types.ts';
import { validatePortfolioConfig } from './validation.ts';

export const LEVEL_WEIGHT_TOLERANCE_PCT = 0.005;

export interface DraftLeafNode {
  readonly kind: 'leaf';
  readonly id: string;
  readonly name: string;
  readonly relativeWeightPct: number;
  readonly holdings: string[];
  readonly allowSell?: boolean;
}

export interface DraftCompositeNode {
  readonly kind: 'group';
  readonly id: string;
  readonly name: string;
  readonly relativeWeightPct: number;
  readonly children: DraftNode[];
}

export type DraftNode = DraftLeafNode | DraftCompositeNode;

export interface DraftValidationIssue {
  readonly nodeId: string | null;
  readonly levelParentId: string | null;
  readonly path: string[];
  readonly message: string;
}

export interface DraftValidationResult {
  readonly valid: boolean;
  readonly issues: DraftValidationIssue[];
  readonly invalidNodeIds: Set<string>;
  readonly ancestorErrorNodeIds: Set<string>;
}

export interface DroppedHeldTicker {
  readonly ticker: string;
  readonly shares: number;
}

export interface MoveTargetOption {
  readonly id: string | null;
  readonly name: string;
  readonly depth: number;
  readonly path: string[];
}

export interface TickerLocation {
  readonly nodeId: string;
  readonly leafName: string;
}

let fallbackIdCounter = 0;

function defaultCreateId(): string {
  fallbackIdCounter += 1;
  return `node-${Date.now().toString(36)}-${fallbackIdCounter}`;
}

export function roundPct2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export function roundRelativePct(value: number): number {
  const rounded = Math.round(value * 1e4) / 1e4;
  return rounded === 0 ? 0 : rounded;
}

export function roundWeight(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Distributes 100% proportionally across weights using the Hamilton
 * largest-remainder method so returned values always sum to exactly 100.
 */
export function distributeProportionalPct(weights: number[], precisionScale = 100): number[] {
  const count = weights.length;
  if (count === 0) return [];

  const totalUnits = 100 * precisionScale;
  const sanitized = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const sum = sanitized.reduce((acc, w) => acc + w, 0);
  const basis = sum > 0 ? sanitized : weights.map(() => 1);
  const basisSum = basis.reduce((acc, w) => acc + w, 0);

  const floors: number[] = [];
  const remainders: Array<{ index: number; remainder: number }> = [];
  let assigned = 0;

  for (let i = 0; i < count; i += 1) {
    const exactUnits = ((basis[i] ?? 0) / basisSum) * totalUnits;
    const floored = Math.floor(exactUnits);
    floors.push(floored);
    assigned += floored;
    remainders.push({ index: i, remainder: exactUnits - floored });
  }

  let left = totalUnits - assigned;
  remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < remainders.length && left > 0; i += 1) {
    const entry = remainders[i];
    if (!entry) continue;
    floors[entry.index] = (floors[entry.index] ?? 0) + 1;
    left -= 1;
  }

  return floors.map((units) => {
    const value = units / precisionScale;
    return value === 0 ? 0 : value;
  });
}

function sumAbsoluteWeight(node: AssetClassConfig): number {
  if (isCompositeConfig(node)) {
    return node.assetClasses.reduce((sum, child) => sum + sumAbsoluteWeight(child), 0);
  }
  return Number.isFinite(node.targetWeight) && node.targetWeight > 0 ? node.targetWeight : 0;
}

export function configToDraft(
  config: PortfolioConfig,
  createId: () => string = defaultCreateId,
): DraftNode[] {
  const convertLevel = (nodes: AssetClassConfig[]): DraftNode[] => {
    const absWeights = nodes.map(sumAbsoluteWeight);
    const levelSum = absWeights.reduce((acc, w) => acc + w, 0);

    return nodes.map((node, index) => {
      const absWeight = absWeights[index] ?? 0;
      const relativeWeightPct = levelSum > 0 ? roundRelativePct((absWeight / levelSum) * 100) : 0;

      if (isCompositeConfig(node)) {
        return {
          kind: 'group',
          id: createId(),
          name: node.name,
          relativeWeightPct,
          children: convertLevel(node.assetClasses),
        };
      }

      return {
        kind: 'leaf',
        id: createId(),
        name: node.name,
        relativeWeightPct,
        holdings: [...node.holdings],
        ...(node.allowSell ? { allowSell: true } : {}),
      };
    });
  };

  return convertLevel(config.assetClasses);
}

export function computeEffectiveWeights(
  nodes: DraftNode[],
  parentFraction = 1,
): Map<string, number> {
  const out = new Map<string, number>();

  const walk = (level: DraftNode[], parent: number) => {
    for (const node of level) {
      const fraction =
        Number.isFinite(node.relativeWeightPct) && node.relativeWeightPct > 0
          ? parent * (node.relativeWeightPct / 100)
          : 0;
      out.set(node.id, fraction);
      if (node.kind === 'group') {
        walk(node.children, fraction);
      }
    }
  };

  walk(nodes, parentFraction);
  return out;
}

export function draftToAssetClasses(nodes: DraftNode[], parentFraction = 1): AssetClassConfig[] {
  return nodes.map((node) => {
    const trimmedName = node.name.trim();
    const fraction = parentFraction * (node.relativeWeightPct / 100);
    if (node.kind === 'group') {
      return {
        name: trimmedName,
        assetClasses: draftToAssetClasses(node.children, fraction),
      };
    }
    return {
      name: trimmedName,
      targetWeight: roundWeight(fraction),
      holdings: node.holdings.map((t) => t.trim().toUpperCase()).filter((t) => t.length > 0),
      ...(node.allowSell ? { allowSell: true } : {}),
    };
  });
}

function collectDraftTickers(nodes: DraftNode[], out: Set<string>): void {
  for (const node of nodes) {
    if (node.kind === 'group') {
      collectDraftTickers(node.children, out);
    } else {
      for (const raw of node.holdings) {
        const ticker = raw.trim().toUpperCase();
        if (ticker) out.add(ticker);
      }
    }
  }
}

export function buildPortfolioFromDraft(
  draftNodes: DraftNode[],
  base: {
    cashValue: number;
    cashTarget: number | null;
    holdings: Record<string, number>;
  },
): PortfolioConfig {
  const presentTickers = new Set<string>();
  collectDraftTickers(draftNodes, presentTickers);

  const nextHoldings: Record<string, number> = {};
  for (const [rawTicker, rawShares] of Object.entries(base.holdings)) {
    const ticker = rawTicker.trim().toUpperCase();
    if (!presentTickers.has(ticker)) continue;
    const shares = roundShares(rawShares);
    if (shares > 0) {
      nextHoldings[ticker] = shares;
    }
  }

  return {
    cashValue: roundCash(base.cashValue),
    cashTarget: base.cashTarget === null ? null : roundCash(base.cashTarget),
    holdings: nextHoldings,
    assetClasses: draftToAssetClasses(draftNodes),
  };
}

export function getDroppedHeldTickers(
  draftNodes: DraftNode[],
  originalHoldings: Record<string, number>,
): DroppedHeldTicker[] {
  const presentTickers = new Set<string>();
  collectDraftTickers(draftNodes, presentTickers);

  const dropped: DroppedHeldTicker[] = [];
  for (const [rawTicker, rawShares] of Object.entries(originalHoldings)) {
    const ticker = rawTicker.trim().toUpperCase();
    const shares = roundShares(rawShares);
    if (shares > 0 && !presentTickers.has(ticker)) {
      dropped.push({ ticker, shares });
    }
  }
  return dropped.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export function findNodeById(nodes: DraftNode[], id: string): DraftNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.kind === 'group') {
      const found = findNodeById(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findNodePath(nodes: DraftNode[], id: string): DraftNode[] | null {
  for (const node of nodes) {
    if (node.id === id) return [node];
    if (node.kind === 'group') {
      const childPath = findNodePath(node.children, id);
      if (childPath) return [node, ...childPath];
    }
  }
  return null;
}

export function findParentId(nodes: DraftNode[], id: string): string | null | undefined {
  for (const node of nodes) {
    if (node.id === id) return null;
  }

  const walk = (group: DraftCompositeNode): string | undefined => {
    for (const child of group.children) {
      if (child.id === id) return group.id;
      if (child.kind === 'group') {
        const found = walk(child);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };

  for (const node of nodes) {
    if (node.kind === 'group') {
      const found = walk(node);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

export function getLevelChildren(nodes: DraftNode[], parentId: string | null): DraftNode[] {
  if (parentId === null) return nodes;
  const parent = findNodeById(nodes, parentId);
  return parent && parent.kind === 'group' ? parent.children : [];
}

function subtreeContainsId(node: DraftNode, targetId: string): boolean {
  if (node.id === targetId) return true;
  if (node.kind === 'group') {
    return node.children.some((child) => subtreeContainsId(child, targetId));
  }
  return false;
}

export function listMoveTargets(nodes: DraftNode[], excludeSubtreeId: string): MoveTargetOption[] {
  const targets: MoveTargetOption[] = [
    { id: null, name: 'Total (Top Level)', depth: 0, path: ['Total'] },
  ];

  const walk = (level: DraftNode[], depth: number, path: string[]) => {
    for (const node of level) {
      if (node.kind !== 'group') continue;
      if (node.id === excludeSubtreeId) {
        continue;
      }
      const nextPath = [...path, node.name.trim() || '(unnamed)'];
      targets.push({
        id: node.id,
        name: node.name.trim() || '(unnamed)',
        depth,
        path: nextPath,
      });
      walk(node.children, depth + 1, nextPath);
    }
  };

  walk(nodes, 1, ['Total']);
  return targets;
}

export function collectTickerLocations(nodes: DraftNode[]): Map<string, TickerLocation[]> {
  const locations = new Map<string, TickerLocation[]>();

  const walk = (level: DraftNode[]) => {
    for (const node of level) {
      if (node.kind === 'group') {
        walk(node.children);
      } else {
        const leafName = node.name.trim() || '(unnamed)';
        for (const rawTicker of node.holdings) {
          const ticker = rawTicker.trim().toUpperCase();
          if (!ticker) continue;
          const existing = locations.get(ticker) ?? [];
          existing.push({ nodeId: node.id, leafName });
          locations.set(ticker, existing);
        }
      }
    }
  };

  walk(nodes);
  return locations;
}

function mapLevelChildren(
  nodes: DraftNode[],
  parentId: string | null,
  updater: (children: DraftNode[]) => DraftNode[],
): DraftNode[] {
  if (parentId === null) {
    return updater(nodes);
  }
  let changed = false;
  const next = nodes.map((node) => {
    if (node.kind !== 'group') return node;
    if (node.id === parentId) {
      const updatedChildren = updater(node.children);
      if (updatedChildren === node.children) return node;
      changed = true;
      return { ...node, children: updatedChildren };
    }
    const updatedChildren = mapLevelChildren(node.children, parentId, updater);
    if (updatedChildren === node.children) return node;
    changed = true;
    return { ...node, children: updatedChildren };
  });
  return changed ? next : nodes;
}

function mapNodeById(
  nodes: DraftNode[],
  nodeId: string,
  updater: (node: DraftNode) => DraftNode,
): DraftNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.id === nodeId) {
      const updated = updater(node);
      if (updated === node) return node;
      changed = true;
      return updated;
    }
    if (node.kind === 'group') {
      const updatedChildren = mapNodeById(node.children, nodeId, updater);
      if (updatedChildren === node.children) return node;
      changed = true;
      return { ...node, children: updatedChildren };
    }
    return node;
  });
  return changed ? next : nodes;
}

function removeNodeFromTree(
  nodes: DraftNode[],
  nodeId: string,
): { nodes: DraftNode[]; removed: DraftNode | null } {
  let removed: DraftNode | null = null;
  const next: DraftNode[] = [];

  for (const node of nodes) {
    if (node.id === nodeId) {
      removed = node;
      continue;
    }
    if (node.kind === 'group' && removed === null) {
      const childResult = removeNodeFromTree(node.children, nodeId);
      if (childResult.removed) {
        removed = childResult.removed;
        next.push({ ...node, children: childResult.nodes });
        continue;
      }
    }
    next.push(node);
  }

  return removed ? { nodes: next, removed } : { nodes, removed: null };
}

export function getLevelRemainingPct(nodes: DraftNode[], parentId: string | null): number {
  const children = getLevelChildren(nodes, parentId);
  const sum = children.reduce(
    (acc, child) => acc + (Number.isFinite(child.relativeWeightPct) ? child.relativeWeightPct : 0),
    0,
  );
  return roundRelativePct(100 - sum);
}

export function updateNodeName(nodes: DraftNode[], nodeId: string, name: string): DraftNode[] {
  return mapNodeById(nodes, nodeId, (node) => (node.name === name ? node : { ...node, name }));
}

export function updateNodeWeight(
  nodes: DraftNode[],
  nodeId: string,
  relativeWeightPct: number,
): DraftNode[] {
  if (!Number.isFinite(relativeWeightPct) || relativeWeightPct < 0) return nodes;
  return mapNodeById(nodes, nodeId, (node) =>
    node.relativeWeightPct === relativeWeightPct ? node : { ...node, relativeWeightPct },
  );
}

function applyAllowSellFlag(node: DraftLeafNode, allowSell: boolean): DraftLeafNode {
  const currentlySellable = node.allowSell === true;
  if (currentlySellable === allowSell) return node;
  if (allowSell) {
    return { ...node, allowSell: true };
  }
  const { allowSell: _removed, ...rest } = node;
  return rest;
}

export function updateLeafAllowSell(
  nodes: DraftNode[],
  leafId: string,
  allowSell: boolean,
): DraftNode[] {
  return mapNodeById(nodes, leafId, (node) => {
    if (node.kind !== 'leaf') return node;
    return applyAllowSellFlag(node, allowSell);
  });
}

function setAllLeavesAllowSell(nodes: DraftNode[], allowSell: boolean): DraftNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.kind === 'leaf') {
      const updated = applyAllowSellFlag(node, allowSell);
      if (updated !== node) changed = true;
      return updated;
    }
    const updatedChildren = setAllLeavesAllowSell(node.children, allowSell);
    if (updatedChildren !== node.children) {
      changed = true;
      return { ...node, children: updatedChildren };
    }
    return node;
  });
  return changed ? next : nodes;
}

export function setSubtreeAllowSell(
  nodes: DraftNode[],
  parentId: string | null,
  allowSell: boolean,
): DraftNode[] {
  if (parentId === null) {
    return setAllLeavesAllowSell(nodes, allowSell);
  }
  return mapNodeById(nodes, parentId, (node) => {
    if (node.kind === 'leaf') {
      return applyAllowSellFlag(node, allowSell);
    }
    const updatedChildren = setAllLeavesAllowSell(node.children, allowSell);
    return updatedChildren === node.children ? node : { ...node, children: updatedChildren };
  });
}

export function getSubtreeSellSummary(
  nodes: DraftNode[],
  parentId: string | null,
): { sellableCount: number; totalLeafCount: number } {
  let sellableCount = 0;
  let totalLeafCount = 0;

  const walk = (list: DraftNode[]) => {
    for (const node of list) {
      if (node.kind === 'leaf') {
        totalLeafCount += 1;
        if (node.allowSell === true) sellableCount += 1;
      } else {
        walk(node.children);
      }
    }
  };

  if (parentId === null) {
    walk(nodes);
  } else {
    const target = findNodeById(nodes, parentId);
    if (target) {
      walk([target]);
    }
  }

  return { sellableCount, totalLeafCount };
}

export function evenlyAllocateLevel(nodes: DraftNode[], parentId: string | null): DraftNode[] {
  return mapLevelChildren(nodes, parentId, (children) => {
    if (children.length === 0) return children;
    const allocated = distributeProportionalPct(
      children.map(() => 1),
      100,
    );
    return children.map((child, idx) => ({
      ...child,
      relativeWeightPct: allocated[idx] ?? 0,
    }));
  });
}

export function normalizeLevel(nodes: DraftNode[], parentId: string | null): DraftNode[] {
  return mapLevelChildren(nodes, parentId, (children) => {
    if (children.length === 0) return children;
    const allocated = distributeProportionalPct(
      children.map((child) => child.relativeWeightPct),
      100,
    );
    return children.map((child, idx) => ({
      ...child,
      relativeWeightPct: allocated[idx] ?? 0,
    }));
  });
}

export function addLeaf(
  nodes: DraftNode[],
  parentId: string | null,
  opts: { name: string; holdings?: string[]; relativeWeightPct?: number },
  createId: () => string = defaultCreateId,
): { nodes: DraftNode[]; newNodeId: string } {
  const newNodeId = createId();
  const remaining = Math.max(0, roundPct2(getLevelRemainingPct(nodes, parentId)));
  const relativeWeightPct =
    opts.relativeWeightPct !== undefined ? opts.relativeWeightPct : remaining;
  const holdings = (opts.holdings ?? [])
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);
  const newNode: DraftLeafNode = {
    kind: 'leaf',
    id: newNodeId,
    name: opts.name.trim(),
    relativeWeightPct,
    holdings,
  };
  const nextNodes = mapLevelChildren(nodes, parentId, (children) => [...children, newNode]);
  return { nodes: nextNodes, newNodeId };
}

export function addGroup(
  nodes: DraftNode[],
  parentId: string | null,
  opts: { name: string; relativeWeightPct?: number },
  createId: () => string = defaultCreateId,
): { nodes: DraftNode[]; newNodeId: string } {
  const newNodeId = createId();
  const remaining = Math.max(0, roundPct2(getLevelRemainingPct(nodes, parentId)));
  const relativeWeightPct =
    opts.relativeWeightPct !== undefined ? opts.relativeWeightPct : remaining;
  const newNode: DraftCompositeNode = {
    kind: 'group',
    id: newNodeId,
    name: opts.name.trim(),
    relativeWeightPct,
    children: [],
  };
  const nextNodes = mapLevelChildren(nodes, parentId, (children) => [...children, newNode]);
  return { nodes: nextNodes, newNodeId };
}

export function wrapNodesInGroup(
  nodes: DraftNode[],
  parentId: string | null,
  selectedIds: string[],
  groupName: string,
  createId: () => string = defaultCreateId,
): { nodes: DraftNode[]; newGroupId: string | null } {
  const trimmedName = groupName.trim();
  const selectedSet = new Set(selectedIds);
  if (!trimmedName || selectedSet.size === 0) {
    return { nodes, newGroupId: null };
  }

  let newGroupId: string | null = null;
  const nextNodes = mapLevelChildren(nodes, parentId, (children) => {
    const firstIndex = children.findIndex((child) => selectedSet.has(child.id));
    if (firstIndex < 0) return children;

    const selected = children.filter((child) => selectedSet.has(child.id));
    const sumWeight = selected.reduce(
      (acc, child) =>
        acc +
        (Number.isFinite(child.relativeWeightPct) && child.relativeWeightPct > 0
          ? child.relativeWeightPct
          : 0),
      0,
    );
    const rescaled = distributeProportionalPct(
      selected.map((child) => child.relativeWeightPct),
      10_000,
    );
    const wrappedChildren: DraftNode[] = selected.map((child, idx) => ({
      ...child,
      relativeWeightPct: rescaled[idx] ?? 0,
    }));

    const groupId = createId();
    newGroupId = groupId;
    const newGroup: DraftCompositeNode = {
      kind: 'group',
      id: groupId,
      name: trimmedName,
      relativeWeightPct: roundRelativePct(sumWeight),
      children: wrappedChildren,
    };

    const result: DraftNode[] = [];
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (!child) continue;
      if (i === firstIndex) {
        result.push(newGroup);
      }
      if (!selectedSet.has(child.id)) {
        result.push(child);
      }
    }
    return result;
  });

  return { nodes: nextNodes, newGroupId };
}

export function ungroupNode(nodes: DraftNode[], groupId: string): DraftNode[] {
  const parentId = findParentId(nodes, groupId);
  if (parentId === undefined) return nodes;

  return mapLevelChildren(nodes, parentId, (children) => {
    const idx = children.findIndex((c) => c.id === groupId);
    const target = idx >= 0 ? children[idx] : undefined;
    if (!target || target.kind !== 'group') return children;

    const promoted = target.children.map((child) => ({
      ...child,
      relativeWeightPct: roundRelativePct(
        (target.relativeWeightPct * child.relativeWeightPct) / 100,
      ),
    }));

    return [...children.slice(0, idx), ...promoted, ...children.slice(idx + 1)];
  });
}

export function moveNode(
  nodes: DraftNode[],
  nodeId: string,
  targetParentId: string | null,
): DraftNode[] {
  const currentParentId = findParentId(nodes, nodeId);
  if (currentParentId === undefined || currentParentId === targetParentId) return nodes;

  const node = findNodeById(nodes, nodeId);
  if (!node) return nodes;

  // Prevent moving a group into itself or one of its own descendants.
  if (targetParentId !== null) {
    if (subtreeContainsId(node, targetParentId)) return nodes;
    const target = findNodeById(nodes, targetParentId);
    if (!target || target.kind !== 'group') return nodes;
  }

  const removal = removeNodeFromTree(nodes, nodeId);
  if (!removal.removed) return nodes;

  return mapLevelChildren(removal.nodes, targetParentId, (children) => [
    ...children,
    removal.removed!,
  ]);
}

export function convertLeafToGroup(
  nodes: DraftNode[],
  leafId: string,
  childName?: string,
  createId: () => string = defaultCreateId,
): { nodes: DraftNode[]; newChildLeafId: string | null } {
  let newChildLeafId: string | null = null;
  const nextNodes = mapNodeById(nodes, leafId, (node) => {
    if (node.kind !== 'leaf') return node;
    const childId = createId();
    newChildLeafId = childId;
    const resolvedChildName = childName?.trim() || `${node.name.trim() || 'Asset Class'} Core`;
    const childLeaf: DraftLeafNode = {
      kind: 'leaf',
      id: childId,
      name: resolvedChildName,
      relativeWeightPct: 100,
      holdings: [...node.holdings],
      ...(node.allowSell ? { allowSell: true } : {}),
    };
    const groupNode: DraftCompositeNode = {
      kind: 'group',
      id: node.id,
      name: node.name,
      relativeWeightPct: node.relativeWeightPct,
      children: [childLeaf],
    };
    return groupNode;
  });
  return { nodes: nextNodes, newChildLeafId };
}

export function deleteNode(nodes: DraftNode[], nodeId: string): DraftNode[] {
  return removeNodeFromTree(nodes, nodeId).nodes;
}

export function addTickerToLeaf(
  nodes: DraftNode[],
  leafId: string,
  rawTicker: string,
): DraftNode[] {
  const ticker = rawTicker.trim().toUpperCase();
  if (!ticker) return nodes;
  return mapNodeById(nodes, leafId, (node) => {
    if (node.kind !== 'leaf') return node;
    if (node.holdings.includes(ticker)) return node;
    return { ...node, holdings: [...node.holdings, ticker] };
  });
}

export function removeTickerFromLeaf(
  nodes: DraftNode[],
  leafId: string,
  ticker: string,
): DraftNode[] {
  const normalized = ticker.trim().toUpperCase();
  return mapNodeById(nodes, leafId, (node) => {
    if (node.kind !== 'leaf') return node;
    const filtered = node.holdings.filter((t) => t !== normalized);
    if (filtered.length === node.holdings.length) return node;
    return { ...node, holdings: filtered };
  });
}

export function moveTickerInLeaf(
  nodes: DraftNode[],
  leafId: string,
  fromIndex: number,
  toIndex: number,
): DraftNode[] {
  return mapNodeById(nodes, leafId, (node) => {
    if (node.kind !== 'leaf') return node;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= node.holdings.length ||
      toIndex >= node.holdings.length
    ) {
      return node;
    }
    const next = node.holdings.slice();
    const [moved] = next.splice(fromIndex, 1);
    if (moved === undefined) return node;
    next.splice(toIndex, 0, moved);
    return { ...node, holdings: next };
  });
}

export function promoteTickerToPrimary(
  nodes: DraftNode[],
  leafId: string,
  ticker: string,
): DraftNode[] {
  const normalized = ticker.trim().toUpperCase();
  return mapNodeById(nodes, leafId, (node) => {
    if (node.kind !== 'leaf') return node;
    const idx = node.holdings.indexOf(normalized);
    if (idx <= 0) return node;
    const next = [normalized, ...node.holdings.slice(0, idx), ...node.holdings.slice(idx + 1)];
    return { ...node, holdings: next };
  });
}

export function moveTickerAcrossLeaves(
  nodes: DraftNode[],
  ticker: string,
  targetLeafId: string,
): DraftNode[] {
  const normalized = ticker.trim().toUpperCase();
  if (!normalized) return nodes;
  const target = findNodeById(nodes, targetLeafId);
  if (!target || target.kind !== 'leaf') return nodes;

  const walk = (level: DraftNode[]): DraftNode[] =>
    level.map((node) => {
      if (node.kind === 'group') {
        const nextChildren = walk(node.children);
        return nextChildren === node.children ? node : { ...node, children: nextChildren };
      }
      if (node.id === targetLeafId) {
        if (node.holdings.includes(normalized)) return node;
        return { ...node, holdings: [...node.holdings, normalized] };
      }
      if (node.holdings.includes(normalized)) {
        return { ...node, holdings: node.holdings.filter((t) => t !== normalized) };
      }
      return node;
    });

  return walk(nodes);
}

export function validateDraftTree(nodes: DraftNode[]): DraftValidationResult {
  const issues: DraftValidationIssue[] = [];
  const invalidNodeIds = new Set<string>();
  const ancestorErrorNodeIds = new Set<string>();

  const markErrorChain = (nodeId: string | null, ancestorIds: string[]) => {
    if (nodeId !== null) invalidNodeIds.add(nodeId);
    for (const aid of ancestorIds) {
      ancestorErrorNodeIds.add(aid);
    }
  };

  if (nodes.length === 0) {
    issues.push({
      nodeId: null,
      levelParentId: null,
      path: ['Total'],
      message: 'Portfolio must have at least one asset class.',
    });
    return { valid: false, issues, invalidNodeIds, ancestorErrorNodeIds };
  }

  const seenTickers = new Map<
    string,
    Array<{ nodeId: string; ancestorIds: string[]; path: string[] }>
  >();

  const validateLevel = (
    level: DraftNode[],
    parentId: string | null,
    parentPath: string[],
    ancestorIds: string[],
  ) => {
    if (level.length === 0) {
      markErrorChain(parentId, ancestorIds);
      issues.push({
        nodeId: parentId,
        levelParentId: parentId,
        path: parentPath,
        message: `Group "${parentPath.join(' › ')}" must contain at least one child.`,
      });
      return;
    }

    const seenNames = new Map<string, DraftNode[]>();
    let levelSum = 0;

    for (const node of level) {
      const trimmedName = node.name.trim();
      const displayName = trimmedName || '(unnamed)';
      const nodePath = [...parentPath, displayName];

      if (!trimmedName) {
        markErrorChain(node.id, ancestorIds);
        issues.push({
          nodeId: node.id,
          levelParentId: parentId,
          path: nodePath,
          message: `Item in "${parentPath.join(' › ')}" must have a non-empty name.`,
        });
      } else {
        const key = trimmedName.toLowerCase();
        const existing = seenNames.get(key) ?? [];
        existing.push(node);
        seenNames.set(key, existing);
      }

      if (
        !Number.isFinite(node.relativeWeightPct) ||
        node.relativeWeightPct <= 0 ||
        node.relativeWeightPct > 100
      ) {
        markErrorChain(node.id, ancestorIds);
        issues.push({
          nodeId: node.id,
          levelParentId: parentId,
          path: nodePath,
          message: `"${displayName}" weight must be between 0% and 100% (got ${roundPct2(node.relativeWeightPct)}%).`,
        });
      } else {
        levelSum += node.relativeWeightPct;
      }

      if (node.kind === 'group') {
        validateLevel(node.children, node.id, nodePath, [...ancestorIds, node.id]);
      } else {
        if (node.holdings.length === 0) {
          markErrorChain(node.id, ancestorIds);
          issues.push({
            nodeId: node.id,
            levelParentId: node.id,
            path: nodePath,
            message: `"${displayName}" must include at least one ticker.`,
          });
        } else {
          for (const rawTicker of node.holdings) {
            const ticker = rawTicker.trim().toUpperCase();
            if (!ticker) {
              markErrorChain(node.id, ancestorIds);
              issues.push({
                nodeId: node.id,
                levelParentId: node.id,
                path: nodePath,
                message: `"${displayName}" contains an empty ticker symbol.`,
              });
              continue;
            }
            const list = seenTickers.get(ticker) ?? [];
            list.push({ nodeId: node.id, ancestorIds: [...ancestorIds], path: nodePath });
            seenTickers.set(ticker, list);
          }
        }
      }
    }

    for (const [, dupNodes] of seenNames) {
      if (dupNodes.length > 1) {
        const dupName = dupNodes[0]?.name.trim() ?? '';
        for (const dup of dupNodes) {
          markErrorChain(dup.id, ancestorIds);
        }
        issues.push({
          nodeId: dupNodes[0]?.id ?? parentId,
          levelParentId: parentId,
          path: parentPath,
          message: `Duplicate name "${dupName}" in "${parentPath.join(' › ')}".`,
        });
      }
    }

    if (Math.abs(levelSum - 100) >= LEVEL_WEIGHT_TOLERANCE_PCT) {
      markErrorChain(parentId, ancestorIds);
      issues.push({
        nodeId: parentId,
        levelParentId: parentId,
        path: parentPath,
        message: `"${parentPath.join(' › ')}" weights total ${roundPct2(levelSum)}% (must equal 100%).`,
      });
    }
  };

  validateLevel(nodes, null, ['Total'], []);

  for (const [ticker, occurrences] of seenTickers) {
    if (occurrences.length > 1) {
      for (const occ of occurrences) {
        markErrorChain(occ.nodeId, occ.ancestorIds);
      }
      const first = occurrences[0];
      const names = Array.from(
        new Set(occurrences.map((o) => o.path[o.path.length - 1] ?? '(unnamed)')),
      );
      issues.push({
        nodeId: first?.nodeId ?? null,
        levelParentId: first?.nodeId ?? null,
        path: first?.path ?? ['Total'],
        message: `Duplicate ticker "${ticker}" appears in: ${names.join(', ')}.`,
      });
    }
  }

  // Final safety check against PortfolioConfig validator.
  if (issues.length === 0) {
    const compiled: PortfolioConfig = {
      cashValue: 0,
      cashTarget: null,
      holdings: {},
      assetClasses: draftToAssetClasses(nodes),
    };
    const configErrors = validatePortfolioConfig(compiled);
    for (const msg of configErrors) {
      issues.push({
        nodeId: null,
        levelParentId: null,
        path: ['Total'],
        message: msg,
      });
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    invalidNodeIds,
    ancestorErrorNodeIds,
  };
}
