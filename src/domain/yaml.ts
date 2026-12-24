import { isMap, isPair, isScalar, isSeq, parseDocument, stringify } from 'yaml';
import { roundCash, roundShares } from './rounding.ts';
import {
  isCompositeConfig,
  type AssetClassConfig,
  type PortfolioConfig,
  type YamlIssue,
  type YamlParseResult,
} from './types.ts';
import { validatePortfolioConfig } from './validation.ts';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function getAllLeafTickers(nodes: AssetClassConfig[], out: Set<string>): void {
  for (const node of nodes) {
    if (isCompositeConfig(node)) {
      getAllLeafTickers(node.assetClasses, out);
    } else {
      for (const ticker of node.holdings) {
        out.add(ticker);
      }
    }
  }
}

export function parsePortfolioYaml(yamlString: string): YamlParseResult {
  const errors: YamlIssue[] = [];
  const warnings: string[] = [];

  if (!yamlString.trim()) {
    return { ok: false, errors: [{ message: 'YAML input is empty.' }] };
  }

  const doc = parseDocument(yamlString, { uniqueKeys: false });
  if (doc.errors.length > 0) {
    for (const err of doc.errors) {
      const pos = err.linePos?.[0];
      errors.push({
        message: err.message,
        line: pos?.line,
        column: pos?.col,
      });
    }
    return { ok: false, errors };
  }

  const root = doc.contents;
  if (!isMap(root)) {
    return {
      ok: false,
      errors: [{ message: 'YAML root must be a mapping (key/value object).' }],
    };
  }

  // Detect duplicate keys in holdings or case-collisions before calling toJS().
  const rawHoldingsNode = root.get('holdings', true);
  const holdings: Record<string, number> = {};
  const rawHoldingKeys = new Map<string, string>();

  if (
    rawHoldingsNode !== undefined &&
    !(isScalar(rawHoldingsNode) && rawHoldingsNode.value === null)
  ) {
    if (!isMap(rawHoldingsNode)) {
      errors.push({ message: '"holdings" must be a mapping of TICKER: shares.' });
    } else {
      for (const item of rawHoldingsNode.items) {
        if (!isPair(item)) continue;
        const keyNode = item.key;
        const valNode = item.value;
        if (!isScalar(keyNode) || typeof keyNode.value !== 'string') {
          errors.push({ message: 'All keys in "holdings" must be string ticker symbols.' });
          continue;
        }
        const originalKey = keyNode.value;
        const normalizedKey = originalKey.trim().toUpperCase();
        if (!normalizedKey) {
          errors.push({ message: 'Empty ticker key found in "holdings".' });
          continue;
        }
        if (originalKey !== normalizedKey) {
          warnings.push(`Normalized holding ticker "${originalKey}" to "${normalizedKey}".`);
        }
        const prevKey = rawHoldingKeys.get(normalizedKey);
        if (prevKey !== undefined) {
          errors.push({
            message: `Duplicate/colliding ticker in "holdings": "${prevKey}" and "${originalKey}".`,
          });
          continue;
        }
        rawHoldingKeys.set(normalizedKey, originalKey);

        if (!isScalar(valNode) || !isFiniteNumber(valNode.value)) {
          errors.push({
            message: `Share count for "${normalizedKey}" must be a finite number.`,
          });
          continue;
        }
        if (valNode.value < 0) {
          errors.push({
            message: `Share count for "${normalizedKey}" must be non-negative.`,
          });
          continue;
        }
        holdings[normalizedKey] = roundShares(valNode.value);
      }
    }
  }

  const rawObj = doc.toJS() as Record<string, unknown>;

  // cash_value: omitted -> 0.0; explicit null / invalid -> error
  let cashValue = 0;
  if ('cash_value' in rawObj && rawObj.cash_value !== undefined) {
    if (!isFiniteNumber(rawObj.cash_value) || rawObj.cash_value < 0) {
      errors.push({ message: '"cash_value" must be a finite non-negative number.' });
    } else {
      cashValue = roundCash(rawObj.cash_value);
    }
  }

  // cash_target: omitted -> 0.0; explicit null -> null (preserved for Python parity)
  let cashTarget: number | null = 0;
  if ('cash_target' in rawObj && rawObj.cash_target !== undefined) {
    if (rawObj.cash_target === null) {
      cashTarget = null;
    } else if (!isFiniteNumber(rawObj.cash_target) || rawObj.cash_target < 0) {
      errors.push({ message: '"cash_target" must be null or a finite non-negative number.' });
    } else {
      cashTarget = roundCash(rawObj.cash_target);
    }
  }

  const parseAssetClasses = (node: unknown, path: string[]): AssetClassConfig[] => {
    if (!Array.isArray(node) || node.length === 0) {
      errors.push({
        message: `asset_classes at ${path.join(' / ') || 'root'} must be a non-empty list.`,
      });
      return [];
    }
    const result: AssetClassConfig[] = [];
    for (let i = 0; i < node.length; i += 1) {
      const entry = node[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        errors.push({
          message: `Asset class entry #${i + 1} at ${path.join(' / ') || 'root'} must be an object.`,
        });
        continue;
      }
      const record = entry as Record<string, unknown>;
      const rawName = record.name;
      if (typeof rawName !== 'string' || !rawName.trim()) {
        errors.push({
          message: `Asset class entry #${i + 1} at ${path.join(' / ') || 'root'} must have a non-empty string "name".`,
        });
        continue;
      }
      const name = rawName.trim();
      if (rawName !== name) {
        warnings.push(`Trimmed whitespace from asset class name "${rawName}".`);
      }

      const hasChildren = 'asset_classes' in record;
      const hasHoldings = 'holdings' in record;
      const hasWeight = 'target_weight' in record;

      if (hasChildren && hasHoldings) {
        errors.push({
          message: `Asset class "${name}" cannot have both "asset_classes" and "holdings".`,
        });
        continue;
      }
      if (!hasChildren && !hasHoldings) {
        errors.push({
          message: `Asset class "${name}" must have either "asset_classes" or "holdings".`,
        });
        continue;
      }

      if (hasChildren) {
        if (hasWeight) {
          errors.push({
            message: `Composite asset class "${name}" cannot specify "target_weight" (computed from children).`,
          });
          continue;
        }
        if ('allow_sell' in record) {
          errors.push({
            message: `Composite asset class "${name}" cannot specify "allow_sell" (set on leaf asset classes).`,
          });
          continue;
        }
        result.push({
          name,
          assetClasses: parseAssetClasses(record.asset_classes, [...path, name]),
        });
      } else {
        let allowSell = false;
        if ('allow_sell' in record && record.allow_sell !== undefined) {
          if (typeof record.allow_sell !== 'boolean') {
            errors.push({
              message: `Leaf asset class "${name}" "allow_sell" must be a boolean.`,
            });
            continue;
          }
          allowSell = record.allow_sell;
        }
        const rawWeight = record.target_weight;
        if (!isFiniteNumber(rawWeight)) {
          errors.push({
            message: `Leaf asset class "${name}" must have a finite numeric "target_weight".`,
          });
          continue;
        }
        const rawTickers = record.holdings;
        if (!Array.isArray(rawTickers) || rawTickers.length === 0) {
          errors.push({
            message: `Leaf asset class "${name}" must have a non-empty "holdings" ticker list.`,
          });
          continue;
        }
        const tickers: string[] = [];
        for (const t of rawTickers) {
          if (typeof t !== 'string' || !t.trim()) {
            errors.push({
              message: `Leaf asset class "${name}" contains an invalid ticker symbol.`,
            });
            continue;
          }
          const normalized = t.trim().toUpperCase();
          if (t !== normalized) {
            warnings.push(`Normalized ticker "${t}" to "${normalized}" in "${name}".`);
          }
          tickers.push(normalized);
        }
        result.push({
          name,
          targetWeight: rawWeight,
          holdings: tickers,
          ...(allowSell ? { allowSell: true } : {}),
        });
      }
    }
    return result;
  };

  // Validate top-level asset_classes node exists as sequence
  const rawAssetClassesNode = root.get('asset_classes', true);
  if (!isSeq(rawAssetClassesNode)) {
    errors.push({ message: '"asset_classes" must be a non-empty list.' });
    return { ok: false, errors };
  }

  const assetClasses = parseAssetClasses(rawObj.asset_classes, []);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Drop orphan tickers in holdings not referenced by any leaf, with explicit warning.
  const referencedTickers = new Set<string>();
  getAllLeafTickers(assetClasses, referencedTickers);

  const cleanHoldings: Record<string, number> = {};
  for (const [ticker, shares] of Object.entries(holdings)) {
    if (referencedTickers.has(ticker)) {
      cleanHoldings[ticker] = shares;
    } else {
      warnings.push(
        `Orphan holding "${ticker}" (${shares} shares) is not in any asset class and will be dropped.`,
      );
    }
  }

  const config: PortfolioConfig = {
    cashValue,
    cashTarget,
    holdings: cleanHoldings,
    assetClasses,
  };

  const validationErrors = validatePortfolioConfig(config);
  if (validationErrors.length > 0) {
    return {
      ok: false,
      errors: validationErrors.map((message) => ({ message })),
    };
  }

  return { ok: true, config, warnings };
}

interface SerializedLeaf {
  name: string;
  target_weight: number;
  holdings: string[];
  allow_sell?: boolean;
}

interface SerializedComposite {
  name: string;
  asset_classes: Array<SerializedLeaf | SerializedComposite>;
}

function serializeNodes(nodes: AssetClassConfig[]): Array<SerializedLeaf | SerializedComposite> {
  return nodes.map((node) => {
    if (isCompositeConfig(node)) {
      return {
        name: node.name,
        asset_classes: serializeNodes(node.assetClasses),
      };
    }
    return {
      name: node.name,
      target_weight: node.targetWeight,
      holdings: [...node.holdings],
      ...(node.allowSell ? { allow_sell: true } : {}),
    };
  });
}

export function serializePortfolioYaml(config: PortfolioConfig): string {
  const orderedTickers = new Set<string>();
  getAllLeafTickers(config.assetClasses, orderedTickers);

  const holdingsOut: Record<string, number> = {};
  for (const ticker of orderedTickers) {
    const shares = roundShares(config.holdings[ticker] ?? 0);
    if (shares > 0) {
      holdingsOut[ticker] = shares;
    }
  }

  // Always emit `holdings: {}` when empty so Python PortfolioLoader (`data["holdings"]`) succeeds.
  const payload = {
    cash_value: roundCash(config.cashValue),
    cash_target: config.cashTarget === null ? null : roundCash(config.cashTarget),
    holdings: holdingsOut,
    asset_classes: serializeNodes(config.assetClasses),
  };

  return stringify(payload, { lineWidth: 0 });
}
