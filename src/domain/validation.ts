import { isCompositeConfig, type AssetClassConfig, type PortfolioConfig } from './types.ts';

export const TARGET_WEIGHT_TOLERANCE = 0.001;

export function validatePortfolioConfig(config: PortfolioConfig): string[] {
  const errors: string[] = [];

  if (!Number.isFinite(config.cashValue) || config.cashValue < 0) {
    errors.push('cash_value must be a finite non-negative number.');
  }
  if (
    config.cashTarget !== null &&
    (!Number.isFinite(config.cashTarget) || config.cashTarget < 0)
  ) {
    errors.push('cash_target must be null or a finite non-negative number.');
  }
  if (!Array.isArray(config.assetClasses) || config.assetClasses.length === 0) {
    errors.push('Portfolio must have at least one asset class.');
    return errors;
  }

  const seenTickers = new Set<string>();
  const duplicateTickers = new Set<string>();
  let totalTargetWeight = 0;

  const walk = (nodes: AssetClassConfig[], path: string[]) => {
    for (const node of nodes) {
      const trimmedName = node.name.trim();
      const nextPath = [...path, trimmedName || '(unnamed)'];
      if (!trimmedName) {
        errors.push(`Asset class at ${path.join(' / ') || 'root'} must have a non-empty name.`);
      }

      if (isCompositeConfig(node)) {
        if (!Array.isArray(node.assetClasses) || node.assetClasses.length === 0) {
          errors.push(`Composite asset class "${nextPath.join(' / ')}" must have children.`);
          continue;
        }
        walk(node.assetClasses, nextPath);
      } else {
        if (
          !Number.isFinite(node.targetWeight) ||
          node.targetWeight <= 0 ||
          node.targetWeight > 1
        ) {
          errors.push(
            `Leaf asset class "${nextPath.join(' / ')}" target_weight must be in (0, 1].`,
          );
        } else {
          totalTargetWeight += node.targetWeight;
        }

        if (!Array.isArray(node.holdings) || node.holdings.length === 0) {
          errors.push(`Leaf asset class "${nextPath.join(' / ')}" must list at least one holding.`);
          continue;
        }

        for (const rawTicker of node.holdings) {
          const ticker = rawTicker.trim().toUpperCase();
          if (!ticker) {
            errors.push(`Empty ticker in "${nextPath.join(' / ')}".`);
            continue;
          }
          if (seenTickers.has(ticker)) {
            duplicateTickers.add(ticker);
          } else {
            seenTickers.add(ticker);
          }
        }
      }
    }
  };

  walk(config.assetClasses, []);

  for (const [ticker, shares] of Object.entries(config.holdings)) {
    if (!ticker.trim()) {
      errors.push('holdings contains an empty ticker symbol.');
    }
    if (!Number.isFinite(shares) || shares < 0) {
      errors.push(`Share count for "${ticker}" must be a finite non-negative number.`);
    }
  }

  if (duplicateTickers.size > 0) {
    errors.push(
      `Duplicate ticker(s) in asset_classes: ${Array.from(duplicateTickers).sort().join(', ')}.`,
    );
  }

  if (Math.abs(totalTargetWeight - 1.0) >= TARGET_WEIGHT_TOLERANCE) {
    errors.push(`Sum of target weights must be 1.0, got ${totalTargetWeight.toFixed(4)}.`);
  }

  return errors;
}
