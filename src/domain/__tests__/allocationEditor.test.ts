import { describe, expect, it } from 'vitest';
import {
  addGroup,
  addLeaf,
  addTickerToLeaf,
  buildPortfolioFromDraft,
  computeEffectiveWeights,
  configToDraft,
  convertLeafToGroup,
  draftToAssetClasses,
  evenlyAllocateLevel,
  findNodeById,
  getDroppedHeldTickers,
  getSubtreeSellSummary,
  listMoveTargets,
  moveNode,
  moveTickerAcrossLeaves,
  moveTickerInLeaf,
  normalizeLevel,
  promoteTickerToPrimary,
  removeTickerFromLeaf,
  setSubtreeAllowSell,
  ungroupNode,
  updateLeafAllowSell,
  validateDraftTree,
  wrapNodesInGroup,
  type DraftNode,
} from '../allocationEditor.ts';
import { DEMO_PORTFOLIO } from '../demoPortfolio.ts';
import { ALLOCATION_TEMPLATES, createDraftFromTemplate } from '../templates.ts';
import { validatePortfolioConfig } from '../validation.ts';
import { parsePortfolioYaml, serializePortfolioYaml } from '../yaml.ts';

function makeSequentialIdFactory() {
  let n = 0;
  return () => {
    n += 1;
    return `id-${n}`;
  };
}

describe('allocationEditor relative-weight tree operations', () => {
  it('test_configToDraft_and_draftToAssetClasses_roundTripsDemoPortfolioLosslessly', () => {
    const nextId = makeSequentialIdFactory();
    const draft = configToDraft(DEMO_PORTFOLIO, nextId);

    // Top-level demo split: Equity (0.60) / Fixed Income (0.40).
    expect(draft.map((n) => ({ name: n.name, pct: n.relativeWeightPct }))).toEqual([
      { name: 'Equity', pct: 60 },
      { name: 'Fixed Income', pct: 40 },
    ]);

    const equity = draft[0];
    expect(equity?.kind).toBe('group');
    if (equity?.kind === 'group') {
      // US Equity (0.42 / 0.60 = 70%) / International Equity (0.18 / 0.60 = 30%).
      expect(equity.children.map((n) => ({ name: n.name, pct: n.relativeWeightPct }))).toEqual([
        { name: 'US Equity', pct: 70 },
        { name: 'International Equity', pct: 30 },
      ]);
    }

    const compiled = buildPortfolioFromDraft(draft, {
      cashValue: DEMO_PORTFOLIO.cashValue,
      cashTarget: DEMO_PORTFOLIO.cashTarget,
      holdings: DEMO_PORTFOLIO.holdings,
    });
    expect(validatePortfolioConfig(compiled)).toEqual([]);
    expect(compiled).toEqual(DEMO_PORTFOLIO);
  });

  it('test_draftToAssetClasses_convertsNestedRelativeWeightsToExactAbsoluteYaml', () => {
    const nextId = makeSequentialIdFactory();
    const draft = createDraftFromTemplate('equity-cash', nextId);

    const validation = validateDraftTree(draft);
    expect(validation.valid).toBe(true);

    const effective = computeEffectiveWeights(draft);
    const equity = draft[0];
    expect(equity?.kind).toBe('group');
    if (equity?.kind === 'group') {
      expect(effective.get(equity.children[0]!.id)).toBeCloseTo(0.63, 6);
      expect(effective.get(equity.children[1]!.id)).toBeCloseTo(0.27, 6);
    }
    expect(effective.get(draft[1]!.id)).toBeCloseTo(0.1, 6);

    const portfolio = buildPortfolioFromDraft(draft, {
      cashValue: 5000,
      cashTarget: null,
      holdings: {},
    });
    const yaml = serializePortfolioYaml(portfolio);
    expect(yaml).toContain('target_weight: 0.63');
    expect(yaml).toContain('target_weight: 0.27');
    expect(yaml).toContain('target_weight: 0.1');

    const reparsed = parsePortfolioYaml(yaml);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.config).toEqual(portfolio);
  });

  it('test_evenlyAllocateLevel_splitsThreeWayToExact100Percent', () => {
    const draft: DraftNode[] = [
      { kind: 'leaf', id: 'a', name: 'A', relativeWeightPct: 10, holdings: ['VTI'] },
      { kind: 'leaf', id: 'b', name: 'B', relativeWeightPct: 10, holdings: ['VXUS'] },
      { kind: 'leaf', id: 'c', name: 'C', relativeWeightPct: 10, holdings: ['BND'] },
    ];

    const updated = evenlyAllocateLevel(draft, null);
    expect(updated.map((n) => n.relativeWeightPct)).toEqual([33.34, 33.33, 33.33]);
    expect(updated.reduce((s, n) => s + n.relativeWeightPct, 0)).toBe(100);
    expect(validateDraftTree(updated).valid).toBe(true);
  });

  it('test_normalizeLevel_scalesUnevenWeightsProportionallyToExact100Percent', () => {
    const draft: DraftNode[] = [
      { kind: 'leaf', id: 'a', name: 'US Equity', relativeWeightPct: 60, holdings: ['VTI'] },
      { kind: 'leaf', id: 'b', name: 'Intl Equity', relativeWeightPct: 20, holdings: ['VXUS'] },
    ];

    const updated = normalizeLevel(draft, null);
    expect(updated.map((n) => n.relativeWeightPct)).toEqual([75, 25]);
    expect(validateDraftTree(updated).valid).toBe(true);
  });

  it('test_wrapNodesInGroup_preservesExactEffectiveWeightsAndPosition', () => {
    const nextId = makeSequentialIdFactory();
    const initial: DraftNode[] = [
      { kind: 'leaf', id: 'us', name: 'US Equity', relativeWeightPct: 63, holdings: ['VTI'] },
      {
        kind: 'leaf',
        id: 'cash',
        name: 'Cash Equivalent',
        relativeWeightPct: 10,
        holdings: ['SGOV'],
      },
      { kind: 'leaf', id: 'intl', name: 'Intl Equity', relativeWeightPct: 27, holdings: ['VXUS'] },
    ];

    const { nodes: wrapped, newGroupId } = wrapNodesInGroup(
      initial,
      null,
      ['us', 'intl'],
      'Equity',
      nextId,
    );

    expect(newGroupId).toBe('id-1');
    expect(wrapped.map((n) => n.name)).toEqual(['Equity', 'Cash Equivalent']);
    expect(wrapped[0]?.relativeWeightPct).toBe(90);
    expect(wrapped[1]?.relativeWeightPct).toBe(10);

    const group = wrapped[0];
    expect(group?.kind).toBe('group');
    if (group?.kind === 'group') {
      expect(group.children.map((c) => ({ name: c.name, pct: c.relativeWeightPct }))).toEqual([
        { name: 'US Equity', pct: 70 },
        { name: 'Intl Equity', pct: 30 },
      ]);
    }

    const compiled = draftToAssetClasses(wrapped);
    expect(compiled).toEqual([
      {
        name: 'Equity',
        assetClasses: [
          { name: 'US Equity', targetWeight: 0.63, holdings: ['VTI'] },
          { name: 'Intl Equity', targetWeight: 0.27, holdings: ['VXUS'] },
        ],
      },
      { name: 'Cash Equivalent', targetWeight: 0.1, holdings: ['SGOV'] },
    ]);
  });

  it('test_ungroupNode_splicesChildrenWithScaledWeightsLosslessly', () => {
    const initial: DraftNode[] = [
      {
        kind: 'group',
        id: 'eq',
        name: 'Equity',
        relativeWeightPct: 90,
        children: [
          { kind: 'leaf', id: 'us', name: 'US Equity', relativeWeightPct: 70, holdings: ['VTI'] },
          {
            kind: 'leaf',
            id: 'intl',
            name: 'Intl Equity',
            relativeWeightPct: 30,
            holdings: ['VXUS'],
          },
        ],
      },
      {
        kind: 'leaf',
        id: 'cash',
        name: 'Cash Equivalent',
        relativeWeightPct: 10,
        holdings: ['SGOV'],
      },
    ];

    const ungrouped = ungroupNode(initial, 'eq');
    expect(ungrouped.map((n) => ({ name: n.name, pct: n.relativeWeightPct }))).toEqual([
      { name: 'US Equity', pct: 63 },
      { name: 'Intl Equity', pct: 27 },
      { name: 'Cash Equivalent', pct: 10 },
    ]);
    expect(validateDraftTree(ungrouped).valid).toBe(true);
  });

  it('test_moveNode_reparentsWithoutModifyingSiblingWeightsAndBlocksCycles', () => {
    const initial: DraftNode[] = [
      {
        kind: 'group',
        id: 'eq',
        name: 'Equity',
        relativeWeightPct: 80,
        children: [
          {
            kind: 'group',
            id: 'us-group',
            name: 'US Equity',
            relativeWeightPct: 100,
            children: [
              {
                kind: 'leaf',
                id: 'voo',
                name: 'Large Cap',
                relativeWeightPct: 100,
                holdings: ['VOO'],
              },
            ],
          },
        ],
      },
      { kind: 'leaf', id: 'bnd', name: 'Bonds', relativeWeightPct: 20, holdings: ['BND'] },
    ];

    // Valid move targets for Equity exclude Equity itself and its descendant US Equity.
    const targets = listMoveTargets(initial, 'eq');
    expect(targets.map((t) => t.id)).toEqual([null]);

    // Attempting to move Equity into its own child is a no-op.
    expect(moveNode(initial, 'eq', 'us-group')).toBe(initial);

    // Moving Bonds into Equity keeps Bonds' 20% and US Equity's 100% untouched.
    const moved = moveNode(initial, 'bnd', 'eq');
    expect(moved.map((n) => n.id)).toEqual(['eq']);
    const eqNode = findNodeById(moved, 'eq');
    expect(eqNode?.kind).toBe('group');
    if (eqNode?.kind === 'group') {
      expect(eqNode.children.map((c) => ({ id: c.id, pct: c.relativeWeightPct }))).toEqual([
        { id: 'us-group', pct: 100 },
        { id: 'bnd', pct: 20 },
      ]);
    }
    const validation = validateDraftTree(moved);
    expect(validation.valid).toBe(false);
    expect(validation.issues.some((i) => i.message.includes('80%'))).toBe(true);
    expect(validation.issues.some((i) => i.message.includes('120%'))).toBe(true);
  });

  it('test_convertLeafToGroup_wrapsLeafTickersIntoSingle100PercentChild', () => {
    const nextId = makeSequentialIdFactory();
    const initial: DraftNode[] = [
      {
        kind: 'leaf',
        id: 'us',
        name: 'US Equity',
        relativeWeightPct: 100,
        holdings: ['VOO', 'VTI'],
      },
    ];

    const { nodes, newChildLeafId } = convertLeafToGroup(initial, 'us', 'US Core', nextId);
    expect(newChildLeafId).toBe('id-1');
    const converted = nodes[0];
    expect(converted?.kind).toBe('group');
    if (converted?.kind === 'group') {
      expect(converted.relativeWeightPct).toBe(100);
      expect(converted.children).toEqual([
        {
          kind: 'leaf',
          id: 'id-1',
          name: 'US Core',
          relativeWeightPct: 100,
          holdings: ['VOO', 'VTI'],
        },
      ]);
    }
    expect(validateDraftTree(nodes).valid).toBe(true);
  });

  it('test_tickerOperations_addPromoteReorderMoveAcrossLeavesAndRemove', () => {
    let draft: DraftNode[] = [
      { kind: 'leaf', id: 'us', name: 'US Equity', relativeWeightPct: 70, holdings: ['VOO'] },
      { kind: 'leaf', id: 'intl', name: 'Intl Equity', relativeWeightPct: 30, holdings: ['VXUS'] },
    ];

    draft = addTickerToLeaf(draft, 'us', ' vti ');
    expect(findNodeById(draft, 'us')).toMatchObject({ holdings: ['VOO', 'VTI'] });

    draft = promoteTickerToPrimary(draft, 'us', 'VTI');
    expect(findNodeById(draft, 'us')).toMatchObject({ holdings: ['VTI', 'VOO'] });

    draft = moveTickerInLeaf(draft, 'us', 0, 1);
    expect(findNodeById(draft, 'us')).toMatchObject({ holdings: ['VOO', 'VTI'] });

    // Reclassify VTI across leaves.
    draft = moveTickerAcrossLeaves(draft, 'VTI', 'intl');
    expect(findNodeById(draft, 'us')).toMatchObject({ holdings: ['VOO'] });
    expect(findNodeById(draft, 'intl')).toMatchObject({ holdings: ['VXUS', 'VTI'] });

    draft = removeTickerFromLeaf(draft, 'intl', 'VTI');
    expect(findNodeById(draft, 'intl')).toMatchObject({ holdings: ['VXUS'] });
  });

  it('test_buildPortfolioFromDraft_preservesReclassifiedHeldSharesAndDetectsDroppedHoldings', () => {
    const initial: DraftNode[] = [
      {
        kind: 'leaf',
        id: 'us',
        name: 'US Equity',
        relativeWeightPct: 70,
        holdings: ['VOO', 'VTI'],
      },
      { kind: 'leaf', id: 'intl', name: 'Intl Equity', relativeWeightPct: 30, holdings: ['VXUS'] },
    ];
    const originalHoldings = { VOO: 12, VTI: 5, VXUS: 8 };

    // Moving VTI across leaves preserves its 5 held shares.
    const reclassified = moveTickerAcrossLeaves(initial, 'VTI', 'intl');
    expect(getDroppedHeldTickers(reclassified, originalHoldings)).toEqual([]);
    const keptPortfolio = buildPortfolioFromDraft(reclassified, {
      cashValue: 1000,
      cashTarget: 0,
      holdings: originalHoldings,
    });
    expect(keptPortfolio.holdings).toEqual({ VOO: 12, VTI: 5, VXUS: 8 });

    // Removing VTI flags it as dropped with its held share count.
    const removed = removeTickerFromLeaf(initial, 'us', 'VTI');
    expect(getDroppedHeldTickers(removed, originalHoldings)).toEqual([
      { ticker: 'VTI', shares: 5 },
    ]);
    const droppedPortfolio = buildPortfolioFromDraft(removed, {
      cashValue: 1000,
      cashTarget: 0,
      holdings: originalHoldings,
    });
    expect(droppedPortfolio.holdings).toEqual({ VOO: 12, VXUS: 8 });
  });

  it('test_validateDraftTree_flagsInvalidSumsEmptyGroupsDuplicateTickersAndMarksAncestors', () => {
    const nextId = makeSequentialIdFactory();
    let draft: DraftNode[] = [
      { kind: 'leaf', id: 'us', name: 'US Equity', relativeWeightPct: 60, holdings: ['VTI'] },
    ];
    // Add empty group (fills remaining 40%).
    const groupRes = addGroup(draft, null, { name: 'Empty Group' }, nextId);
    draft = groupRes.nodes;
    // Add duplicate-ticker leaf inside a valid group to verify ancestor propagation.
    const leafRes = addLeaf(
      draft,
      groupRes.newNodeId,
      { name: 'Dup Leaf', holdings: ['VTI'], relativeWeightPct: 50 },
      nextId,
    );
    draft = leafRes.nodes;

    const result = validateDraftTree(draft);
    expect(result.valid).toBe(false);
    expect(result.invalidNodeIds.has(leafRes.newNodeId)).toBe(true);
    expect(result.invalidNodeIds.has('us')).toBe(true);
    expect(result.ancestorErrorNodeIds.has(groupRes.newNodeId)).toBe(true);
    expect(result.issues.some((i) => i.message.includes('Duplicate ticker "VTI"'))).toBe(true);
    expect(result.issues.some((i) => i.message.includes('50%'))).toBe(true);
  });

  it('test_allocationTemplates_allNonBlankTemplatesCompileToValidPortfolioConfig', () => {
    for (const tpl of ALLOCATION_TEMPLATES) {
      const draft = createDraftFromTemplate(tpl.id, makeSequentialIdFactory());
      if (tpl.id === 'blank') {
        expect(validateDraftTree(draft).valid).toBe(false);
        continue;
      }
      expect(validateDraftTree(draft).valid).toBe(true);
      const config = buildPortfolioFromDraft(draft, {
        cashValue: 1000,
        cashTarget: null,
        holdings: {},
      });
      expect(validatePortfolioConfig(config)).toEqual([]);
    }
  });

  it('test_listMoveTargets_includesAncestorsAndSiblingsOnDemoPortfolioAndMovesWork', () => {
    const draft = configToDraft(DEMO_PORTFOLIO, makeSequentialIdFactory());
    const equity = draft.find((n) => n.name === 'Equity');
    expect(equity?.kind).toBe('group');
    if (equity?.kind !== 'group') return;

    const usEquity = equity.children.find((n) => n.name === 'US Equity');
    const intlEquity = equity.children.find((n) => n.name === 'International Equity');
    expect(usEquity?.kind).toBe('group');
    expect(intlEquity?.kind).toBe('group');
    if (usEquity?.kind !== 'group' || intlEquity?.kind !== 'group') return;

    const usLargeCap = usEquity.children.find((n) => n.name === 'US Large Cap Blend');
    expect(usLargeCap).toBeDefined();
    if (!usLargeCap) return;

    const leafTargets = listMoveTargets(draft, usLargeCap.id).map((t) => t.path.at(-1));
    expect(leafTargets).toEqual([
      'Total',
      'Equity',
      'US Equity',
      'International Equity',
      'Fixed Income',
    ]);

    const groupTargets = listMoveTargets(draft, usEquity.id).map((t) => t.path.at(-1));
    expect(groupTargets).toEqual(['Total', 'Equity', 'International Equity', 'Fixed Income']);
    expect(groupTargets).not.toContain('US Equity');
    expect(groupTargets).not.toContain('US Large Cap Blend');

    const movedToEquity = moveNode(draft, usLargeCap.id, equity.id);
    const equityAfter = findNodeById(movedToEquity, equity.id);
    const usAfter = findNodeById(movedToEquity, usEquity.id);
    expect(
      equityAfter?.kind === 'group' && equityAfter.children.some((c) => c.id === usLargeCap.id),
    ).toBe(true);
    expect(usAfter?.kind === 'group' && usAfter.children.some((c) => c.id === usLargeCap.id)).toBe(
      false,
    );

    const movedToIntl = moveNode(draft, usLargeCap.id, intlEquity.id);
    const intlAfter = findNodeById(movedToIntl, intlEquity.id);
    const usAfterIntl = findNodeById(movedToIntl, usEquity.id);
    expect(
      intlAfter?.kind === 'group' && intlAfter.children.some((c) => c.id === usLargeCap.id),
    ).toBe(true);
    expect(
      usAfterIntl?.kind === 'group' && usAfterIntl.children.some((c) => c.id === usLargeCap.id),
    ).toBe(false);
  });

  it('test_validateDraftTree_flags100Point04DriftAtEachLevelWhileAllowing3WayConfigRoundTrip', () => {
    const drifted: DraftNode[] = [
      {
        kind: 'group',
        id: 'eq',
        name: 'Equity',
        relativeWeightPct: 60.02,
        children: [
          {
            kind: 'group',
            id: 'us',
            name: 'US Equity',
            relativeWeightPct: 70.02,
            children: [
              {
                kind: 'leaf',
                id: 'us-large',
                name: 'US Large Cap',
                relativeWeightPct: 50.02,
                holdings: ['VOO'],
              },
              {
                kind: 'leaf',
                id: 'us-small',
                name: 'US Small Cap',
                relativeWeightPct: 50.02,
                holdings: ['VIOV'],
              },
            ],
          },
          {
            kind: 'leaf',
            id: 'intl',
            name: 'International Equity',
            relativeWeightPct: 30.02,
            holdings: ['VXUS'],
          },
        ],
      },
      {
        kind: 'leaf',
        id: 'fi',
        name: 'Fixed Income',
        relativeWeightPct: 40.02,
        holdings: ['BND'],
      },
    ];

    const driftedResult = validateDraftTree(drifted);
    expect(driftedResult.valid).toBe(false);
    expect(
      driftedResult.issues.some((i) => i.levelParentId === null && i.message.includes('100.04%')),
    ).toBe(true);
    expect(
      driftedResult.issues.some((i) => i.levelParentId === 'eq' && i.message.includes('100.04%')),
    ).toBe(true);
    expect(
      driftedResult.issues.some((i) => i.levelParentId === 'us' && i.message.includes('100.04%')),
    ).toBe(true);
    expect(driftedResult.invalidNodeIds.has('eq')).toBe(true);
    expect(driftedResult.invalidNodeIds.has('us')).toBe(true);

    const threeWayDraft = configToDraft(
      {
        cashValue: 1000,
        cashTarget: 0,
        holdings: {},
        assetClasses: [
          {
            name: 'Equity',
            assetClasses: [
              { name: 'Slice A', targetWeight: 0.2, holdings: ['VTI'] },
              { name: 'Slice B', targetWeight: 0.2, holdings: ['VXUS'] },
              { name: 'Slice C', targetWeight: 0.2, holdings: ['VOO'] },
            ],
          },
          { name: 'Bonds', targetWeight: 0.4, holdings: ['BND'] },
        ],
      },
      makeSequentialIdFactory(),
    );
    expect(validateDraftTree(threeWayDraft).valid).toBe(true);
  });

  it('test_allowSell_helpersAndConversionsPreserveAllowSellFlag', () => {
    const initial: DraftNode[] = [
      {
        kind: 'group',
        id: 'eq',
        name: 'Equity',
        relativeWeightPct: 90,
        children: [
          { kind: 'leaf', id: 'us', name: 'US', relativeWeightPct: 70, holdings: ['VTI'] },
          { kind: 'leaf', id: 'intl', name: 'Intl', relativeWeightPct: 30, holdings: ['VXUS'] },
        ],
      },
      { kind: 'leaf', id: 'mm', name: 'Money Market', relativeWeightPct: 10, holdings: ['VUSXX'] },
    ];

    expect(getSubtreeSellSummary(initial, null)).toEqual({ sellableCount: 0, totalLeafCount: 3 });

    const withMmSellable = updateLeafAllowSell(initial, 'mm', true);
    expect(findNodeById(withMmSellable, 'mm')).toMatchObject({ allowSell: true });
    expect(getSubtreeSellSummary(withMmSellable, null)).toEqual({
      sellableCount: 1,
      totalLeafCount: 3,
    });
    expect(updateLeafAllowSell(withMmSellable, 'mm', true)).toBe(withMmSellable);

    const withEqSellable = setSubtreeAllowSell(withMmSellable, 'eq', true);
    expect(getSubtreeSellSummary(withEqSellable, 'eq')).toEqual({
      sellableCount: 2,
      totalLeafCount: 2,
    });

    const clearedEq = setSubtreeAllowSell(withEqSellable, 'eq', false);
    expect(getSubtreeSellSummary(clearedEq, 'eq')).toEqual({
      sellableCount: 0,
      totalLeafCount: 2,
    });
    expect(findNodeById(clearedEq, 'us')).not.toHaveProperty('allowSell');

    const converted = convertLeafToGroup(
      clearedEq,
      'mm',
      'Money Market Core',
      makeSequentialIdFactory(),
    );
    const mmGroup = findNodeById(converted.nodes, 'mm');
    expect(mmGroup?.kind).toBe('group');
    if (mmGroup?.kind === 'group') {
      expect(mmGroup.children[0]).toMatchObject({ allowSell: true });
    }

    const compiled = draftToAssetClasses(converted.nodes);
    const reparsedDraft = configToDraft(
      { cashValue: 0, cashTarget: 0, holdings: {}, assetClasses: compiled },
      makeSequentialIdFactory(),
    );
    expect(getSubtreeSellSummary(reparsedDraft, null)).toEqual({
      sellableCount: 1,
      totalLeafCount: 3,
    });
  });
});
