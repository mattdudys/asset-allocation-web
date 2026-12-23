# `asset-allocation-web` Design Specification

| Field | Value |
| :--- | :--- |
| **Status** | Approved |
| **Date** | 2026-12-19 |
| **Author** | Matt Dudys |
| **Target Repository** | `mattdudys/asset-allocation-web` (`~/asset-allocation-web`) |
| **Reference Library** | `mattdudys/asset-allocation` (`~/asset-allocation`) |
| **Target Platform** | 100% static GitHub Pages · Mobile-first iOS PWA (`390×844` baseline) |
| **Related Docs** | [SITEMAP.md](./SITEMAP.md) · [Goldfish Review Report](./2026-12-19-asset-allocation-web-spec-review.md) |

---

## 1. Executive Summary

`asset-allocation-web` is a mobile-first, installable iOS Progressive Web App (PWA) hosted on GitHub Pages that replaces the manual Google Colab workflow for executing ongoing, accumulation-phase contributions using the hierarchical **lazy-rebalancing** engine (directing new contributions to underweight asset classes without selling) in `mattdudys/asset-allocation`.

### 1.1 Problem Statement (Colab Friction)

Every contribution cycle in the existing Colab workflow requires:

1. Manually editing Python text cells to set cash and double-check whether share counts from the last session were updated.
2. Reconciling holdings against the brokerage app by hand to avoid drift.
3. Executing the notebook and mentally tracking which tickers have already been purchased while switching back and forth with the brokerage app on a phone.
4. Waiting for orders to fill and then manually transcribing new share counts back into the notebook text cell.

### 1.2 Goals

1. **Zero-backend static hosting:** Deploy exclusively to GitHub Pages (`https://mattdudys.github.io/asset-allocation-web/`) with zero server infrastructure or proxy workers.
2. **Accumulation-phase buy-only workflow:** Implement exact mathematical parity with `Portfolio.invest_excess_cash()` in `~/asset-allocation/src/asset_allocation/` (hierarchical fractional-deviation selection, whole-share buying of each leaf's preferred ticker `holdings[0]`, and **Swedroe 5/25** tolerance bands for display).
3. **1-tap Guided Buying persisted across iOS app switching:** Lock in the computed buy plan ordered largest dollar amount first, step through one ticker at a time, and update share counts, saved cash, and history with a single tap (no fill-price entry required).
4. **Local-only privacy & portability:** Persist all portfolio state, quotes, active session, history, and API keys solely in `localStorage`. Support bidirectional YAML import/export compatible with `PortfolioLoader` (the Python YAML configuration loader in `mattdudys/asset-allocation`) for onboarding from Colab and manual backups.
5. **Pluggable CORS-verified live quotes + manual price overrides + local agent testability:** Use Finnhub via a CORS simple `GET` (`?token=` query param only) for ETF quotes while fetching only required tickers, allow manual price overrides as a safety net, and ship a deterministic `MockQuoteProvider` + ETF-only Demo Portfolio so `npm run dev` can be tested end-to-end without API keys or open markets.
6. **Standalone verification:** Provide a standalone Vitest unit test suite following the **DAMP** (*Descriptive And Meaningful Phrases*) over **DRY** (*Don't Repeat Yourself*) guidelines in `mattdudys/asset-allocation`'s `CLAUDE.md`, including a committed frozen golden parity fixture cross-checked against Python.

### 1.3 Non-Goals (v1)

- **No selling, divesting, or full sell+buy rebalancing:** Only `invest_excess_cash` is implemented in v1.
- **No backend server or Cloudflare Worker proxy:** All requests go directly from the browser to the user-configured quote API.
- **No multi-device cloud sync or authentication:** Phone-only single-device storage; YAML export/import covers manual backups and migration.
- **No fill-price tracking, cost-basis, or tax-lot ledger:** The brokerage is the source of truth for execution prices and tax lots; the user maintains a $1,000–$5,000 cash buffer that absorbs minor price drift.
- **No fractional-share buying:** Buy orders are whole shares only (`1` share per algorithm iteration), though existing holdings may carry fractional share counts (e.g., from **DRIP**, *Dividend Reinvestment Plans*).

---

## 2. Architecture, Technology Stack & Deployment

### 2.1 Stack Choices

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| Build Tool | **Vite 6** | Fast HMR (`npm run dev`), clean subpath `base` handling for GitHub Pages, zero runtime overhead. |
| UI Framework | **React 19** + **TypeScript (strict)** | Well-typed domain/UI boundary, predictable pure reducer state for Guided Buying. |
| Styling | **Tailwind CSS v4** (`@tailwindcss/vite`) | Compact bundle, native dark-mode tokens, rapid mobile utility styling. |
| YAML Parser | **`yaml` (`eemeli/yaml`)** | Spec-compliant YAML 1.2 parser/serializer with line/column error locations and deterministic output. |
| Icons | **`lucide-react`** | Tree-shakeable crisp SVG icons for bottom nav and inline actions. |
| PWA | **`vite-plugin-pwa`** (Workbox `generateSW`, `registerType: 'prompt'`) | Offline-capable shell and iOS Home Screen installability without mid-session forced reloads. |
| Unit Tests | **Vitest** | Native Vite/TS integration, fast execution, `node` default env with `jsdom` opt-in for storage tests. |
| Lint / Format | **ESLint** (flat config) + **Prettier** | Enforced in CI alongside `tsc --noEmit`. |
| Routing | **None (React state tabs)** | 4 bottom-nav tabs managed in app state; eliminates GitHub Pages SPA 404 redirect hacks. |

### 2.2 Repository Directory Structure

```text
asset-allocation-web/
├── .github/
│   └── workflows/
│       └── deploy.yml              # verify (PR + main) + deploy (main only)
├── docs/
│   └── designs/
│       ├── SITEMAP.md
│       ├── 2026-12-19-asset-allocation-web-spec.md
│       └── 2026-12-19-asset-allocation-web-spec-review.md
├── public/
│   ├── apple-touch-icon.png        # 180x180 iOS Home Screen icon
│   ├── pwa-192x192.png             # Manifest icon
│   ├── pwa-512x512.png             # Manifest icon
│   └── pwa-maskable-512x512.png    # Maskable icon (centered artwork inside 80% safe zone)
├── src/
│   ├── domain/                     # Pure TS core (no React, no DOM, no network)
│   │   ├── types.ts                # Canonical shared config, snapshot, plan & parser types
│   │   ├── rounding.ts             # roundShares (6 dp), roundCash (2 dp)
│   │   ├── parseNumeric.ts         # Strict currency/decimal paste parser
│   │   ├── holding.ts              # Holding class (buy-only, price > 0)
│   │   ├── assetClass.ts           # AssetClass, CompositeAssetClass, LeafAssetClass
│   │   ├── portfolio.ts            # Portfolio, buildPortfolio, investExcessCash, computeBuyPlan
│   │   ├── snapshot.ts             # Recursive tree snapshot builder
│   │   ├── validation.ts           # Shared config/portfolio validator (YAML, Structure, Storage)
│   │   ├── yaml.ts                 # parsePortfolioYaml, serializePortfolioYaml
│   │   ├── requiredTickers.ts      # getRequiredTickers(config)
│   │   ├── demoPortfolio.ts        # Synthetic demo portfolio (modeled on data/portfolio_config.yaml)
│   │   └── __tests__/              # DAMP-over-DRY Vitest suites + fixtures/golden-parity.json
│   ├── quotes/
│   │   ├── types.ts                # Quote, QuoteError, QuoteProvider, QuoteFetchResult
│   │   ├── finnhubProvider.ts      # Default live CORS-safe provider (?token= only)
│   │   ├── mockProvider.ts         # Deterministic local/agent test provider
│   │   ├── resolvePrices.ts        # manualPrices[t] ?? quotes[t] precedence & staleness
│   │   └── __tests__/
│   ├── state/
│   │   ├── schema.ts               # AppStateV1, BuyingSession, SessionStep, TradeLogEntry, AppSettings
│   │   ├── ids.ts                  # crypto.randomUUID() + non-secure HTTP LAN fallback
│   │   ├── storage.ts              # localStorage load/save/validate (no hidden backup key)
│   │   ├── reducer.ts              # Pure reducer for all portfolio, session, undo & settings actions
│   │   ├── useAppState.ts          # React Context + sync localStorage write in dispatch wrapper
│   │   └── __tests__/
│   ├── components/
│   │   ├── BottomNav.tsx
│   │   ├── BandBar.tsx             # Visual 5/25 tolerance band bar with aria-label
│   │   ├── PriceOverrideSheet.tsx  # Bottom sheet for manual price / NAV override
│   │   ├── YamlImportPanel.tsx     # Shared paste/upload + validate/preview component
│   │   ├── StorageBanner.tsx       # QuotaExceededError / storage unavailable banner
│   │   ├── UpdatePromptToast.tsx   # Deferred SW update prompt (suppressed during active session)
│   │   └── ConfirmDialog.tsx
│   ├── views/
│   │   ├── OnboardingView.tsx      # YamlImportPanel or 1-tap Demo Portfolio
│   │   ├── InvestView.tsx          # Cash input, quote refresh, plan preview
│   │   ├── GuidedBuyingView.tsx    # Locked 1-ticker-at-a-time execution mode
│   │   ├── PortfolioView.tsx       # Hierarchical actual vs target + 5/25 bands
│   │   ├── HoldingsView.tsx        # Segmented: Holdings | YAML (v1 Option B)
│   │   └── HistoryView.tsx         # Segmented: History (read-only) | Settings
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css                   # Tailwind v4 imports + safe-area helpers
├── index.html                      # iOS PWA meta tags, CSP, referrer, %BASE_URL% icon
├── vite.config.ts                  # Conditional base path + VitePWA config
├── vitest.config.ts                # Test config (node default env)
├── tsconfig.json                   # strict: true, noUncheckedIndexedAccess: true
└── package.json
```

### 2.3 System Data Flow

```mermaid
flowchart TD
    LS["localStorage (asset_allocation_web:v1)"] --> State["AppStateV1"]
    YAML["YAML Import (PortfolioLoader format)"] --> Parser["src/domain/yaml.ts"]
    Parser --> State
    State -->|"state.portfolio"| Req["getRequiredTickers(config)"]
    State -->|"state.manualPrices"| Req
    Req --> QP["QuoteProvider (Finnhub / Mock)"]
    QP --> Quotes["state.quotes (merged per ticker)"]
    Manual["state.manualPrices (with updatedAt)"] --> Resolve["resolveEffectivePrices()"]
    Quotes --> Resolve
    State -->|"state.portfolio"| Engine["computeBuyPlan() (ephemeral Portfolio)"]
    Resolve --> Engine
    Engine --> Plan["BuyPlan (before/after + GroupedBuyOrder[])"]
    Plan -->|"START_SESSION"| Session["state.activeSession (locked steps)"]
    Session -->|"1-tap MARK_BOUGHT"| Dispatch["useAppState dispatch wrapper"]
    Dispatch -->|"Pure reducer"| State
    Dispatch -->|"Sync write"| LS
```

### 2.4 Build, PWA Manifest & CI/CD Configuration

#### `vite.config.ts` & PWA Manifest
```ts
const base = mode === 'production' ? '/asset-allocation-web/' : '/';
```
- **Dev server (`npm run dev`):** serves at `http://localhost:5173/`.
- **Production build (`npm run build`):** serves at `https://mattdudys.github.io/asset-allocation-web/`.
- **`VitePWA` configuration:**
  - `registerType: 'prompt'` (shows a subtle "New version available — Reload" toast via `UpdatePromptToast.tsx`; suppressed while `activeSession !== null` so an update never disrupts Guided Buying).
  - `includeAssets: ['apple-touch-icon.png']`.
  - `manifest`:
    - `name: 'Asset Allocation'`
    - `short_name: 'Alloc'`
    - `display: 'standalone'`
    - `orientation: 'portrait'`
    - `start_url: base`
    - `scope: base`
    - `theme_color: '#0f172a'` (slate-900; matched with media-query `<meta name="theme-color">` in `index.html`)
    - `background_color: '#ffffff'`
    - `icons`: relative `src` paths `'pwa-192x192.png'`, `'pwa-512x512.png'`, and `'pwa-maskable-512x512.png'` (`purpose: 'maskable'`). All 4 PNG files are checked into `public/`.

#### `package.json` Scripts
- `dev`: `vite`
- `build`: `vite build`
- `preview`: `vite preview`
- `typecheck`: `tsc --noEmit`
- `lint`: `eslint .`
- `format:check`: `prettier --check .`
- `test`: `vitest run`

#### `.github/workflows/deploy.yml`
Split into two jobs:
1. **`verify`** (runs on `push` to `main`, `pull_request` to `main`, and `workflow_dispatch`):
   - `actions/checkout@v4`
   - `actions/setup-node@v4` (Node `22`, `cache: 'npm'`)
   - `npm ci`
   - `npm run typecheck`
   - `npm run lint`
   - `npm run format:check`
   - `npm test`
   - **Personal-YAML guard:** shell check asserting the only `.yaml`/`.yml` files in the repo outside `.github/` live under `src/domain/__tests__/fixtures/`.
   - `npm run build`
   - **Asset-path smoke check:** verify `dist/index.html` and `dist/manifest.webmanifest` contain `/asset-allocation-web/` asset URLs without double-prefixing (`/asset-allocation-web/asset-allocation-web/`).
2. **`deploy`** (`needs: verify`, runs only on `push` to `main` or `workflow_dispatch`):
   - `permissions: { contents: read, pages: write, id-token: write }`
   - `concurrency: { group: 'pages', cancel-in-progress: false }`
   - `environment: { name: 'github-pages', url: '${{ steps.deployment.outputs.page_url }}' }`
   - `actions/configure-pages@v5`
   - `actions/upload-pages-artifact@v3` (`path: dist`)
   - `actions/deploy-pages@v4`

---

## 3. Core Domain Engine Specification (Exact Parity with `~/asset-allocation`)

All modules under `src/domain/` are pure TypeScript with zero React, DOM, or `fetch` dependencies.

### 3.1 Domain Concepts Glossary

| Term | Definition & Intuition |
| :--- | :--- |
| **`cashTarget`** | The cash reserve buffer you want to keep uninvested (e.g., `$2,000`). `null` means no reserve (invest all cash); mathematically identical to `0.0` for buying, preserved as `null` for Python/YAML round-trip fidelity. |
| **`excessCash`** | Cash available to invest: `cashTarget === null ? cashValue : Math.max(0, cashValue - cashTarget)`. |
| **`investibleValue`** | Total invested holdings plus `excessCash` (`investments.value + excessCash`). Excluding `cashTarget` ensures weights are measured over assets meant to be invested, not your reserve buffer. *(Note: Python's `portfolio.py`/`snapshot.py` spell it `investible_value`; `asset_class.py` spells the parameter `investable_value`. TypeScript normalizes to `investibleValue` everywhere.)* |
| **`fractionalDeviation`** | Relative distance from target weight: `(actualWeight / targetWeight) - 1`. Negative means below target (e.g., `-0.25` = 25% below target); positive means above target. Using *relative* deviation ensures small asset classes are prioritized fairly alongside large ones. |
| **Swedroe 5/25 Band** | Larry Swedroe's rebalance tolerance rule: an asset class is out of balance when its actual weight deviates by more than the **smaller of** `5%` absolute (`0.05`) or `25%` relative (`targetWeight * 0.25`). **Important:** In both Python and TypeScript, 5/25 bands are **display/status indicators** in snapshots and `PortfolioView`—they do **not** gate or filter purchases inside `investExcessCash()`. |
| **Preference-Ordered Holdings** | A leaf asset class lists tickers in priority order (`["VOO", "FNILX"]`). Secondary tickers (`[1]`, `[2]`, …) represent legacy, tax-locked, or substitute positions whose value still counts toward the asset class weight—but buy-only mode **only ever purchases `holdings[0]`**. |

### 3.2 Python Reference Mapping

| TypeScript Module | Reference Path (`mattdudys/asset-allocation`) | Parity vs. TS-Only Differences |
| :--- | :--- | :--- |
| `src/domain/holding.ts` | `src/asset_allocation/holding.py` (L12–87) | **Parity:** `shares >= 0`, finite checks, `price > 0`, `budget < price`, raw `shares += 1`. **TS-only:** `ticker` trimmed/uppercased/non-empty; `bid`/`ask` and `sell()` omitted (v1 buy-only uses single `price`). |
| `src/domain/assetClass.ts` | `src/asset_allocation/asset_class.py` (L13–258) | **Parity:** `actualWeight`, `fractionalDeviation`, 5/25 `rebalanceBand`, `min`/`maxTargetWeight`, `<`/`>` band bounds, `LeafAssetClass` `(0.0, 1.0]` & `children[0].buy` only, `CompositeAssetClass` stable sort ascending. (`sell`/`sell_overweight` omitted.) |
| `src/domain/portfolio.ts` | `src/asset_allocation/portfolio.py` (L10–74, L111–119) | **Parity:** `abs(targetWeight - 1.0) < 0.001`, `excessCash`, `investibleValue`, `investExcessCash` loop, `holding(ticker)`. **TS-only:** rejects duplicate tickers (Python overwrites dict silently), rejects negative/non-finite `cashValue`/`cashTarget`, iteration cap in `computeBuyPlan()`. |
| `src/domain/snapshot.ts` | `src/asset_allocation/snapshot.py` (L14–105) | **Parity:** identical numerical fields. **TS-only:** direct recursive tree snapshot (replaces `Visitor` indirection) adding `path`, `depth`, `parentName`, `isComposite`, `rebalanceBand`, `minTargetWeight`, `maxTargetWeight`, `price`, `isPrimaryBuyTarget`. |
| `src/domain/types.ts` | `src/asset_allocation/transaction.py` (L9–22) | **Parity:** `BuyTransaction` fields (omits `type` since v1 is always `'BUY'` and `amount` since 1 share `=== price`). Single source of truth for config, plan, snapshot, and parser types. |
| `src/domain/yaml.ts` | `src/asset_allocation/portfolio_loader.py` (L11–92) | **Parity:** identical YAML schema & defaults. **TS-only:** stricter validation table (§4.2) and deterministic export. |
| *(TS-only helpers)* | — | `rounding.ts`, `parseNumeric.ts`, `validation.ts`, `requiredTickers.ts`, `demoPortfolio.ts`. |

### 3.3 Canonical TypeScript Interfaces (`src/domain/types.ts`)

```ts
export interface AssetClassLeafConfig {
  name: string;
  targetWeight: number;        // finite, strictly in (0, 1]
  holdings: string[];          // non-empty, uppercase, preference order ([0] is bought)
}

export interface AssetClassCompositeConfig {
  name: string;
  assetClasses: AssetClassConfig[]; // non-empty
}

export type AssetClassConfig = AssetClassLeafConfig | AssetClassCompositeConfig;

export interface PortfolioConfig {
  cashValue: number;           // finite, >= 0
  cashTarget: number | null;   // finite >= 0, or null (no reserve)
  holdings: Record<string, number>; // uppercase ticker -> finite shares >= 0
  assetClasses: AssetClassConfig[]; // non-empty
}

export interface BuyTransaction {
  readonly ticker: string;
  readonly shares: 1;
  readonly price: number;      // positive finite USD price
}

export interface GroupedBuyOrder {
  readonly ticker: string;
  readonly leafAssetClassName: string;
  readonly assetClassPath: string[]; // e.g. ["Equity", "US Equity", "US Large Cap Blend"]
  readonly shares: number;           // whole integer >= 1
  readonly unitPrice: number;
  readonly estimatedAmount: number;  // roundCash(shares * unitPrice)
  readonly currentShares: number;
  readonly targetSharesAfter: number; // roundShares(currentShares + shares)
}

export interface AssetClassSnapshot {
  readonly path: string[];           // unique key: path.join(' / ')
  readonly name: string;
  readonly parentName: string | null;
  readonly depth: number;            // 0 for "Total"
  readonly isComposite: boolean;
  readonly value: number;
  readonly targetWeight: number;
  readonly actualWeight: number;
  readonly fractionalDeviation: number;
  readonly rebalanceBand: number;
  readonly minTargetWeight: number;
  readonly maxTargetWeight: number;
  readonly underweight: boolean;
  readonly overweight: boolean;
  readonly children: AssetClassSnapshot[];
  readonly holdings: HoldingSnapshot[]; // non-empty only on leaves
}

export interface HoldingSnapshot {
  readonly ticker: string;
  readonly shares: number;
  readonly price: number | null;     // null only for unheld secondary tickers
  readonly value: number;            // 0 when shares === 0
  readonly parentName: string;
  readonly parentPath: string[];
  readonly depth: number;
  readonly isPrimaryBuyTarget: boolean; // true for leaf.holdings[0]
}

export interface PortfolioSnapshot {
  readonly cash: number;
  readonly cashTarget: number | null;
  readonly value: number;
  readonly investibleValue: number;
  readonly excessCash: number;
  readonly root: AssetClassSnapshot; // "Total" composite node
}

export type BuyPlanResult =
  | { ok: true; plan: BuyPlan }
  | {
      ok: false;
      reason: 'ZERO_INVESTIBLE_VALUE' | 'MISSING_PRICES' | 'ITERATION_CAP_EXCEEDED';
      message: string;
      missingTickers?: string[];
      offendingTicker?: string;
    };

export interface BuyPlan {
  readonly startingCash: number;
  readonly cashTarget: number | null;
  readonly startingExcessCash: number;
  readonly totalEstimatedSpend: number; // roundCash(sum of order.estimatedAmount)
  readonly remainingCash: number;       // roundCash(max(0, startingCash - totalEstimatedSpend))
  readonly remainingExcessCash: number; // cashTarget === null ? remainingCash : roundCash(max(0, remainingCash - cashTarget))
  readonly orders: GroupedBuyOrder[];   // sorted: estimatedAmount DESC, ticker ASC
  readonly beforeSnapshot: PortfolioSnapshot;
  readonly afterSnapshot: PortfolioSnapshot;
}

export interface YamlIssue {
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export type YamlParseResult =
  | { ok: true; config: PortfolioConfig; warnings: string[] }
  | { ok: false; errors: YamlIssue[] };
```

### 3.4 Rounding & Strict Numeric Parsing

- **`src/domain/rounding.ts`:**
  - `roundShares(value: number): number` — `Math.round(value * 1e6) / 1e6` (6 decimal places, e.g., `12.345678`; normalizes `-0` to `0`).
  - `roundCash(value: number): number` — `Math.round(value * 100) / 100` (2 decimal places; normalizes `-0` to `0`).
  - *(Note: We intentionally do **not** use `+ Number.EPSILON`, which is a silent no-op for `value >= 2`.)*
  - **Loop precision parity:** `Holding.buy()` performs raw `this.shares += 1` (matching Python `holding.py:80`), and `Portfolio.investExcessCash()` keeps full double precision for cash subtraction during the loop. `roundShares` and `roundCash` are applied only at UI/YAML input, `BuyPlan` output formatting, and reducer persistence boundaries.
- **`src/domain/parseNumeric.ts`:**
  - Brokerage apps copy formatted values like `"$3,500.00"` (naive `parseFloat("3,500.00")` silently returns **`3`**).
  - `parseNonNegativeDecimal(raw: string): number | null` strips surrounding whitespace, an optional leading `$`, and validates/removes valid comma grouping (`^\d{1,3}(,\d{3})*(\.\d+)?$` or `^\d+(\.\d+)?$`), returning `null` for negative values, `NaN`, `Infinity`, empty strings, or trailing junk (`"100abc"`).

### 3.5 Domain Classes & Algorithm (`src/domain/`)

#### `Holding` (`src/domain/holding.ts`)
- Constructor validates: `ticker.trim().length > 0` (uppercased), `Number.isFinite(shares) && shares >= 0`, `Number.isFinite(price) && price > 0`.
- **Unheld secondary ticker handling:** When building the domain `Portfolio` from `PortfolioConfig` + `effectivePrices`, unheld secondary holdings (`shares === 0` and not `leaf.holdings[0]`) are excluded from the `Portfolio` node construction so `Holding.price` remains strictly positive (matching Python `holding.py:33-34`). The recursive snapshot re-attaches them from `PortfolioConfig` with `price: null, value: 0, isPrimaryBuyTarget: false` so `PortfolioView` and `HoldingsView` always display the complete YAML hierarchy.
- `buy(budget)`: if `budget < this.price`, returns `null`; else `this.shares += 1` and returns `{ ticker: this.ticker, shares: 1, price: this.price }`.

#### `AssetClass`, `CompositeAssetClass`, `LeafAssetClass` (`src/domain/assetClass.ts`)
- Shared math on `AssetClass`:
  - `value`: sum of `child.value`.
  - `actualWeight(investibleValue)`: throws if `investibleValue <= 0`; returns `this.value / investibleValue`.
  - `fractionalDeviation(investibleValue)`: throws if `investibleValue <= 0`; returns `(this.actualWeight(investibleValue) / this.targetWeight) - 1`.
  - `rebalanceBand`: `Math.min(0.05, this.targetWeight * 0.25)`.
  - `minTargetWeight`: `this.targetWeight - this.rebalanceBand`.
  - `maxTargetWeight`: `this.targetWeight + this.rebalanceBand`.
  - `underweight(investibleValue)`: `this.actualWeight(investibleValue) < this.minTargetWeight` (inclusive bounds are In Band).
  - `overweight(investibleValue)`: `this.actualWeight(investibleValue) > this.maxTargetWeight`.
- `LeafAssetClass`: validates `Number.isFinite(targetWeight) && targetWeight > 0 && targetWeight <= 1` and `children.length >= 1`. `buy(budget, _investibleValue)` only attempts `const first = this.children[0]; if (!first) return null; return first.buy(budget);` (never falls back to `children[1]`, matching `asset_class.py:258`).
- `CompositeAssetClass`: validates `children.length >= 1`. `targetWeight` = sum of children's `targetWeight`. `buy(budget, investibleValue)` shallow-copies `children`, stably sorts ascending by `fractionalDeviation(investibleValue)` (ES2019+ `Array.prototype.sort` matches Python's built-in stable sort, preserving YAML order on ties), and returns the first non-null `child.buy(...)`, else `null`.

#### `Portfolio` & `computeBuyPlan` (`src/domain/portfolio.ts`)
- `Portfolio` wraps top-level `children` in `new CompositeAssetClass('Total', children)`.
- Validates `children.length >= 1`, `Math.abs(this.investments.targetWeight - 1.0) < 0.001` (exact parity with `portfolio.py:35`), no duplicate tickers across the entire tree (TS-only), `Number.isFinite(cashValue) && cashValue >= 0` (TS-only), and `cashTarget === null || (Number.isFinite(cashTarget) && cashTarget >= 0)` (TS-only).
- `holding(ticker)` returns the `Holding` for `ticker` or `undefined`.
- `excessCash = this.cashTarget === null ? this.cashValue : Math.max(0, this.cashValue - this.cashTarget)`.
- `investibleValue = this.investments.value + this.excessCash`.
- `investExcessCash(maxIterations = 10_000)`:
  - Loops while `this.excessCash > 0`:
    - If `transactions.length >= maxIterations`, throws `IterationCapError` identifying the ticker being repeatedly bought (prevents freezing mobile Safari if a price override is mistyped as `$0.0001`).
    - Calls `this.investments.buy(this.excessCash, this.investibleValue)`. If `null`, breaks.
    - Updates `this.cashValue = Math.max(0, this.cashValue - tx.price)` (prevents negative float residual like `-1e-13`).
    - Appends `tx`.
- **`computeBuyPlan(config, effectivePrices): BuyPlanResult`:**
  1. Checks `getRequiredTickers(config)` against `effectivePrices`; if any lack a positive finite price, returns `{ ok: false, reason: 'MISSING_PRICES', missingTickers, message }`.
  2. Constructs an ephemeral `Portfolio` (never mutates React state).
  3. Checks `portfolio.investibleValue <= 0`; if so, returns `{ ok: false, reason: 'ZERO_INVESTIBLE_VALUE', message }` without calling `snapshot()` (avoids Python `asset_class.py:48-49` throw).
  4. Captures `beforeSnapshot`, runs `investExcessCash(10_000)` (catching `IterationCapError` → `ITERATION_CAP_EXCEEDED`), captures `afterSnapshot`.
  5. Groups transactions by `ticker`, computes `estimatedAmount = roundCash(shares * unitPrice)`, `targetSharesAfter = roundShares(currentShares + shares)`.
  6. Sorts `orders` by **`estimatedAmount` descending**, breaking ties by **`ticker` ascending**.
  7. Reconciles totals directly from rounded order amounts so UI sums always add up to the penny:
     - `totalEstimatedSpend = roundCash(orders.reduce((s, o) => s + o.estimatedAmount, 0))`
     - `remainingCash = roundCash(Math.max(0, startingCash - totalEstimatedSpend))`
     - `remainingExcessCash = cashTarget === null ? remainingCash : roundCash(Math.max(0, remainingCash - cashTarget))`

### 3.6 Required Tickers Filter (`src/domain/requiredTickers.ts`)

Buy-only mode only ever purchases `leaf.holdings[0]` and only needs prices of held tickers (`shares > 0`) to calculate portfolio value:

```ts
export function getRequiredTickers(config: PortfolioConfig): string[] {
  const required = new Set<string>();
  const walk = (nodes: AssetClassConfig[]) => {
    for (const node of nodes) {
      if ('assetClasses' in node) {
        walk(node.assetClasses);
      } else {
        const primary = node.holdings[0];
        if (primary) required.add(primary.toUpperCase());
        for (const ticker of node.holdings) {
          const normalized = ticker.toUpperCase();
          if ((config.holdings[normalized] ?? 0) > 0) {
            required.add(normalized);
          }
        }
      }
    }
  };
  walk(config.assetClasses);
  return Array.from(required).sort();
}
```

- **Demo Portfolio count (`data/portfolio_config.yaml` hierarchy):** **12** referenced tickers (`8` held, `4` unheld secondary: `FISVX`, `EFV`, `FNDC`, `BND`) → **8** required quotes (all 7 `holdings[0]` tickers plus held secondary `FNILX`).
- **Separate hypothetical example:** A 17-ticker portfolio with 4 unheld secondary tickers fetches only **13** quotes (saving ~24% of API calls and avoiding errors on unheld secondary tickers).

---

## 4. YAML Import/Export Specification (`PortfolioLoader` Compatibility)

### 4.1 Compatible Schema & `snake_case` ↔ `camelCase` Mapping

| YAML Key | TypeScript Property | Notes |
| :--- | :--- | :--- |
| `cash_value` | `cashValue` | Finite number `>= 0`. |
| `cash_target` | `cashTarget` | Finite number `>= 0` or `null`. |
| `holdings` | `holdings` | Map of `TICKER: shares`. |
| `asset_classes` | `assetClasses` | Recursive array of composite or leaf nodes. |
| `target_weight` | `targetWeight` | Leaf nodes only; finite number in `(0, 1]`. |

Synthetic ETF-only demo configuration (modeled on public `~/asset-allocation/data/portfolio_config.yaml`, replacing `FNILX`/`FISVX` with ETFs `VTI`/`IJS` and using `cash_value: 10000.0` so the demo immediately generates a realistic 4-ticker buy plan):

```yaml
cash_value: 10000.0
cash_target: 2000.0
holdings:
  VOO: 50
  VIOV: 300
  VTI: 3
  VYMI: 125
  VSS: 90
  VGIT: 157
  SUB: 234
  VTEB: 317
asset_classes:
  - name: Equity
    asset_classes:
      - name: US Equity
        asset_classes:
          - name: US Large Cap Blend
            target_weight: 0.21
            holdings: ["VOO", "VTI"]
          - name: US Small Cap Value
            target_weight: 0.21
            holdings: ["VIOV", "IJS"]
      - name: International Equity
        asset_classes:
          - name: International Large Cap Blend
            target_weight: 0.09
            holdings: ["VYMI", "EFV"]
          - name: International Small Cap Value
            target_weight: 0.09
            holdings: ["VSS", "FNDC"]
  - name: Fixed Income
    asset_classes:
      - name: Intermediate-Term Bonds
        target_weight: 0.06
        holdings: ["VGIT", "BND"]
      - name: Tax-Free Short-Term Bonds
        target_weight: 0.16
        holdings: ["SUB"]
      - name: Tax-Free Intermediate-Term Bonds
        target_weight: 0.18
        holdings: ["VTEB"]
```

### 4.2 Parsing & Validation Rules (`parsePortfolioYaml` + Shared `validatePortfolioConfig`)

One shared validator (`src/domain/validation.ts`) backs YAML import, Structure Editor Save, and `localStorage` load.

| Case | Behavior | Parity Note |
| :--- | :--- | :--- |
| Empty, `null`, or non-object YAML root | Hard error. | Stricter than Python. |
| Invalid YAML syntax | Hard error with `line` / `column`. | `eemeli/yaml` error info. |
| `cash_value` omitted | Defaults to `0.0`. | Matches `portfolio_loader.py:75`. |
| `cash_value: null`, negative, boolean, string, `.inf`/`.nan` | Hard error. | Stricter than Python (`None` crashes later). |
| `cash_target` omitted | Defaults to `0.0`. | Matches `portfolio_loader.py:76`. |
| `cash_target: null` | Preserved as `null` (YAML round-trip fidelity). | Matches `portfolio_loader.py:76`. |
| `holdings` omitted or `null` | Treated as `{}` (all referenced tickers default to `0`). | More forgiving than `portfolio_loader.py:86`. |
| `holdings` non-object (e.g., array) or non-numeric/negative/non-finite share count | Hard error identifying ticker. | Stricter than Python. |
| Case-collision keys in `holdings` (e.g., `voo` and `VOO`) or non-string YAML keys | Hard error identifying collision/key. | Stricter than Python. |
| Ticker in `asset_classes` missing from `holdings` | Defaults to `0` shares. | Matches `portfolio_loader.py:45`. |
| `asset_classes` missing or empty `[]` | Hard error. | Matches `portfolio.py:26-27`. |
| Composite node with empty `asset_classes: []` | Hard error. | Matches `asset_class.py:144-145`. |
| Leaf node with empty `holdings: []` or node with neither `asset_classes` nor `holdings` | Hard error. | Matches `asset_class.py:230-231`. |
| Node has BOTH `asset_classes` and `holdings` | Hard error (ambiguous node). | Stricter than Python (`portfolio_loader.py:34` ignores `holdings`). |
| Composite node has `target_weight` | Hard error (composites derive weight from children). | Stricter than Python (`portfolio_loader.py:34-39` ignores it). |
| Duplicate ticker (within same leaf OR across leaves) | Hard error listing duplicate(s). | Stricter than Python (`portfolio.py:30` overwrites silently). |
| Leaf `target_weight` not finite number or not in `(0, 1]` | Hard error identifying leaf. | Matches `asset_class.py:228-229`. |
| Sum of leaf `target_weight` fails `Math.abs(sum - 1.0) < 0.001` | Hard error showing actual sum. | Matches `portfolio.py:35`. |
| Fractional shares (e.g., `12.345678`) | Accepted and rounded to 6 dp via `roundShares`. | TS persistence precision. |
| Asset class `name` whitespace / empty | Trimmed (warning if modified, e.g., `"Intermediate-Term Bonds "` in `data/portfolio_config.yaml:33`); empty rejected. | Stricter than Python. |
| Ticker whitespace / lowercase | Trimmed and uppercased (warning if modified); empty rejected. | Stricter than Python. |
| Orphan ticker in `holdings` not in any leaf | **Dropped on import** with explicit preview warning naming ticker **and share count** (e.g., `AAPL (12 shares) — not in any asset class; will be dropped`). | Intentional divergence (Python caches its quote then ignores it). |

### 4.3 Export Rules (`serializePortfolioYaml`)

Produces deterministic YAML directly consumable by Python `PortfolioLoader.load_from_string()`:

1. `cash_value`: rounded via `roundCash`.
2. `cash_target`: rounded via `roundCash`, or `null`.
3. `holdings`: map containing all tickers with `shares > 0` (rounded via `roundShares`, hierarchy order). **Always emit `holdings: {}` when zero tickers are held** so Python `portfolio_loader.py:86` (`data["holdings"]`) never raises `KeyError`.
4. `asset_classes`: recursive hierarchy preserving names, `target_weight`, and preference-ordered `holdings` ticker arrays.
5. **Download filename:** `portfolio-YYYY-MM-DD.yaml`. **Clipboard:** uses `navigator.clipboard.writeText()` with a fallback toast + "Select All" hint if unavailable.

---

## 5. `QuoteProvider` Architecture, CORS & Manual NAV Support

### 5.1 Live CORS Verification Findings (2026-12-19)

Direct `curl` requests executed on `2026-12-19` with `Origin: https://mattdudys.github.io`:

| Provider | Endpoint Tested | `Access-Control-Allow-Origin` | `Access-Control-Allow-Headers` | Free Tier Limit | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Finnhub** | `https://finnhub.io/api/v1/quote?symbol=VOO&token=<redacted>` (`HTTP 200`) & `symbol=AAPL` (`HTTP 401`) | `*` | `Origin` | **60 req/min**, 30 req/sec burst; live US stocks/ETFs (`{ c, d, dp, h, l, o, pc, t }`) | **Default live provider** (simple `GET` with `?token=` only). |
| Twelve Data | `https://api.twelvedata.com/price?symbol=AAPL` (`HTTP 401`) | `*` | `Content-Type, Accept-Encoding, Authorization, Accept, Origin, X-Requested-With, X-CSRF-TOKEN` | 8 credits/min, 800/day | Rejected as default: >8 tickers exceed limit in one burst. |
| Market Data | `https://api.marketdata.app/v1/stocks/quotes/AAPL/` (`HTTP 203`) | `*` | None returned | 100 credits/day, **24h delayed** | Rejected as default: delayed quotes unsuitable during market hours. |
| Alpha Vantage | `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=IBM&apikey=demo` (`HTTP 200`) | `*` | None returned | **25 req/day** | Rejected as default: <2 full refreshes/day for a 13-ticker portfolio. |

> **Finnhub CORS Simple-Request Rule:** A CORS *simple request* avoids sending a preflight `OPTIONS` request by using `GET` with no custom headers. Because Finnhub returns `access-control-allow-headers: Origin` (rejecting custom headers like `X-Finnhub-Token`), `FinnhubQuoteProvider` **MUST**:
>
> 1. Authenticate solely via `?token=<apiKey>` query parameter.
> 2. Send **zero custom request headers**.
> 3. Use `credentials: 'omit'` (browsers reject credentialed requests against `access-control-allow-origin: *`).
> 4. Use `referrerPolicy: 'no-referrer'` so the origin URL is never sent in `Referer`.
>
> *Verification note:* Both HTTP `200` (valid ETF quote for `VOO`, `x-ratelimit-limit: 60`) and HTTP `401` CORS headers were verified live on `2026-12-19` with `Origin: https://mattdudys.github.io`.

### 5.2 ETF Scope & Manual Price Overrides

v1 targets **ETFs** (the user holds no mutual funds). As a clean safety net for any temporarily unavailable or unsupported symbol:
- **Per-ticker manual override:** `manualPrices` stores `{ price: number; updatedAt: number; note?: string }`. Tickers with a manual override are **skipped** during live quote fetching.
- **Per-ticker HTTP `403` handling:** Only HTTP `401` aborts the batch (`INVALID_KEY`). HTTP `403` produces a per-ticker `UNSUPPORTED_SYMBOL` error (*"Not supported on Finnhub free tier — set price manually"*), allowing all valid ETFs to load normally.
- **"Test API Key" UX:** Calls `fetchQuotes(['SPY'], apiKey)` directly to validate the key and browser CORS connection end-to-end.

### 5.3 Provider Interface (`src/quotes/types.ts`)

```ts
export interface Quote {
  readonly ticker: string;
  readonly price: number;            // positive finite USD price
  readonly fetchedAt: number;        // epoch ms when browser fetched it
  readonly marketTimestamp?: number; // epoch ms of last trade (Finnhub `t * 1000`)
  readonly source: 'finnhub' | 'mock';
}

export interface ManualPrice {
  readonly price: number;            // positive finite USD price
  readonly updatedAt: number;        // epoch ms
  readonly note?: string;            // e.g. "Fidelity NAV"
}

export interface QuoteError {
  readonly ticker: string;
  readonly code: 'INVALID_KEY' | 'RATE_LIMITED' | 'UNSUPPORTED_SYMBOL' | 'NOT_FOUND' | 'BAD_RESPONSE' | 'TIMEOUT' | 'NETWORK' | 'INVALID_PRICE';
  readonly message: string;          // sanitized; NEVER contains API key or full URL
  readonly fatal?: boolean;          // true only for INVALID_KEY
}

export interface QuoteFetchResult {
  readonly quotes: Record<string, Quote>;
  readonly errors: QuoteError[];
}

export interface QuoteProvider {
  readonly id: 'finnhub' | 'mock';
  fetchQuotes(tickers: string[], apiKey?: string, signal?: AbortSignal): Promise<QuoteFetchResult>;
}
```

### 5.4 Provider Implementations

1. **`FinnhubQuoteProvider` (`src/quotes/finnhubProvider.ts`):**
   - URL: `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}&token=${encodeURIComponent(apiKey)}` (handles class shares like `BRK.B`).
   - Empty `apiKey`: returns immediately without issuing any network call (`INVALID_KEY`).
   - Uses `Promise.allSettled` across the filtered ticker list (Finnhub free tier permits **30 req/sec burst** / 60 req/min; no complex semaphore or 429 retry stampede needed).
   - **Per-request timeout:** `10s` linked with the caller's `AbortSignal` (caller aborts prior batch on re-refresh, unmount, or provider change).
   - **Error handling (all messages sanitized to strip `?token=`):**
     - HTTP `401`: aborts sibling in-flight requests via shared `AbortController`, returns single `INVALID_KEY` (`fatal: true`).
     - HTTP `403`: per-ticker `UNSUPPORTED_SYMBOL` (batch continues).
     - HTTP `429`: per-ticker `RATE_LIMITED` (*"Rate limited — wait a minute and tap Refresh"*).
     - Invalid/unparseable JSON or `data.error`: per-ticker `BAD_RESPONSE`.
     - `c === 0 && t === 0`: per-ticker `NOT_FOUND`.
     - `typeof c !== 'number' || !Number.isFinite(c) || c <= 0`: per-ticker `INVALID_PRICE`.
     - Valid response: `{ ticker, price: c, fetchedAt: Date.now(), marketTimestamp: typeof t === 'number' && t > 0 ? t * 1000 : undefined, source: 'finnhub' }`.
   - **Test API Key:** Calls `fetchQuotes(['SPY'], apiKey)` directly (no duplicated method).

2. **`MockQuoteProvider` (`src/quotes/mockProvider.ts`):**
   - Deterministic prices for all 12 demo ETF tickers: `VOO: 542.30`, `VIOV: 94.15`, `VTI: 285.50`, `VYMI: 76.80`, `VSS: 122.45`, `VGIT: 58.60`, `SUB: 105.20`, `VTEB: 49.95`, `IJS: 110.20`, `EFV: 57.40`, `FNDC: 39.20`, `BND: 72.50`.
   - Deterministic hash-based fallback in `[$50.00, $250.00]` for any other ticker so arbitrary imported YAML works offline.
   - Default delay `0ms` (optional override for loading-spinner testing).

### 5.5 Price Precedence, Merge Semantics, Staleness & Incomplete Quotes Guard

```ts
export interface EffectivePricesResult {
  readonly prices: Record<string, number>;
  readonly sources: Record<string, 'finnhub' | 'mock' | 'manual'>; // 'manual' synthesized here
  readonly missingRequiredTickers: string[];
  readonly staleTickers: string[];          // > 15 min old
  readonly oldestFetchedAt: number | null;  // min fetchedAt across auto-quoted required tickers
}
```

- **Precedence (`src/quotes/resolvePrices.ts`):** `manualPrices[t]` overrides `quotes[t]`. Quotes whose `source !== settings.quoteProvider` are ignored (prevents mock prices ever leaking into live mode).
- **Merge-on-refresh:** Successful fetched quotes merge into `state.quotes`. Transient errors (`TIMEOUT`, `NETWORK`, `RATE_LIMITED`) preserve the last good cached quote and attach an ephemeral UI error pill on that ticker. `NOT_FOUND`, `UNSUPPORTED_SYMBOL`, or `INVALID_PRICE` clear any stale error message once a manual override is set.
- **Provider switching (`SET_QUOTE_PROVIDER`):** Clears `state.quotes = {}` while preserving `state.manualPrices`.
- **Staleness & static clock:** Display static clock time of `oldestFetchedAt` (e.g., `Updated 10:42 AM` — no ticking `setInterval`). Flag `isStale = Date.now() - oldestFetchedAt > 15 * 60_000` with an amber badge (`Quotes stale — refresh before buying`). If Finnhub's `marketTimestamp` is older than 2 hours (e.g., weekend/after-hours), show a subtle `Market closed / last trade <date>` note. Manual prices display their own `Set <date>` timestamp (amber hint if `> 7 days` old).
- **Incomplete Quotes Guard:** If `missingRequiredTickers.length > 0`, show an amber banner listing them with inline **Set Price** buttons and disable **Start Guided Buying**.
- **Low-price guard:** When saving a manual price `< $1.00` (or detecting a fetched price `< $1.00`), show an explicit confirmation warning to catch decimal typos (`$0.50` vs `$50.00`).

---

## 6. State Management, Guided Buying State Machine & Persistence

### 6.1 `localStorage` Schema (`asset_allocation_web:v1`)

`src/state/schema.ts` imports `PortfolioConfig` from `src/domain/types.ts`:

```ts
export interface SessionStep {
  readonly ticker: string;          // unique across portfolio
  readonly assetClassPath: string[]; // disambiguates duplicate leaf names
  readonly leafAssetClassName: string;
  readonly plannedShares: number;   // integer >= 1
  readonly estimatedUnitPrice: number;
  readonly estimatedAmount: number; // roundCash(plannedShares * estimatedUnitPrice)
  readonly status: 'pending' | 'bought' | 'skipped';
  readonly tradeLogId?: string;     // set when status === 'bought'
}

export interface BuyingSession {
  readonly id: string;              // required for safe Undo session-scoping
  readonly currentStepIndex: number | null; // null = Completion Summary view
  readonly steps: SessionStep[];    // locked at session start; largest estimatedAmount DESC
}

export interface TradeLogEntry {
  readonly id: string;
  readonly date: string;            // ISO-8601 timestamp
  readonly ticker: string;
  readonly shares: number;          // whole shares bought
  readonly cashDeducted: number;    // exact prevCash - nextCash (safe Undo restoration)
  readonly sessionId: string;
  readonly undone: boolean;
}

export interface AppSettings {
  readonly quoteProvider: 'finnhub' | 'mock';
  readonly finnhubApiKey: string;
  readonly dismissedInstallBanner: boolean; // controls Settings card & Invest reminder
}

export interface AppStateV1 {
  readonly schemaVersion: 1;
  readonly portfolio: PortfolioConfig | null; // null triggers OnboardingView
  readonly quotes: Record<string, Quote>;
  readonly manualPrices: Record<string, ManualPrice>;
  readonly activeSession: BuyingSession | null;
  readonly history: TradeLogEntry[];          // newest first, cap 500 (never evict active session)
  readonly settings: AppSettings;
}
```

### 6.2 Persistence, Purity, Recovery & Multi-Tab Sync

- **Pure reducer + synchronous write (`useAppState.ts`):** Keeping `reducer.ts` pure for React 19 StrictMode and Vitest, the `dispatch` wrapper executes:
  ```ts
  const next = reducer(stateRef.current, action);
  stateRef.current = next;
  const result = saveAppState(next); // synchronous localStorage.setItem inside try/catch
  if (!result.ok) setStorageError(result.error);
  setState(next);
  ```
- **ID generator (`src/state/ids.ts`):** Uses `crypto.randomUUID()` with fallback `Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)` for non-secure HTTP LAN dev testing.
- **Load validation & safe recovery (`src/state/storage.ts`):**
  - Validates JSON syntax, `schemaVersion`, and runs `validatePortfolioConfig` on `portfolio` plus range checks on `currentStepIndex`, `quotes`, `manualPrices`, and `history`.
  - **`schemaVersion > 1`:** Do **not** overwrite `localStorage`. Show a read-only screen (*"Saved data requires a newer app version"*).
  - **Corrupted JSON / invalid v1 schema:** Do **not** create a hidden zombie backup key. Render a recovery screen displaying the raw string in a copyable box—**with `finnhubApiKey` redacted if parseable**—plus a **Reset Data** button.
- **Storage errors:** `QuotaExceededError` or disabled storage surfaces a persistent non-blocking `StorageBanner`.
- **History cap:** Trim entries beyond `500` oldest-first, **never evicting any entry where `entry.sessionId === activeSession?.id`**.
- **Multi-tab sync:** Listen to `window.addEventListener('storage', ...)` on key `asset_allocation_web:v1`; if another tab mutates state, reload and display a subtle toast (*"Portfolio updated in another tab"*).

### 6.3 Guided Buying State Machine

```mermaid
stateDiagram-v2
    [*] --> Planning: Portfolio loaded and quotes ready
    Planning --> ActiveStep: START_SESSION (lock plan, largest $ first)

    ActiveStep --> ActiveStep: MARK_BOUGHT (+shares, -cashDeducted, log entry, advance)
    ActiveStep --> ActiveStep: SKIP_STEP (mark skipped, advance)
    ActiveStep --> ActiveStep: SELECT_STEP (inspect any pill)
    ActiveStep --> ActiveStep: UNDO_BUY (revert shares, +cashDeducted, refocus)
    ActiveStep --> Summary: All steps bought or skipped (currentStepIndex = null)

    Summary --> ActiveStep: SELECT_STEP (inspect skipped or bought pill)
    Summary --> Planning: FINISH_SESSION (clear activeSession, keep confirmed buys)
    ActiveStep --> Planning: CANCEL_SESSION (confirm modal, keep already-bought steps)
    Summary --> Planning: CANCEL_SESSION (confirm modal, keep already-bought steps)
```

*(Undo is **in-session only** in v1 [Option B]. **History** is a read-only chronological log.)*

### 6.4 Complete Reducer Action Catalog (`src/state/reducer.ts`)

| Action | Mid-Session? | Exact Behavior |
| :--- | :--- | :--- |
| `START_SESSION(plan)` | No-op if active | Creates `BuyingSession` with `id`, `currentStepIndex: 0`, `steps` from `plan.orders` (no-op if `orders.length === 0`). |
| `MARK_BOUGHT(stepTicker)` | Allowed (`pending`/`skipped`) | No-op if already `'bought'`. `nextShares = roundShares((holdings[t] ?? 0) + step.plannedShares)`, `nextCash = roundCash(Math.max(0, cashValue - step.estimatedAmount))`, `cashDeducted = roundCash(prevCash - nextCash)`. Prepends `TradeLogEntry`, sets step `'bought'` + `tradeLogId`, sets `currentStepIndex` to next `'pending'` index (wrapping forward then from `0`), or `null` if none remain. |
| `SKIP_STEP(stepTicker)` | Allowed | Marks step `'skipped'`, advances `currentStepIndex` to next `'pending'` index (wrapping) or `null`. |
| `SELECT_STEP(stepTicker)` | Allowed | Sets `currentStepIndex` to that step's index without changing `status`. |
| `UNDO_BUY(tradeLogId)` | In-session only | No-op if `entry.undone`, `activeSession === null`, or `entry.sessionId !== activeSession.id`. Reverts `holdings[t] = roundShares(Math.max(0, cur - entry.shares))`, restores `cashValue = roundCash(cashValue + entry.cashDeducted)`, resets matching step to `'pending'` (clears `tradeLogId`), sets `currentStepIndex` to that step, sets `entry.undone = true`. |
| `FINISH_SESSION` | Allowed | Sets `activeSession = null` (all confirmed buys remain). |
| `CANCEL_SESSION` | Allowed | Sets `activeSession = null` (already-confirmed buys remain). |
| `UPDATE_CASH_AND_TARGET(cashValue, cashTarget)` | **Blocked** | Sets `portfolio.cashValue = roundCash(cashValue)` and `portfolio.cashTarget = cashTarget === null ? null : roundCash(cashTarget)` (validates finite `>= 0`). |
| `UPDATE_HOLDING_SHARES(ticker, shares)` | **Blocked** | Sets `portfolio.holdings[ticker] = roundShares(shares)` (validates finite `>= 0`). |
| `IMPORT_PORTFOLIO(config)` | **Blocked** | Replaces `portfolio`; prunes `manualPrices` keys absent from `config`; preserves `finnhubApiKey`. Does not delete `history`. |
| `LOAD_DEMO(config, mockQuotes)` | ConfirmDialog | Sets `portfolio = config`, `settings.quoteProvider = 'mock'`, `quotes = mockQuotes`, `manualPrices = {}`, `activeSession = null`, `history = []`. Preserves `finnhubApiKey` & `dismissedInstallBanner`. |
| `MERGE_QUOTES(quotes)` | Allowed | Merges fetched quotes into `state.quotes` (ignored if provider changed while in flight). |
| `SET_QUOTE_PROVIDER(provider)` | **Blocked** | Updates `settings.quoteProvider` and clears `state.quotes = {}`. Preserves `manualPrices`. |
| `SET_MANUAL_PRICE(ticker, manualPrice)` | Allowed | Stores `{ price, updatedAt, note? }` under `manualPrices[ticker]`. Does not alter locked `activeSession.steps`. |
| `CLEAR_MANUAL_PRICE(ticker)` | Allowed | Deletes `manualPrices[ticker]`. |
| `SET_API_KEY(key)` | Allowed | Sets `settings.finnhubApiKey = key.trim()` (empty string clears key). |
| `DISMISS_INSTALL_BANNER` | Allowed | Sets `settings.dismissedInstallBanner = true`. |
| `RESET_ALL_DATA` | Allowed (warn) | Resets to clean `AppStateV1` (`portfolio: null`, empty quotes/manualPrices/history, `finnhubApiKey: ''`, `dismissedInstallBanner: false`) and removes `asset_allocation_web:v1`. |

**iOS app-switching recovery:** On mount, if `activeSession !== null`, the app opens directly on the **Invest** tab displaying `GuidedBuyingView` at `currentStepIndex` (or `Summary` if `null`).

**Mid-session guard banner:** When `activeSession !== null`, **Holdings** displays an inline banner (*"Finish or cancel your active buying session before editing your portfolio"*), disabling all blocked mutations in both UI and reducer.

---

## 7. Mobile-First UI/UX Specification (iPhone `390×844` Baseline)

### 7.1 Visual, Input & Security Standards

- **Viewport:** `390×844` primary target; zero horizontal overflow across `375px–430px` (centered `max-w-md` on desktop).
- **Safe areas:** `viewport-fit=cover` with `pt-[env(safe-area-inset-top)]` / `pb-[env(safe-area-inset-bottom)]`.
- **Tap targets:** Minimum `44×44px` on all controls. Numbers use `tabular-nums`. Numeric inputs use `inputMode="decimal"` and `parseNonNegativeDecimal`.
- **Theming:** System light/dark mode (`prefers-color-scheme`) with accessible contrast.
- **GitHub Pages Security (`index.html`):**
  - `<meta name="referrer" content="no-referrer">`
  - `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' https://finnhub.io; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'self'">`
  - **Shared-origin note:** All `https://mattdudys.github.io/<repo>/` projects share one `localStorage` origin (see §9 Risks).

### 7.2 Onboarding View (`portfolio === null`)

```text
┌──────────────────────────────────┐
│      asset-allocation-web        │
│   Tax-aware lazy rebalancing     │
│                                  │
│  ┌────────────────────────────┐  │
│  │  Import Your Portfolio     │  │
│  │  Paste YAML or upload      │  │
│  │  .yaml / .yml              │  │
│  │     [ Paste / Upload ]     │  │
│  └────────────────────────────┘  │
│                                  │
│  ┌────────────────────────────┐  │
│  │  Try Demo Portfolio        │  │
│  │  Uses mock prices locally  │  │
│  │  (no API key required)     │  │
│  │   [ Load Demo Portfolio ]  │  │
│  └────────────────────────────┘  │
│                                  │
│  Tip: On iOS, Add to Home Screen │
│  BEFORE importing your YAML.     │
└──────────────────────────────────┘
```

- **Load Demo Portfolio** immediately navigates to **Invest** (`MockQuoteProvider` loads the 8 required quotes instantaneously).
- **Post-YAML-Import (no API key yet):** Navigates to **Invest** with an inline card offering **Add Finnhub Key (Settings)** or **Use Mock Quotes for Testing**.
- **iOS storage silo warning:** Shown directly on Onboarding because Safari tabs and a Home Screen PWA maintain **separate** `localStorage` silos on iOS.

### 7.3 Canonical Tab Names (Bottom Navigation)

Always 4 fixed tabs with full labels fitting at `375px` (`text-[11px]`): **Invest** · **Portfolio** · **Holdings** · **History**.
*(When `activeSession !== null`, **Invest** displays a subtle dot badge.)*

### 7.4 Tab 1: Invest (`InvestView` & `GuidedBuyingView`)

Both wireframes depict the **exact same verified parity plan** for the ETF-only demo portfolio (`cash_value: 10000.00`, `cash_target: 2000.00`, `excess: 8000.00`, mock prices from §5.4):

**Planning Mode (`InvestView`):**

```text
┌──────────────────────────────────┐
│ Invest                   [Mock]  │
│                                  │
│ Cash Balance                     │
│ $10,000.00               [Edit]  │
│ Target: $2,000   Excess: $8,000  │
│                                  │
│ Quotes: 8/8 · Updated 10:42 AM   │
│ [ ↻ Refresh Prices ]             │
│                                  │
│ Buy Plan Preview                 │
│ ┌──────────────────────────────┐ │
│ │ VTEB · Tax-Free Int.   × 83  │ │
│ │ ~$49.95/sh       ~$4,145.85  │ │
│ ├──────────────────────────────┤ │
│ │ VYMI · Intl Large Cap  × 32  │ │
│ │ ~$76.80/sh       ~$2,457.60  │ │
│ ├──────────────────────────────┤ │
│ │ VSS  · Intl Small Cap  × 9   │ │
│ │ ~$122.45/sh      ~$1,102.05  │ │
│ ├──────────────────────────────┤ │
│ │ VIOV · US Small Cap    × 3   │ │
│ │ ~$94.15/sh         ~$282.45  │ │
│ └──────────────────────────────┘ │
│ Total est: $7,987.95             │
│ Leftover cash: $2,012.05         │
│ ($12.05 above $2,000 target)     │
│                                  │
│ [▸ Before → After Allocation]    │
│                                  │
│ ┌──────────────────────────────┐ │
│ │     Start Guided Buying      │ │
│ └──────────────────────────────┘ │
├──────────────────────────────────┤
│ Invest  Portfolio  Holdings  History│
└──────────────────────────────────┘
```

- **Cash & Target editing:** Read-only with **Edit** → inline `inputMode="decimal"` fields for **Cash Balance** and **Cash Target** (plus *"No cash target (invest all cash)"* toggle → `null`), with **Save** / **Cancel** (`Enter`/`Escape`). Disabled while `activeSession !== null`.
- **Empty/guard states:** `excessCash <= 0` → *"No excess cash to invest right now"*; `excessCash > 0` and `orders.length === 0` → *"Excess cash ($X) is below 1 share of the most underweight holding ($Y)"*; `ZERO_INVESTIBLE_VALUE` → empty-portfolio prompt; `missingRequiredTickers.length > 0` → amber banner with **Set Price** buttons and **Start Guided Buying** disabled.

**Guided Buying Mode (`GuidedBuyingView` — right after confirming Step 1):**

```text
┌──────────────────────────────────┐
│ Guided Buying          [Cancel]  │
│ [1 VTEB ✓] [2 VYMI •] [3 VSS ○]… │  ← overflow-x-auto
│ Step 2 of 4                      │
│                                  │
│ ┌──────────────────────────────┐ │
│ │  International Large Cap     │ │
│ │             BUY              │ │
│ │            VYMI              │ │
│ │          32 shares           │ │
│ │                              │ │
│ │  Est. $76.80/sh · ~$2,457.60 │ │
│ │  Current: 125 → 157 shares   │ │
│ └──────────────────────────────┘ │
│                                  │
│ ┌──────────────────────────────┐ │
│ │     ✓ Mark Bought (+32)      │ │
│ └──────────────────────────────┘ │
│          [ Skip for now ]        │
│                                  │
│  Plan locked · Cash est: $5,854.15│
├──────────────────────────────────┤
│ Toast: Bought 83 VTEB  [ Undo ]  │
└──────────────────────────────────┘
```

*(Exact check: `$10,000.00 - (83 × $49.95) = $10,000.00 - $4,145.85 = $5,854.15`.)*

- **Double-tap guard:** Primary **Mark Bought** button briefly disables for `350ms` after advancing to prevent an accidental double-tap from marking the *next* ticker bought.
- **Step pills:** Horizontally scrollable (`overflow-x-auto`, auto-scrolls active pill into view).
  - Tapping a **`pending`** pill shows its buy card.
  - Tapping a **`skipped`** pill shows **Mark Bought (+N)** and secondary **Keep Skipped**.
  - Tapping a **`bought`** pill opens a read-only **Bought** card with explicit **Undo Buy** button and **Back to Current / Summary** (never auto-undoes on accidental tap).
- **Ephemeral Undo toast:** Shown for `5s` after each buy (replaces prior toast & resets timer; targets only that toast's `tradeLogId`).
- **Completion Summary (`currentStepIndex === null`):** Displays total bought tickers/shares, remaining cash estimate, tappable skipped **and** bought pills, and **Done** (`FINISH_SESSION`). **Cancel** (`CANCEL_SESSION`) is available via confirmation modal from both `ActiveStep` and `Summary` and keeps already-bought steps applied.

### 7.5 Tab 2: Portfolio (`PortfolioView`)

- **Summary header:** Total Value, Invested Value, Cash / Target, Excess Cash. (Handles `investibleValue === 0` gracefully.)
- **Collapsible tree:** Indented rows keyed by `path.join(' / ')` (composites default expanded).
- **Mobile-clean density (390px):** Line 1 = `name` + `value`; Line 2 = `actual% / target%` + compact status badge (`Under`, `In Band`, `Over`, including relative `%` deviation); Line 3 = `BandBar`.
- **`BandBar` scaling & a11y:** Domain `[max(0, minTargetWeight - rebalanceBand), min(1, maxTargetWeight + rebalanceBand)]`, marker clamped `[0%, 100%]`, shaded in-band zone, center target tick, and `aria-label` announcing actual %, target %, and band bounds.
- **Leaf holdings:** Shows preference-ordered holdings (including `0`-share secondary tickers) with **`#1 BUY`** badge on `holdings[0]`, shares, price (`Manual` pill if overridden), and value. Tapping any price opens `PriceOverrideSheet`.

### 7.6 Tab 3: Holdings (`HoldingsView`)

Segmented control: **Holdings** | **YAML** *(v1 Option B — tree/target edits happen via YAML; GUI Structure editor deferred to v2)*. *(Locked with guard banner while `activeSession !== null`.)*

1. **Holdings (Quick Reconcile):** Sorted alphabetically listing **all** referenced tickers (including `0`-share secondaries — no search input needed for ~12–20 tickers). Inline `inputMode="decimal"` field saves on blur/Enter **and flushes on unmount/tab switch**. Invalid edits revert with inline error. Changing `0 → >0` on a secondary ticker shows an inline *"Quote needed"* note. Highlights `0`-share `[#1 BUY]` tickers.
2. **YAML (Import / Export):**
   - **Export:** Deterministic `PortfolioLoader`-compatible YAML with **Copy** and **Download `.yaml`** (`portfolio-YYYY-MM-DD.yaml`).
   - **Import (`YamlImportPanel`, shared with Onboarding):** Paste or upload `.yaml`/`.yml`, live **Validate & Preview** showing totals, weight sum, warnings (incl. orphan tickers with share counts), and share-count diff before confirming **Replace Portfolio** (or **Import Portfolio** on Onboarding).

### 7.7 Tab 4: History (`HistoryView`)

Segmented control: **History** | **Settings**.

1. **History (Read-Only Log — v1 Option B):** Chronological (newest-first) list of confirmed buys: `Dec 19, 2026 · +83 VTEB`. Entries undone during their active session appear struck through with an `Undone` badge. To correct older sessions, edit cash on **Invest** and share counts on **Holdings**. Empty state: *"No purchases logged yet."*
2. **Settings:**
   - **Quote Provider:** `Finnhub (Live)` | `Mock (Demo / Testing)`.
   - **Finnhub API Key:** Masked input with Show/Hide toggle, **Save on blur/Save**, **Clear API Key** button, signup link (`finnhub.io`), and **Test API Key** button (*"Checks key & browser connection using SPY."*).
   - **iOS Home Screen Status:** Detects **standalone mode** (launched from Home Screen icon rather than Safari tab) via `window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true`. If false and `!dismissedInstallBanner`, shows a dismissible 3-step *Share → Add to Home Screen* card noting Safari's 7-day `localStorage` cap and separate Safari/PWA storage.
   - **Data & Danger Zone:** Quick Export YAML link, **Load Demo Portfolio** (`ConfirmDialog` when `portfolio !== null`), **Reset All Local Data** (`ConfirmDialog`, explicitly noting it cancels any active session).

### 7.8 Shared Sheet & Error UI States

| Component / State | Exact Behavior |
| :--- | :--- |
| **`PriceOverrideSheet`** | Pre-fills current manual or quoted price; fields: `Price ($)` (`inputMode="decimal"`, required `> 0`) and optional `Note` (e.g., `"Fidelity NAV"`); warns if `< $1.00`; buttons: **Save Override**, **Clear Override** (when set), **Cancel**. Saving clears any fetch error badge for that ticker. |
| **Finnhub selected, empty API key** | Does not call `fetch()`; displays inline CTA linking straight to **History → Settings**. |
| **In-flight quote refresh** | Shows spinner + **Cancel** (aborts `AbortController`); disables **Start Guided Buying** until settled. |
| **Per-error-code copy** | `INVALID_KEY` → link to Settings · `RATE_LIMITED` / `TIMEOUT` / `NETWORK` / `BAD_RESPONSE` → **Retry** button · `UNSUPPORTED_SYMBOL` / `NOT_FOUND` / `INVALID_PRICE` → inline **Set Price** button. |

### 7.9 iOS PWA Meta Tags (`index.html`)

```html
<title>Asset Allocation</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="Alloc" />
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0f172a" media="(prefers-color-scheme: dark)" />
<meta name="referrer" content="no-referrer" />
<link rel="apple-touch-icon" href="%BASE_URL%apple-touch-icon.png" />
```

---

## 8. Verification & Testing Strategy

### 8.1 Unit Tests (Vitest — DAMP over DRY)

`vitest.config.ts` defaults to `environment: 'node'` (`// @vitest-environment jsdom` for `storage.test.ts`). Tests follow `CLAUDE.md` in `~/asset-allocation`: descriptive `test_[feature]_[scenario]_[expected outcome]` names, inline Arrange-Act-Assert setup, one behavior per test, explicit assertions.

| Test File | Coverage |
| :--- | :--- |
| `src/domain/__tests__/rounding.test.ts` | `roundShares`, `roundCash`, IEEE-754 edges (`0.1 + 0.2`, `100.005`, `12.3456789`, `-0`), `parseNonNegativeDecimal` (`"$3,500.00"`, `"100abc"`, negatives). |
| `src/domain/__tests__/holding.test.ts` | Validation (`>= 0` shares, `> 0` price, trim/uppercase ticker), `value`, `buy()` sufficient/insufficient budget, raw `shares += 1`. |
| `src/domain/__tests__/assetClass.test.ts` | `actualWeight`, `fractionalDeviation`, 5/25 `rebalanceBand`, inclusive band bounds, `LeafAssetClass.buy` only `holdings[0]`, `CompositeAssetClass.buy` stable tie-break & fallback to second-most-underweight (TS addition beyond Python's `sell` fallback test). |
| `src/domain/__tests__/portfolio.test.ts` | Empty rejection, strict `< 0.001` weight-sum boundary, duplicate-ticker rejection (TS-only), negative cash rejection (TS-only), `excessCash`, `investibleValue`, `holding()`, `investExcessCash` conservation of value, **frozen golden parity fixture** (`fixtures/golden-parity.json` captured from Python `data/portfolio_config.yaml` with `asset-allocation` commit hash recorded). |
| `src/domain/__tests__/buyPlan.test.ts` | Grouping, `estimatedAmount` DESC / `ticker` ASC sort, rounded sum reconciliation, `ZERO_INVESTIBLE_VALUE`, `MISSING_PRICES`, `ITERATION_CAP_EXCEEDED` on `$0.0001` price, non-mutation of input config. |
| `src/domain/__tests__/snapshot.test.ts` | Recursive tree snapshot, `path`, `depth`, `parentName`, `rebalanceBand`, `min`/`maxTargetWeight`, `isPrimaryBuyTarget`, unheld secondary re-attached with `price: null`. |
| `src/domain/__tests__/requiredTickers.test.ts` | Includes all `holdings[0]`, includes held secondaries, excludes unheld secondaries, demo YAML yields `8` required tickers. |
| `src/domain/__tests__/demoPortfolio.test.ts` | Validates demo config passes `validatePortfolioConfig` and every required ticker exists in `MockQuoteProvider`. |
| `src/domain/__tests__/yaml.test.ts` | Parses fixture (`cash_value: 2018.49`, trims `"Intermediate-Term Bonds "`), omitted/`null` `holdings`, omitted/`null` `cash_target`, composite `target_weight`, ambiguous node, intra-leaf/cross-leaf duplicates, case collisions, `.inf`/`.nan`, non-string/boolean values, orphan warning w/ share count, `holdings: {}` export when zero held, round-trip parity. |
| `src/quotes/__tests__/finnhubProvider.test.ts` | `?token=` URL, `encodeURIComponent('BRK.B')`, **asserts zero custom headers, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`**, empty key no-fetch, HTTP `401` aborts siblings, HTTP `403` per-ticker `UNSUPPORTED_SYMBOL`, HTTP `429` error, malformed JSON `BAD_RESPONSE`, `c===0 && t===0` `NOT_FOUND`, `marketTimestamp`, token redaction, abort signal. |
| `src/quotes/__tests__/mockProvider.test.ts` | Known table, deterministic hash fallback in `[$50, $250]`, abort signal. |
| `src/quotes/__tests__/resolvePrices.test.ts` | `manualPrices` override, ignoring mismatched `quote.source`, `missingRequiredTickers`, `staleTickers`, `oldestFetchedAt`. |
| `src/state/__tests__/storage.test.ts` | Round-trip load/save, corrupt JSON recovery (API key redacted), `schemaVersion > 1` non-destructive read-only handling, `QuotaExceededError`, disabled storage, 500-entry cap protecting active session. |
| `src/state/__tests__/reducer.test.ts` | Full catalog: `START_SESSION` idempotency, `MARK_BOUGHT` (`pending` & `skipped`, `cashDeducted`, double-tap idempotency), `SKIP_STEP`, `SELECT_STEP`, `UNDO_BUY` session-ID scoping (in-session vs past-session, `cur < shares` guard), `FINISH_SESSION`, `CANCEL_SESSION`, `SET_QUOTE_PROVIDER` cache clear, mid-session locks, `IMPORT_PORTFOLIO`/`LOAD_DEMO`/`RESET_ALL_DATA`. |

### 8.2 Local Agent Browser E2E Verification Protocol

Start `npm run dev` (`http://localhost:5173/`) and test in a browser at **`390×844` mobile viewport**:

1. **Onboarding:** Verify empty state and iOS install-first tip; tap **Load Demo Portfolio**.
2. **Invest Planning:** Verify mock quotes (`8/8`), exact plan (`VTEB × 80`, `VYMI × 32`, `VSS × 8`, `VOO × 1`, total `$7,975.50`, leftover `$2,024.50`), expand **Before → After Allocation**.
3. **Guided Buying & Persistence:** Tap **Start Guided Buying**, tap **Mark Bought (+80)** on `VTEB`, verify Undo toast and advance to `VYMI` (`Cash est: $6,004`). **Reload page** and verify `VYMI` step restores with `VTEB` marked bought.
4. **Undo Flow:** Tap `VTEB` pill → verify read-only Bought card → tap **Undo Buy**, verify shares & cash restore; complete or cancel session and verify History entry + Undo.
5. **Portfolio Tab:** Verify 5/25 `BandBar` indicators and `aria-label`, collapse/expand composite node, tap a price to set a manual override (`Manual` pill + note).
6. **Holdings Tab:** Edit a share count inline, switch to **YAML**, verify live export updates, verify invalid YAML shows line/column errors.
7. **Quality Checks:** Zero console errors/warnings, zero horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`), light/dark contrast, safe-area padding intact.

---

## 9. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
| :--- | :--- | :--- | :--- |
| **iOS Safari 7-day `localStorage` eviction / storage silo** | High (if not installed) | High | Onboarding instructs *Add to Home Screen BEFORE importing*; standalone-detection card in Settings; 1-tap YAML export backup. *(Note: Add to Home Screen exempts the app from the 7-day cap, not from manual clearing or extreme OS pressure.)* |
| **Finnhub free tier rejects mutual funds (`FNILX`, `FISVX`)** | High (for mutual fund holders) | High | First-class per-ticker manual NAV override with timestamp (auto-skipped on live fetch); HTTP `403` handled per-ticker without aborting valid ETFs. |
| **Shared `mattdudys.github.io` origin `localStorage` access** | Low | High | Documented in spec; strict CSP `<meta>` tag, `no-referrer`, `?token=` redaction, Clear API Key button, and API key omitted from recovery dumps. *(Custom subdomain can isolate origin later if desired.)* |
| **Finnhub CORS regression / `429` limits** | Low–Medium | Medium | Simple GET rule (`?token=`, no custom headers, `credentials: 'omit'`) locked by unit tests; required-ticker filtering; `AbortController`; manual overrides; pluggable `QuoteProvider`. |
| **Price drift between plan lock and fill** | High (small) | Low | User keeps $1k–$5k cash buffer and reconciles cash at next session start; share counts remain exact. |
| **Browser freeze on typoed tiny price (`$0.0001`)** | Low | High | Warning confirmation for prices `< $1.00` + hard `10,000` iteration cap in `computeBuyPlan()`. |
| **Floating-point drift on shares & cash** | Medium | Low | `roundShares` (6 dp) & `roundCash` (2 dp) without broken `+ Number.EPSILON`; `cashDeducted` recorded for exact Undo. |
| **Public repo leaking personal financial data** | Low | High | Synthetic demo & test fixtures only; CI personal-YAML guard blocks stray `.yaml`/`.yml` files. |

---

## 10. Decisions & Sign-Off Items

### 10.1 Locked Defaults (Resolved from Draft Open Questions)
1. **Demo Portfolio:** Uses the synthetic public structure from `~/asset-allocation/data/portfolio_config.yaml` (**8 held / 12 referenced / 8 required quotes**) with `cash_value: 10000.0` so the demo immediately shows a 4-ticker Guided Buying plan.
2. **Staleness threshold:** **15 minutes** for live quote amber warning badge (plus subtle market-closed note when Finnhub's `t` is >2 hours old, and 7-day hint on manual NAV prices).
3. **Orphan tickers on YAML import:** **Drop on import** with an explicit Import Preview warning naming each ticker and its share count.

### 10.2 Finalized v1 Scope Decisions (Approved 2026-12-19)
1. **Structure Editor:** **Option B** — Ship `Holdings | YAML` only in v1; `cashTarget` editing lives on the **Invest** tab Cash card. Defer GUI tree editing to v2.
2. **Post-session Undo:** **Option B** — In-session Undo only (`GuidedBuyingView` toast and read-only Bought pill). **History** is a clean read-only log; older corrections are reconciled directly via **Invest** (cash) and **Holdings** (shares).
3. **Asset Types:** **ETFs only** — Demo portfolio uses 100% ETFs (`VTI`/`IJS` replacing `FNILX`/`FISVX`). Manual price overrides remain available as a safety net for any symbol.

---

## 11. Review History & Resolutions

On `2026-12-19`, the initial draft underwent 6 parallel EGM Goldfish reviews (`egm-comprehension`, `egm-zoom-out`, `egm-structural`, `egm-design`, `egm-implementation-readiness`, `egm-codebase-details`), synthesized in [2026-12-19-asset-allocation-web-spec-review.md](./2026-12-19-asset-allocation-web-spec-review.md).

- **P0 resolved (12/12):** Mutual fund manual NAV mode + per-ticker HTTP `403` (`P0-1`); `UNDO_BUY` session-ID scoping, `cashDeducted`, share guard, non-eviction, idempotent `START_SESSION` (`P0-2`); `currentStepIndex: number | null`, `SELECT_STEP`, pill-tap rules, Mermaid semicolon fix (`P0-3`); `< $1.00` warning + `10,000` iteration cap (`P0-4`); CSP, `no-referrer`, `?token=` redaction, Clear API Key, shared-origin risk note (`P0-5`); merge-on-refresh + `SET_QUOTE_PROVIDER` cache clear (`P0-6`); `%BASE_URL%apple-touch-icon.png` + complete manifest (`P0-7`); canonical `src/domain/types.ts` + snapshot/parser/plan signatures (`P0-8`); full Structure editor rules (`P0-9`); complete `deploy.yml` + frozen `golden-parity.json` (`P0-10`); demo counts corrected `13 -> 12/8/8` (`P0-11`); §4.2 vs §10 Q3 draft wording resolved (`P0-12`).
- **P1 resolved (21/21):** Removed `+ Number.EPSILON` & aligned loop precision with Python; guarded `investibleValue <= 0`; completed YAML edge-case table & `holdings: {}` export; tagged TS-only rules vs Python parity; strict `< 0.001` weight check; exact Python-verified demo wireframes (`VTEB × 80`, `VYMI × 32`, `VSS × 8`, `VOO × 1`); Finnhub `t`, `AbortController`, `Promise.allSettled`; pure reducer + sync `dispatch` write; iOS storage silo warning & `registerType: 'prompt'`; mid-session guard matrix & `storage` listener; shared validator & redacted inline recovery screen; strict currency parser; §3 glossary & Swedroe 5/25 display note; Onboarding no-key flow; complete reducer catalog + ID fallback; `InvestView` cash editing; UI state/copy table; Vitest config & expanded test matrix; canonical tab names; relocated diagram & `SITEMAP.md` polish; non-conflicting OOP/provider trims (kept `BuyingSession.id` and `assetClassPath`).
- **P2 resolved (12/12):** Expanded acronyms on first use; 350ms double-tap guard & `overflow-x-auto` pills; dropped Holdings search box, added `BandBar` `aria-label` & inclusive bounds; static clock timestamp & shared `YamlImportPanel`; `noUncheckedIndexedAccess` snippets; `BRK.B` encoding; `test_asset_class.py` & `transaction.py` citations; formatting, filename, and `investibleValue` spelling normalization; `dist/` asset-path CI smoke check.

---

## 12. v1.1 Polish & UX Upgrades Addendum (2026-12-20)

This addendum records the approved v1.1 UX polish and testability upgrades while preserving all v1 constraints (100% static GitHub Pages, iOS PWA `390×844` baseline, buy-only accumulation, `localStorage`-only, ETF-only, no personal data or API keys committed).

1. **iOS PWA Status Bar & Safe-Area Header Fix:**
   - Switch `<meta name="apple-mobile-web-app-status-bar-style">` from `black-translucent` to `default` and add `<meta name="mobile-web-app-capable" content="yes" />` in `index.html` to eliminate iOS's forced progressive top status-bar blur overlapping the header.
   - Align dark `<meta name="theme-color">` and PWA manifest `theme_color` to `#020617` (matching dark body background) and manifest `background_color` to `#f8fafc`.
   - Introduce shared safe-area CSS variables in `src/index.css` (`--safe-top`, `--safe-bottom`, `--bottom-nav-height: calc(56px + var(--safe-bottom))`), update `.safe-top` to `calc(var(--safe-top) + 1rem)`, and render a fixed `.status-bar-shield` strip covering `var(--safe-top)` in matching light/dark background colors so scrolled content never bleeds behind the status bar / Dynamic Island.
   - *Upgrade note:* On iOS, Home Screen web app meta tags are cached at install time — delete and re-add the existing Home Screen icon to apply the updated status-bar style.

2. **Top-Level 5-Tab Bottom Navigation (`Invest` · `Portfolio` · `Holdings` · `History` · `Settings`):**
   - **Approved choice:** Extract Settings into its own 5th bottom navigation tab (thumb-friendly, standard iOS HIG up to 5 tabs, zero top-header clutter) using `flex-1 min-w-0` tab buttons at `text-[11px] whitespace-nowrap` inside a fixed `56px` bar (`var(--bottom-nav-height)`).
   - `HistoryView` becomes a dedicated, single-purpose read-only buy log tab (segmented control removed).
   - `SettingsView` houses Quote Provider, Finnhub API Key, iOS Home Screen status card, and Data & Reset controls.

3. **Guided Buying 1-Tap Copy Ticker:**
   - Make the prominent ticker symbol on the `GuidedBuyingView` step card a 1-tap copy button (`Copy` → `Check` + `"Copied!"` feedback for `1.5s`, resetting on step change) with a Clipboard API + `execCommand('copy')` fallback and a fixed-height micro-caption (`"Tap ticker to copy"` / `"Copied!"`) to avoid layout shift.
   - Keep 1-tap `Mark Bought (+N)` unchanged (no fill-price entry, inline share editing, or deposit tracker).
   - Position the ephemeral Undo toast using `calc(var(--bottom-nav-height) + 0.75rem)` so it cleanly clears the bottom nav and iOS home indicator.

4. **Invest Tab Sticky "Start Guided Buying" CTA Bar:**
   - **Approved choice:** Dock a fixed sticky CTA bar directly above `BottomNav` (at `bottom: var(--bottom-nav-height)`) whenever a buyable plan exists and cash is not being edited.
   - Keep the button visible and reachable with one thumb even when the Buy Plan Preview lists 6–8 tickers, showing the ticker count and estimated total spend alongside `"Start Guided Buying"`.
   - Add bottom clearance (`pb-24`) to `InvestView` while the sticky bar is shown, and raise `UpdatePromptToast` above the sticky bar on the Invest tab.

5. **Automated Mobile E2E Verification (`npm run test:e2e`):**
   - Add a lightweight Playwright mobile (`390×844`, `deviceScaleFactor: 2`, `isMobile`, `hasTouch`) test suite (`e2e/mobile-flow.spec.ts`) running against the local Vite dev server with the Demo Portfolio and `MockQuoteProvider`.
   - Verify onboarding, 4-ticker demo plan, 7-ticker sticky CTA above-the-fold visibility, 1-tap Copy Ticker clipboard contents, Guided Buying reload persistence and undo, Portfolio manual price override, Holdings inline edit + YAML export, dedicated read-only History, top-level Settings, dark-mode metadata/colors, zero console/page errors, zero horizontal overflow, and screenshot captures under `test-results/screenshots/`.

---

## 13. v1.2 Multi-Account Support Addendum (2026-12-22)

This addendum records the approved **v1.2 Multi-Account Support** architecture ahead of the v1.3 Visual Target-Weight & Hierarchy Editor. All existing constraints remain in effect (100% static GitHub Pages, iOS PWA `390×844` baseline, buy-only accumulation, `localStorage`-only, ETF-only, no personal data or API keys committed).

1. **Data Model (`AppStateV2`, `schemaVersion: 2`):**
   - Stored on the existing `asset_allocation_web:v1` `localStorage` key (no hidden zombie backup key).
   - Each `Account` owns `{ id, name, portfolio, activeSession, history }` — strictly isolated per account across **Invest**, **Portfolio**, **Holdings**, **Guided Buying**, and **History** (no combined household view).
   - `quotes`, `manualPrices`, and `settings` (`quoteProvider`, `finnhubApiKey`, `dismissedInstallBanner`) are shared globally across all accounts. `SET_QUOTE_PROVIDER` is blocked if *any* account has an active buying session; `pruneManualPrices` retains tickers referenced by *any* account.
   - `UPDATE_HOLDING_SHARES` accepts an optional `accountId` so an unmount flush when switching accounts always targets its originating account.

2. **Automatic v1 → v2 Migration:**
   - On load, `schemaVersion: 1` payloads are validated and upgraded in place into `AppStateV2`. A non-null v1 `portfolio` becomes Account #1 (`id: 'account-default'`, `name: 'My Portfolio'`, renameable anytime), preserving `activeSession`, `history`, `quotes`, `manualPrices`, and `settings` with zero data loss, and is immediately persisted back to `localStorage`.

3. **Header Account Switcher & `AccountSwitcherSheet`:**
   - A top utility bar above the active view renders a compact left-aligned switcher pill (`My Portfolio ▾`) and the global quote-provider badge (`Mock Quotes` / `Finnhub Live`) on the right, keeping the 5-tab `BottomNav` uncluttered.
   - Tapping the switcher opens `AccountSwitcherSheet` to switch accounts, rename inline, delete (with confirmation), or **`+ Add Account`** via YAML import or a Demo Portfolio (where v1.3's Visual Editor will plug in).
   - Active views are keyed by `activeAccount.id` so local edit state resets cleanly on switch, and switching/adding automatically refreshes quotes if the newly active account is missing required prices.

4. **Backups (Per-Account YAML + All-Accounts JSON):**
   - **Per-account YAML:** Exports remain 100% compatible with Python `PortfolioLoader`, downloading as `<account-slug>-YYYY-MM-DD.yaml`.
   - **All-Accounts Backup (`.json`) in Settings:** 1-tap **Download Backup (.json)** exports `BackupPayloadV2` (`app`, `schemaVersion: 2`, `exportedAt`, `accounts`, `activeAccountId`, `manualPrices`, `quoteProvider`) — strictly excluding `finnhubApiKey` and cached `quotes`. **Restore Backup (.json)** validates the payload (also accepting migrated v1 JSON while ignoring any `finnhubApiKey`) and shows a confirmation dialog listing accounts before replacing local data.

---

## 14. v1.3 Visual Target-Weight & Allocation Editor Addendum (2026-12-23)

This addendum records the approved **v1.3 Visual Target-Weight & Allocation Editor** while preserving all existing constraints (100% static GitHub Pages, iOS PWA `390×844` baseline, buy-only accumulation, `localStorage`-only `AppStateV2`, ETF-only, no personal data or API keys committed, and 100% round-trip compatibility with Python `PortfolioLoader` YAML).

1. **Entry Points:**
   - **`Portfolio` tab → top-right `Edit` button:** Launches edit mode for the active account's hierarchy, relative weights, and ticker preference order (available across `ok`, `missing`, and `zero` states; disabled with an amber guard banner while that account has an active buying session).
   - **`AccountSwitcherSheet` → `+ Add Account` → Build Visually:** Launches create mode with starter templates or blank portfolio plus Account Name and optional starting Cash Balance / Cash Target.
   - **`OnboardingView` → Build Visually:** Launches create mode directly during initial setup without requiring an existing YAML file.

2. **Full-Screen Drill-Down Mobile UX (`390×844`):**
   - Full-screen editor hides `BottomNav` and the global account-switcher bar while open, retaining `.status-bar-shield` and `.safe-top`.
   - Sticky top bar provides `Cancel` (with `ConfirmDialog` discard guard when dirty), title (`Edit Allocation` / `New Account`), **Full Tree Preview** toggle, and primary `Save` / `Create Account` button.
   - Breadcrumb drill-down (`Total › Equity › US Equity › Leaf Name`) edits one level's direct children at full width with a single 100% progress bar and remaining-% indicator; tapping a group drills into its children and tapping a leaf drills into its full-width Leaf & Tickers screen.
   - **Full Tree Preview** modal renders the full indented hierarchy (relative %, effective % of total, ordered tickers, and validation error badges); tapping any node jumps straight to it in the editor.

3. **Relative-per-Level Weight Model & Lossless YAML Conversion (`src/domain/allocationEditor.ts`):**
   - Each `DraftNode` (`DraftLeafNode` / `DraftCompositeNode`) stores a stable `id`, `name`, and `relativeWeightPct` (`(0, 100]`, summing to `100%` within `LEVEL_WEIGHT_TOLERANCE_PCT = 0.05` at every level).
   - Numeric `%` inputs (`inputMode="decimal"`, no sliders) display derived effective `% of total` alongside each row and pair with **Evenly allocate** and **Normalize to 100%** (Hamilton largest-remainder distribution to exact `100%`).
   - `configToDraft` converts absolute leaf `targetWeight` values into nested relative percentages; `draftToAssetClasses` compiles back to absolute leaf `target_weight` values rounded to 6 decimal places (`roundWeight`), keeping `PortfolioConfig`, `investExcessCash()`, and Python YAML export 100% compatible (e.g., `90% Equity` × `70% US / 30% Intl` + `10% Cash Equivalent` → `0.63 / 0.27 / 0.1`).

4. **Tree Reorganization & Ticker Preference Ordering:**
   - **Wrap / Group existing items:** Multi-select mode (`Group items`) wraps 1+ siblings into a new parent group holding their combined weight and losslessly rescales wrapped children to `100%` (4-dp Hamilton distribution).
   - **Move:** Per-node `⋯` menu (`NodeActionsSheet`) moves a node to any valid parent (excluding self and descendants) while leaving sibling weights untouched so the user can rebalance with 1-tap `Normalize to 100%` or `Evenly allocate`.
   - **Ungroup / Flatten** (composites) splices children into the parent with scaled weights; **Convert to Group** (leaves) wraps a leaf's tickers into a 100% child leaf.
   - Leaf editor manages preference-ordered tickers (`#1 BUY` badge, held-share count badge, `Make #1`, `↑` / `↓`, add, remove, and 1-tap `Move from "<Other Leaf>"` when reclassifying an existing ticker across leaves).

5. **Starter Templates & Optional Cash (`src/domain/templates.ts`):**
   - Create mode opens on a template picker: **3-Fund Portfolio (80/20)**, **2-Fund Global (70/30)**, **Equity + Cash Equivalent (90/10)**, and **Blank Portfolio**.
   - Root `Total` level in create mode includes **Account Name** and an optional compact **Starting Cash Balance & Cash Target** (`No target` toggle, defaulting to `$0` / `null`) card.

6. **Safety, State & Persistence:**
   - Draft-only editing until Save/Create; `UPDATE_PORTFOLIO_STRUCTURE` in `src/state/reducer.ts` validates the compiled `PortfolioConfig`, blocks updates while the target account has an active buying session, and prunes unused `manualPrices` across accounts.
   - Held shares (`shares > 0`) are preserved automatically when tickers move across leaves in the same draft; saving when any held ticker would be dropped triggers a destructive `ConfirmDialog` listing each dropped ticker and share count.
   - Saving or creating an account automatically invokes `maybeRefreshForPortfolio` to fetch quotes for newly added required tickers.

7. **Verification:**
   - DAMP-over-DRY Vitest suites in `src/domain/__tests__/allocationEditor.test.ts` and `src/state/__tests__/reducer.test.ts`.
   - Playwright mobile (`390×844`) E2E coverage in `e2e/mobile-flow.spec.ts` validating visual account creation, relative-to-YAML compilation, wrap/move/reorder flows, Full Tree Preview jump navigation, held-share drop guard, active-session lock, and screenshots under `test-results/screenshots/`.
