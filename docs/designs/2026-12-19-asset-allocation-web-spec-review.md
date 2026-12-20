# Synthesized EGM Goldfish Review Report

**Target:** [2026-12-19-asset-allocation-web-spec.md](./2026-12-19-asset-allocation-web-spec.md) and [SITEMAP.md](./SITEMAP.md)  
**Review Date:** 2026-12-19  
**Reviewers (6 completed):** `egm-comprehension`, `egm-zoom-out`, `egm-structural`, `egm-design`, `egm-implementation-readiness`, `egm-codebase-details`

---

## Executive Verdict

**Verdict: Revise before implementation (Not Ready to Code).**

The raw reports contained **16 P0 / 41 P1 / 38 P2** findings, deduplicated below into **12 P0 / 21 P1 / 12 P2** distinct items. The core architecture aligns with all 7 locked user requirements, so no pivot is needed—however, the draft had real blockers that would fail on day one:

1. **Reference-portfolio deadlock:** Finnhub free `/api/v1/quote` does not support mutual funds (`FNILX`, `FISVX`).
2. **State & math bugs:** broken `UNDO_BUY` cash/session invariants, incomplete Guided Buying `Summary`/`SELECT_STEP` state machine, unbounded buy-loop freeze on tiny prices, and broken `+ Number.EPSILON` rounding.
3. **Contradictions & missing contracts:** wrong demo ticker counts (`13/13` vs actual `12` referenced / `8` held / `8` required), mismatched wireframe math, missing canonical TS interfaces, unspecified Structure-editor composite behavior, incomplete CI/CD `deploy.yml` (no frozen parity fixture), and §4.2 vs §10 Q3 draft wording.
4. **Origin/PWA traps:** shared GitHub Pages `localStorage` without CSP/token hygiene, Safari vs Home Screen storage silos, and hardcoded prod `apple-touch-icon` path breaking local dev.

*(Two `egm-zoom-out` cuts conflict with user-locked requirements—Structure editor and History Undo—and are kept in the revised spec with complete safety invariants, while surfaced in **Reviewer Tensions** for explicit user sign-off.)*

---

## Deduplicated Findings Table

### P0 — Blockers (12)

| # | Finding | Contributing Reviewers | Resolution Summary |
| :--- | :--- | :--- | :--- |
| P0-1 | **Finnhub free tier rejects mutual funds (`FNILX`, `FISVX`) & `403` batch handling** — deadlocks reference portfolio; `SPY` test connection passes falsely; Mock hides it. | `design` (P0), `impl` (P0) | Map HTTP `403` to per-ticker `UNSUPPORTED_SYMBOL` (only `401` short-circuits batch). Make per-ticker manual price/NAV override with timestamp (`{ price, updatedAt, note? }`) first-class and skip auto-fetch for manual-mode tickers. |
| P0-2 | **`UNDO_BUY` & `START_SESSION` invariants broken** — wrong cash restoration trigger, phantom cash on clamp, silent share clamping, active entries evicted at 500-cap, unguarded `START_SESSION`. | `design` (P0), `impl` (P1) | Gate cash restore strictly on `activeSession !== null && entry.sessionId === activeSession.id` (not active tab); store actual `cashDeducted` (`prevCash - nextCash`); warn/block when `currentShares < entry.shares`; never evict active-session entries; make `START_SESSION` a no-op if `activeSession !== null`. |
| P0-3 | **Guided Buying state machine incomplete & broken Mermaid syntax** — `Summary` unrepresentable, `SELECT_STEP` missing from reducer table, pill-tap behavior undefined, semicolons in `stateDiagram-v2`. | `struct` (P0), `impl` (P0), `comp` (P1), `design` (P2) | Make `BuyingSession.currentStepIndex: number \| null` (`null` = `Summary`). Add `SELECT_STEP`; specify bought/skipped pill-tap behavior; allow `MARK_BOUGHT` from `'skipped'` and Undo on bought pills from Summary. Remove semicolons from Mermaid transition labels. |
| P0-4 | **Unbounded loop / browser freeze on tiny/typoed prices** — e.g., `$0.0001` spins `investExcessCash()`. | `design` (P0) | Warn/confirm prices `< $1.00` and enforce a hard iteration cap (`10_000`) in `computeBuyPlan()`. |
| P0-5 | **GitHub Pages shared-origin security & token hygiene** — `mattdudys.github.io/*` shares `localStorage` across repos; missing CSP, `referrerPolicy`, token sanitization, Clear API Key button. | `design` (P0) | Add CSP `<meta>` tag, `referrerPolicy: 'no-referrer'`, strip `?token=` from errors/logs, add Clear API Key button, and exclude API key from recovery dumps. |
| P0-6 | **Quote refresh merge/replace & provider-switch cache isolation** — transient errors wiping good quotes; Mock prices leaking into live mode. | `design` (P0), `impl` (P0) | Merge-on-refresh (preserve last good quote on transient error), track per-ticker errors, show oldest required quote timestamp. On `SET_QUOTE_PROVIDER`, clear `quotes` while preserving `manualPrices` (clear `manualPrices` on `LOAD_DEMO`). |
| P0-7 | **Dev/prod PWA asset path & incomplete manifest** — `/asset-allocation-web/apple-touch-icon.png` breaks Vite dev `base: '/'`; missing manifest fields. | `impl` (P0), `struct` (P1), `design` (P1), `code` (P2) | Use `%BASE_URL%apple-touch-icon.png`. Add `icons`, `includeAssets`, `theme_color`, `background_color`, and `<title>`. Deduplicate `start_url`/`scope` in §7.8. |
| P0-8 | **Missing canonical TS interfaces & type-ownership drift** — `PortfolioConfig` used in §3 before defined in §6.1; `types.ts` vs `schema.ts` conflict; missing snapshot/parser/plan contracts. | `impl` (P0), `struct` (P1) | Make `src/domain/types.ts` single source of truth. Add `PortfolioConfig`, `AssetClassConfig`, `AssetClassSnapshot`/`HoldingSnapshot`/`PortfolioSnapshot`, `YamlParseResult`, `EffectivePricesResult`, and `computeBuyPlan` preconditions. |
| P0-9 | **Structure editor nested composite behavior unspecified** — ambiguous Save/Discard and tree-mutation rules. | `impl` (P0) | Specify buffered Save/Discard, composite Rename/Delete/Add Subgroup, leaf Add/Delete, ticker Add/Remove/Reorder, and duplicate/empty guards. *(See Tension #1.)* |
| P0-10 | **CI/CD `deploy.yml` incomplete & no frozen parity fixture** — `~/asset-allocation` does not exist in CI. | `impl` (P0), `design` (P2) | Add `permissions`, `concurrency`, `environment`, `checkout@v4`, `setup-node@v4`, `pull_request` verify-only job, `format:check`, personal-YAML guard, `dist/` asset-path smoke check, and commit frozen `golden-parity.json`. |
| P0-11 | **Demo portfolio ticker-count contradiction** — claims `13/13`; actual demo YAML has **12 referenced / 8 held / 8 required** (stale `"VTI"` in `tests/test_portfolio_loader.py`). | `struct` (P0), `code` (P0), `comp` (P1) | Update all counts to `12 / 8 / 8` and clarify that `17 -> 13` is a separate hypothetical example. |
| P0-12 | **Draft wording contradiction (§4.2 vs §10 Q3)** — inline `(or preserved? **Decision:** ...)` contradicts open question. | `struct` (P0), `comp` (P2), `impl` (P2) | Remove draft wording and cleanly record proposed defaults vs user sign-off items. |

### P1 — Major (21)

| # | Finding | Contributing Reviewers | Resolution Summary |
| :--- | :--- | :--- | :--- |
| P1-1 | **Rounding contradiction & broken `+ Number.EPSILON`** | `comp`, `code`, `impl`, `design` | Match Python `holding.py:80` (raw `shares += 1` inside loop). Remove `+ Number.EPSILON`. Define `BuyPlan` rounded-sum reconciliation. |
| P1-2 | **`computeBuyPlan()` throws when `investibleValue <= 0`** | `code` | Guard `investibleValue <= 0` cleanly without calling `snapshot()`. |
| P1-3 | **Unspecified `PortfolioLoader` YAML edge cases & round-trip rules** | `code`, `impl`, `struct`, `comp`, `design`, `zoom` | Document exact validation table, emit `holdings: {}` when zero held, explain `cash_target: null` vs `0.0` fidelity, add `snake_case` ↔ `camelCase` mapping note, drop orphans with warning showing share counts, prune stale `manualPrices` on import, trim names, reconcile demo cash (`3500.0`). |
| P1-4 | **TS-only invariants misattributed to Python** | `code`, `struct`, `impl` | Label TS-only stricter rules explicitly instead of citing Python parity. |
| P1-5 | **Structure editor weight-sum tolerance mismatch** | `code` | Align to strict `Math.abs(sum - 1.0) < 0.001` (`portfolio.py:35`). |
| P1-6 | **Wireframe state & exact-parity math mismatch** | `comp`, `struct`, `code` | Update both wireframes to share one consistent state and exact Python-verified parity numbers. |
| P1-7 | **Finnhub `t` timestamp, CORS on errors, `AbortController`, `429` handling** | `design`, `impl`, `code`, `zoom` | Track Finnhub `t` market time; note CORS verification for error codes; cancel prior refresh via `AbortController` & abort siblings on `401`; use `Promise.allSettled` + explicit `429` message (no retry stampede). |
| P1-8 | **React 19 StrictMode reducer purity vs sync `localStorage` write** | `design` | Keep `reducer.ts` pure; persist synchronously in `dispatch` wrapper via `stateRef`. |
| P1-9 | **iOS PWA storage silos & update lifecycle** | `design` | Warn users to install before importing; refine "durable storage" wording; use `registerType: 'prompt'` (defer reload while `activeSession !== null`); dark-mode `theme-color`/status bar; flush inline share edits on unmount/tab switch. |
| P1-10 | **Mid-session guards, `Load Demo` confirmation & multi-tab sync** | `design`, `impl`, `comp` | Enumerate exact blocked actions during active session; add `ConfirmDialog` for `Load Demo` when `portfolio !== null`; listen to `storage` event. |
| P1-11 | **Shared domain validator & safe recovery dump** | `design`, `zoom`, `comp` | Share one validator across YAML import, Structure editor, and `storage.ts`. Replace hidden `corrupt_backup` zombie key with inline copyable recovery box (excluding API key). |
| P1-12 | **Currency/decimal paste parsing hazard** | `design` | Specify strict parser stripping `$`, whitespace, and valid grouping commas (never `parseFloat("3,500.00")`). |
| P1-13 | **Conceptual glossary, Swedroe 5/25 & secondary holdings clarity** | `comp` | Add §3 glossary (`cashTarget`, `excessCash`, `investibleValue`, `fractionalDeviation`); define Swedroe 5/25 inline (display-only, NOT a buy filter); explain legacy/tax-locked secondaries and fix "fallback tickers" wording. |
| P1-14 | **Onboarding post-import flow without API key** | `comp` | Specify next screen/CTA when YAML is imported during Onboarding with no Finnhub key. |
| P1-15 | **Incomplete reducer action catalog & HTTP LAN ID fallback** | `impl` | Document all remaining reducer actions and add non-secure-context ID fallback. |
| P1-16 | **`InvestView` cash editing & `cashTarget` location** | `impl` | Specify read-only + Edit → Save/Cancel, validation, and where `cashTarget` is edited. |
| P1-17 | **Missing UI state & copy specs** | `impl` | Add concise behavior table covering `PriceOverrideSheet`, empty API key CTA, in-flight cancel, per-error-code copy, empty states, `schemaVersion > 1` read-only recovery, `BandBar` scaling, clipboard fallback, export filename, `finnhubApiKey` save behavior. |
| P1-18 | **Vitest config & missing test specs** | `impl` | Specify Vitest `environment` & `package.json` scripts; add `rounding.test.ts`, `snapshot.test.ts`, `demoPortfolio.test.ts`, `mockProvider.test.ts`, `storage.test.ts`, and expand `finnhubProvider.test.ts` & `reducer.test.ts`. |
| P1-19 | **Inconsistent Tab 3 & Tab 4 names** | `struct`, `impl` | Standardize canonical nav labels (**Invest / Portfolio / Holdings / History**) and section titles across spec & wireframes. |
| P1-20 | **Spec layout, premature tree entry & `SITEMAP.md` polish** | `struct`, `comp`, `zoom` | Relocate §3.6 diagram to Architecture section, mark review doc cleanly, add `Status` column + trailing newline to `SITEMAP.md`. |
| P1-21 | **Non-conflicting OOP & `QuoteProvider` simplifications** | `zoom` | Keep `Holding.price > 0` (filter unheld secondaries before constructing `Portfolio`), drop unused fields (`ask`, `Holding.name`, `BuyTransaction.type`/`amount`, `BuyingSession.startedAt`/`startingCash`/`cashTarget`, `SessionStep.id`, `BuyPlan.rawTransactions`, `AppStateV1.lastUpdatedAt`), slim `QuoteProvider` (`previousClose`, `label`/`requiresApiKey`, Mock `0ms` default delay). Keep `BuyingSession.id` & `assetClassPath` (Tension #3). |

### P2 — Nits & Polish (12)

| # | Finding | Contributing Reviewers | Resolution Summary |
| :--- | :--- | :--- | :--- |
| P2-1 | Expand jargon/acronyms on first mention (`DRIP`, `DAMP over DRY`, `Timsort`, CORS simple request, `credentials: 'omit'`, `standalone mode`, `lazy-rebalancing`, `PortfolioLoader`). | `comp` | Add concise parenthetical definitions on first use. |
| P2-2 | Guided Buying interaction polish (double-tap guard, step-pill overflow, `CANCEL_SESSION` clarity). | `design`, `struct` | Add 350ms transition guard on `Mark Bought`, `overflow-x-auto` on pills, clarify `CANCEL_SESSION`. |
| P2-3 | Holdings/Portfolio density & a11y (390px density, drop search input, show 0-share secondaries, 0→>0 quote warning, `BandBar` `aria-label` & inclusive bounds). | `zoom`, `design`, `impl` | Tighten density, drop search box, show all tickers, flag 0→>0 needing quote, add `aria-label` + inclusive band note. |
| P2-4 | Static timestamp (`Updated 10:42 AM`) & shared `YamlImportPanel`. | `zoom` | Avoid ticking `setInterval`; reuse one `YamlImportPanel` across Onboarding & Holdings. |
| P2-5 | `noUncheckedIndexedAccess: true` vs `[0]` snippets. | `code` | Guard indexed access in code snippets. |
| P2-6 | `BRK.B` URL encoding & `testConnection` signature. | `impl`, `struct` | Use `encodeURIComponent(ticker)` and explicit `apiKey` arg (or reuse `fetchQuotes(['SPY'], apiKey)`). |
| P2-7 | `previousClose` finite check & meaning. | `struct`, `comp` | Dropped alongside P1-21. |
| P2-8 | Minor clarifications (`source: 'manual'`, malformed JSON error code, staleness timestamp, composite `target_weight`, 6 dp example, `dismissedInstallBanner` scope, ephemeral toast behavior, `Portfolio.holding()`). | `comp`, `impl` | Add 1-line clarifications. |
| P2-9 | Minor doc drift (`transaction.py`, `SessionStep`, `AppSettings`, TS-only modules, extra snapshot fields, `test_asset_class.py` `sell` fallback). | `struct`, `code` | Sync §2.2/§3.1 tables and test citations. |
| P2-10 | Formatting & naming consistency (price naming, `.yaml`/`.yml`, blank lines after headings/before tables, §5.1 header symmetry). | `struct` | Normalize across document. |
| P2-11 | `investibleValue` vs `investable_value` spelling footnote. | `struct`, `code` | Add 1-line note. |
| P2-12 | CI `dist/` asset-path smoke check. | `design` | Add step inside `deploy.yml`. |

---

## Reviewer Tensions to Note

1. **Structure Editor (`egm-zoom-out` vs Locked Req #5 & `egm-implementation-readiness`):** Kept in the revised spec with complete minimal rules (`P0-9`, `P1-5`) because the user explicitly asked for target/ticker config. Flagged for optional v1 deferral if the user prefers `Holdings | YAML` only.
2. **Post-Session History Undo (`egm-zoom-out` vs Locked Req #6 & `egm-design`):** Kept in the revised spec with all 5 safety invariants (`P0-2`) because the user explicitly asked for History with Undo. Flagged for optional v1 deferral if active-session Undo only is preferred.
3. **`BuyingSession.id` & `GroupedBuyOrder.assetClassPath` (`egm-zoom-out` vs `egm-design`):** **Kept both** (`BuyingSession.id` prevents wrong-session cash restoration on Undo; `assetClassPath` prevents duplicate leaf-name collisions). All other unused fields trimmed.
4. **Finnhub `testConnection()` & `429` Handling (`egm-zoom-out` vs `egm-design`):** Reuses `fetchQuotes(['SPY'], apiKey)` with UI copy clearly stating it validates the *API key and browser CORS* (not mutual fund support). Uses `Promise.allSettled` with explicit `429` retry guidance (no retry stampede).
5. **Strictly Positive `Holding.price` vs 0-Share Secondary Tickers (`egm-zoom-out` vs `egm-codebase-details` & `egm-implementation-readiness`):** Domain `Holding` keeps `price > 0` (matching Python `holding.py`) by filtering out unheld secondary tickers *before* constructing `Portfolio`, while the **Holdings** tab still renders all 0-share secondary tickers for editing.
6. **`corrupt_backup` Key (`egm-zoom-out` vs `egm-design` & `egm-comprehension`):** Replaced the hidden zombie `localStorage` key with an inline copyable recovery box that explicitly redacts `settings.finnhubApiKey`.

---

## Resolution Status

All 12 P0, 21 P1, and 12 P2 findings have been incorporated into the revised [2026-12-19-asset-allocation-web-spec.md](./2026-12-19-asset-allocation-web-spec.md). See the spec's **Review History & Resolutions** section for the itemized summary.
