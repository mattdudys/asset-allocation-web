import { describe, expect, it } from 'vitest';
import { DEMO_PORTFOLIO } from '../demoPortfolio.ts';
import { parsePortfolioYaml, serializePortfolioYaml } from '../yaml.ts';
import golden from './fixtures/golden-parity.json';

describe('YAML import and export', () => {
  it('test_parsePortfolioYaml_loadsReferenceConfigAndTrimsAssetClassName', () => {
    const result = parsePortfolioYaml(golden.yaml);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.cashValue).toBe(2018.49);
    expect(result.config.cashTarget).toBe(2000.0);
    const fixedIncome = result.config.assetClasses.find((c) => c.name === 'Fixed Income');
    expect(fixedIncome && 'assetClasses' in fixedIncome).toBe(true);
    if (fixedIncome && 'assetClasses' in fixedIncome) {
      expect(fixedIncome.assetClasses[0]?.name).toBe('Intermediate-Term Bonds');
    }

    const quotedSpace = parsePortfolioYaml(`
asset_classes:
  - name: "Spaced Name "
    target_weight: 1.0
    holdings: ["VOO"]
`);
    expect(quotedSpace.ok).toBe(true);
    if (!quotedSpace.ok) return;
    expect(quotedSpace.config.assetClasses[0]?.name).toBe('Spaced Name');
    expect(quotedSpace.warnings.some((w) => w.includes('Spaced Name '))).toBe(true);
  });

  it('test_parsePortfolioYaml_preservesNullCashTargetAndDefaultsOmittedValues', () => {
    const yaml = `
holdings:
  VOO: 12.3456789
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VOO", "VTI"]
`;
    const result = parsePortfolioYaml(yaml);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.cashValue).toBe(0);
    expect(result.config.cashTarget).toBe(0);
    expect(result.config.holdings.VOO).toBe(12.345679);

    const nullTarget = parsePortfolioYaml(`
cash_target: null
holdings:
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VOO"]
`);
    expect(nullTarget.ok).toBe(true);
    if (!nullTarget.ok) return;
    expect(nullTarget.config.cashTarget).toBeNull();
    expect(nullTarget.config.holdings).toEqual({});
  });

  it('test_parsePortfolioYaml_dropsOrphanHoldingsWithShareCountWarning', () => {
    const result = parsePortfolioYaml(`
cash_value: 100
cash_target: 0
holdings:
  VOO: 5
  AAPL: 12
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VOO"]
`);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.holdings).toEqual({ VOO: 5 });
    expect(result.warnings.some((w) => w.includes('AAPL') && w.includes('12 shares'))).toBe(true);
  });

  it('test_parsePortfolioYaml_rejectsInvalidStructuresAndDuplicates', () => {
    const ambiguous = parsePortfolioYaml(`
asset_classes:
  - name: Both
    target_weight: 1.0
    holdings: ["VOO"]
    asset_classes:
      - name: Child
        target_weight: 1.0
        holdings: ["VTI"]
`);
    expect(ambiguous.ok).toBe(false);

    const compositeWeight = parsePortfolioYaml(`
asset_classes:
  - name: Group
    target_weight: 1.0
    asset_classes:
      - name: Leaf
        target_weight: 1.0
        holdings: ["VOO"]
`);
    expect(compositeWeight.ok).toBe(false);

    const collision = parsePortfolioYaml(`
holdings:
  voo: 5
  VOO: 3
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VOO"]
`);
    expect(collision.ok).toBe(false);

    const intraLeafDup = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VOO", "VOO"]
`);
    expect(intraLeafDup.ok).toBe(false);

    const nullCash = parsePortfolioYaml(`
cash_value: null
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VOO"]
`);
    expect(nullCash.ok).toBe(false);
  });

  it('test_serializePortfolioYaml_roundTripsAndEmitsEmptyHoldingsMap', () => {
    const yaml = serializePortfolioYaml(DEMO_PORTFOLIO);
    const reparsed = parsePortfolioYaml(yaml);

    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.config).toEqual(DEMO_PORTFOLIO);

    const zeroHeldYaml = serializePortfolioYaml({
      cashValue: 1000,
      cashTarget: null,
      holdings: {},
      assetClasses: [{ name: 'Equity', targetWeight: 1.0, holdings: ['VOO'] }],
    });
    expect(zeroHeldYaml).toContain('holdings: {}');
    expect(zeroHeldYaml).toContain('cash_target: null');
  });

  it('test_parsePortfolioYaml_rejectsDuplicateSiblingNamesButAllowsSameNameAcrossParents', () => {
    const dupSibling = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    target_weight: 0.6
    holdings: ["VTI"]
  - name: equity
    target_weight: 0.4
    holdings: ["VXUS"]
`);
    expect(dupSibling.ok).toBe(false);

    const dupNestedSibling = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    asset_classes:
      - name: Core
        target_weight: 0.5
        holdings: ["VTI"]
      - name: "core "
        target_weight: 0.5
        holdings: ["VXUS"]
`);
    expect(dupNestedSibling.ok).toBe(false);

    const sameAcrossParents = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    asset_classes:
      - name: Core
        target_weight: 0.6
        holdings: ["VTI"]
  - name: Fixed Income
    asset_classes:
      - name: Core
        target_weight: 0.4
        holdings: ["BND"]
`);
    expect(sameAcrossParents.ok).toBe(true);
  });

  it('test_yaml_allowSell_roundTripsOnLeavesOmitsWhenFalseAndRejectsInvalidPlacement', () => {
    const configWithAllowSell = {
      cashValue: 0,
      cashTarget: 0,
      holdings: { VTI: 100, VUSXX: 10_000 },
      assetClasses: [
        { name: 'Equity', targetWeight: 0.9, holdings: ['VTI'] },
        { name: 'Money Market', targetWeight: 0.1, holdings: ['VUSXX'], allowSell: true },
      ],
    };

    const serialized = serializePortfolioYaml(configWithAllowSell);
    expect(serialized).toContain('allow_sell: true');
    // Equity leaf has allowSell omitted so YAML stays clean.
    expect(serialized.match(/allow_sell:/g)).toHaveLength(1);

    const reparsed = parsePortfolioYaml(serialized);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.config).toEqual(configWithAllowSell);

    const explicitFalse = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VTI"]
    allow_sell: false
`);
    expect(explicitFalse.ok).toBe(true);
    if (explicitFalse.ok) {
      expect(explicitFalse.config.assetClasses[0]).not.toHaveProperty('allowSell');
    }

    const nonBool = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    target_weight: 1.0
    holdings: ["VTI"]
    allow_sell: "yes"
`);
    expect(nonBool.ok).toBe(false);

    const onComposite = parsePortfolioYaml(`
asset_classes:
  - name: Equity
    allow_sell: true
    asset_classes:
      - name: US
        target_weight: 1.0
        holdings: ["VTI"]
`);
    expect(onComposite.ok).toBe(false);
  });
});
