import { expect, test, type Page } from '@playwright/test';

async function expectNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasOverflow).toBe(false);
}

async function expectInputsPreventIosZoom(page: Page) {
  const undersized = await page.evaluate(() => {
    const selector =
      "input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file']):not([type='hidden']), textarea, select";
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0
        );
      })
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id,
        ariaLabel: el.getAttribute('aria-label'),
        fontSize: parseFloat(getComputedStyle(el).fontSize),
      }))
      .filter((item) => item.fontSize < 16);
  });
  expect(undersized).toEqual([]);
}

async function expectNavTabsFitViewport(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(nav).toBeVisible();
  const buttons = nav.getByRole('button');
  await expect(buttons).toHaveCount(5);

  const metrics = await nav.evaluate((el) => {
    const navRect = el.getBoundingClientRect();
    const btns = Array.from(el.querySelectorAll('button')).map((btn) => {
      const r = btn.getBoundingClientRect();
      return {
        label: btn.textContent?.trim() ?? '',
        left: r.left,
        right: r.right,
        height: r.height,
        scrollWidth: btn.scrollWidth,
        clientWidth: btn.clientWidth,
      };
    });
    return {
      navLeft: navRect.left,
      navRight: navRect.right,
      navScrollWidth: el.scrollWidth,
      navClientWidth: el.clientWidth,
      viewportWidth: window.innerWidth,
      btns,
    };
  });

  expect(metrics.navScrollWidth).toBeLessThanOrEqual(metrics.navClientWidth);
  for (const btn of metrics.btns) {
    expect(btn.left).toBeGreaterThanOrEqual(metrics.navLeft - 1);
    expect(btn.right).toBeLessThanOrEqual(metrics.viewportWidth + 1);
    expect(btn.scrollWidth).toBeLessThanOrEqual(btn.clientWidth + 1);
    expect(btn.height).toBeGreaterThanOrEqual(44);
  }
}

test('mobile full flow: demo portfolio, sticky CTA with 7 tickers, copy/buy/reload/undo, 5 tabs (light)', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'light',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  // 1. Onboarding
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Asset Allocation' })).toBeVisible();
  await expect(page.getByText('Add to Home Screen')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/01-onboarding-light.png' });
  await page.getByRole('button', { name: 'Paste or Upload YAML' }).click();
  await expectInputsPreventIosZoom(page);

  // 2. Load Demo Portfolio -> Invest tab (4 tickers)
  await page.getByRole('button', { name: 'Load Demo Portfolio' }).click();
  await expect(page.getByRole('heading', { name: 'Invest' })).toBeVisible();
  await expect(page.getByText('Mock Quotes')).toBeVisible();
  await expect(page.getByText(/Quotes: 8\/8/)).toBeVisible();
  await expect(page.getByText(/Largest \$ first · 4 tickers/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNavTabsFitViewport(page);

  const ctaButton = page.getByRole('button', { name: /Start Guided Buying/i });
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(ctaButton).toBeVisible();
  const demoCtaBox = await ctaButton.boundingBox();
  const navBox = await nav.boundingBox();
  expect(demoCtaBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  expect(demoCtaBox!.y).toBeGreaterThanOrEqual(0);
  expect(demoCtaBox!.y + demoCtaBox!.height).toBeLessThanOrEqual(navBox!.y + 1);
  await page.screenshot({ path: 'test-results/screenshots/02-invest-demo-light.png' });

  // 3. Edit cash to $50,000 -> verify 7 tickers & sticky CTA still reachable without scrolling
  await page.getByRole('button', { name: 'Edit' }).click();
  await expectInputsPreventIosZoom(page);
  await page.locator('#cash-input').fill('50000');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Largest \$ first · 7 tickers/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const stickyCtaBox = await ctaButton.boundingBox();
  expect(stickyCtaBox).not.toBeNull();
  expect(stickyCtaBox!.y).toBeGreaterThanOrEqual(0);
  expect(stickyCtaBox!.y + stickyCtaBox!.height).toBeLessThanOrEqual(844);
  expect(stickyCtaBox!.y + stickyCtaBox!.height).toBeLessThanOrEqual(navBox!.y + 1);

  await page.getByRole('button', { name: /Before → After Allocation/i }).click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/03-invest-7tickers-light.png' });

  // 4. Restore cash to $10,000 (4-ticker demo plan)
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#cash-input').fill('10000');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Largest \$ first · 4 tickers/)).toBeVisible();

  // 5. Guided Buying: verify Step 1 + 1-tap Copy Ticker
  await ctaButton.click();
  await expect(page.getByRole('heading', { name: 'Guided Buying' })).toBeVisible();
  await expect(page.getByText('Step 1 of 4')).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/04-guided-buying-light.png' });

  await page.getByRole('button', { name: 'Copy ticker VTEB' }).click();
  await expect(page.getByText('Copied!')).toBeVisible();
  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText).toBe('VTEB');

  // 6. Mark Bought (+83) -> Undo toast + advance to VYMI -> reload persistence
  await page.getByRole('button', { name: 'Mark Bought (+83)' }).click();
  await expect(page.getByText('Bought 83 VTEB')).toBeVisible();
  await expect(page.getByText('Step 2 of 4')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Guided Buying' })).toBeVisible();
  await expect(page.getByText('Step 2 of 4')).toBeVisible();
  await expect(page.getByRole('button', { name: /1\s*VTEB\s*completed/i })).toBeVisible();

  // 7. Tap VTEB pill -> Undo Buy -> confirm cash restored -> Mark Bought again -> Cancel session
  await page.getByRole('button', { name: /1\s*VTEB\s*completed/i }).click();
  await expect(page.getByRole('button', { name: 'Undo Buy' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo Buy' }).click();
  await expect(page.getByText('Cash est: $10,000.00')).toBeVisible();
  await page.getByRole('button', { name: 'Mark Bought (+83)' }).click();
  await expect(page.getByText('Step 2 of 4')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'End Session' }).click();
  await expect(page.getByRole('heading', { name: 'Invest' })).toBeVisible();

  // 8. Portfolio tab: BandBar aria-label, collapse/expand, manual price override
  await nav.getByRole('button', { name: 'Portfolio' }).click();
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(page.getByText('Total Value')).toBeVisible();
  const bandBars = await page.locator('[aria-label*="target"][aria-label*="band"]').count();
  expect(bandBars).toBeGreaterThan(0);

  await page
    .getByRole('button', { name: /Equity/i })
    .first()
    .click();
  await expect(page.getByText('US Large Cap Blend')).toBeHidden();
  await page
    .getByRole('button', { name: /Equity/i })
    .first()
    .click();
  await expect(page.getByText('US Large Cap Blend')).toBeVisible();

  await page.getByRole('button', { name: '$542.30/sh' }).click();
  await expectInputsPreventIosZoom(page);
  await page.getByLabel('Price ($)').fill('545');
  await page.getByLabel(/Note/i).fill('E2E override');
  await page.getByRole('button', { name: 'Save Override' }).click();
  await expect(page.getByText('Manual')).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/05-portfolio-light.png' });

  await page.getByRole('button', { name: '$545.00/sh' }).click();
  await page.getByRole('button', { name: 'Clear Override' }).click();
  await expect(page.getByText('Manual')).toBeHidden();
  await expectNoHorizontalOverflow(page);

  // 9. Holdings tab: inline share edit + YAML export reflects update
  await nav.getByRole('button', { name: 'Holdings' }).click();
  await expect(page.getByRole('heading', { name: 'Holdings' })).toBeVisible();
  await expectInputsPreventIosZoom(page);
  const vooInput = page.getByLabel('VOO shares');
  await vooInput.fill('55');
  await vooInput.blur();
  await page.getByRole('button', { name: 'YAML Import / Export' }).click();
  await expectInputsPreventIosZoom(page);
  const exportedYaml = await page.locator('textarea[readonly]').inputValue();
  expect(exportedYaml).toContain('VOO: 55');
  await expectNoHorizontalOverflow(page);

  // 10. History tab: single-purpose read-only log (no Settings segment inside)
  await nav.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await expect(page.getByText('Undone')).toBeVisible();
  await expect(page.getByText('+83 VTEB').first()).toBeVisible();
  await expect(page.locator('main').getByRole('button', { name: 'Settings' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/06-history-light.png' });

  // 11. Settings tab (5th bottom nav tab) — verify Backup & Restore All Accounts card
  await nav.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('Quote Provider')).toBeVisible();
  await expect(page.getByLabel('Finnhub API key')).toBeVisible();
  await expectInputsPreventIosZoom(page);
  await expect(page.getByText('Backup & Restore All Accounts')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Backup (.json)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore Backup (.json)' })).toBeVisible();
  await expect(page.getByText('Data & Reset')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/07-settings-light.png' });

  // 12. Multi-Account Switcher: rename Demo Portfolio -> Brokerage, add IRA via YAML, verify isolation
  await nav.getByRole('button', { name: 'Invest' }).click();
  const switcherPill = page.getByRole('button', { name: 'Switch account' });
  await expect(switcherPill).toContainText('Demo Portfolio');
  await switcherPill.click();
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/10-account-switcher-light.png' });

  await page.getByRole('button', { name: 'Rename Demo Portfolio' }).click();
  await expectInputsPreventIosZoom(page);
  await page.getByLabel('Account name').fill('Brokerage');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(switcherPill).toContainText('Brokerage');
  await expect(page.getByRole('dialog').getByText('Brokerage')).toBeVisible();

  await page.getByRole('button', { name: 'Add Account' }).click();
  await expectInputsPreventIosZoom(page);
  await page.locator('#new-account-name').fill('IRA');
  await page
    .locator('textarea')
    .fill(
      [
        'cash_value: 2500.0',
        'cash_target: 500.0',
        'holdings:',
        '  VTI: 10',
        '  VXUS: 10',
        'asset_classes:',
        '  - name: US Equity',
        '    target_weight: 0.7',
        '    holdings: ["VTI"]',
        '  - name: International Equity',
        '    target_weight: 0.3',
        '    holdings: ["VXUS"]',
      ].join('\n'),
    );
  await page.getByRole('button', { name: 'Validate & Preview' }).click();
  await page.getByRole('button', { name: 'Create Account' }).click();

  await expect(switcherPill).toContainText('IRA');
  await expect(page.getByText('$2,500.00')).toBeVisible();
  await expect(page.getByText(/Quotes: 2\/2/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await nav.getByRole('button', { name: 'History' }).click();
  await expect(page.getByText('No purchases logged yet.')).toBeVisible();

  await switcherPill.click();
  await page
    .getByRole('button', { name: /Brokerage/i })
    .first()
    .click();
  await expect(switcherPill).toContainText('Brokerage');
  await expect(page.getByText('+83 VTEB').first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('dark mode visual check & iOS header/theme-color metadata', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto('/');

  const statusBarStyle = await page
    .locator('meta[name="apple-mobile-web-app-status-bar-style"]')
    .getAttribute('content');
  const darkThemeColor = await page
    .locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')
    .getAttribute('content');
  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const bodyTouchAction = await page.evaluate(() => getComputedStyle(document.body).touchAction);

  expect(statusBarStyle).toBe('default');
  expect(darkThemeColor).toBe('#020617');
  expect(bodyBg).toBe('rgb(2, 6, 23)');
  expect(bodyTouchAction).toBe('manipulation');

  await page.getByRole('button', { name: 'Load Demo Portfolio' }).click();
  await expect(page.getByRole('heading', { name: 'Invest' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNavTabsFitViewport(page);
  await expect(page.getByTestId('sticky-buy-cta')).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/08-invest-dark.png' });

  await page.getByRole('button', { name: /Start Guided Buying/i }).click();
  await expect(page.getByRole('heading', { name: 'Guided Buying' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/09-guided-buying-dark.png' });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('v1.3 visual allocation editor: build visually, relative weights, wrap/move, ticker reorder, held-share guard', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'light',
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  // 1. Load Demo Portfolio so MockQuoteProvider is active, then add "Roth IRA" via Build Visually.
  await page.goto('/');
  await page.getByRole('button', { name: 'Load Demo Portfolio' }).click();
  await expect(page.getByRole('heading', { name: 'Invest' })).toBeVisible();

  const switcherPill = page.getByRole('button', { name: 'Switch account' });
  await switcherPill.click();
  await page.getByRole('button', { name: 'Add Account' }).click();
  await page.locator('#new-account-name').fill('Roth IRA');
  await page.getByRole('button', { name: 'Build Visually' }).click();

  // Starter template picker.
  await expect(page.getByRole('heading', { name: 'Build Visually' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/11-v13-templates-light.png' });

  await page.getByRole('button', { name: /Equity \+ Cash Equivalent/i }).click();
  await expect(page.getByRole('heading', { name: 'New Account' })).toBeVisible();
  await expectInputsPreventIosZoom(page);
  await expect(page.getByLabel('Equity weight percent')).toHaveValue('90');
  await expect(page.getByLabel('Cash Equivalent weight percent')).toHaveValue('10');

  // Set optional starting cash balance.
  await page.locator('#editor-cash-balance').fill('5000');

  // Drill into Equity -> verify 70% / 30% relative weights & 63.0% / 27.0% effective totals.
  await page.getByRole('button', { name: /Equity.*90\.0% of total/i }).click();
  await expect(page.getByLabel('US Equity weight percent')).toHaveValue('70');
  await expect(page.getByLabel('International Equity weight percent')).toHaveValue('30');
  await expect(page.getByText(/63\.0% of total/)).toBeVisible();
  await expect(page.getByText(/27\.0% of total/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/12-v13-editor-nested-light.png' });

  // Save/Create account and verify quotes auto-refresh (3/3) + lossless YAML weights (0.63 / 0.27 / 0.1).
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(switcherPill).toContainText('Roth IRA');
  await expect(page.getByText('$5,000.00').first()).toBeVisible();
  await expect(page.getByText(/Quotes: 3\/3/)).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await nav.getByRole('button', { name: 'Holdings' }).click();
  await page.getByRole('button', { name: 'YAML Import / Export' }).click();
  const createdYaml = await page.locator('textarea[readonly]').inputValue();
  expect(createdYaml).toContain('target_weight: 0.63');
  expect(createdYaml).toContain('target_weight: 0.27');
  expect(createdYaml).toContain('target_weight: 0.1');

  // 2. Switch back to Demo Portfolio (has held shares) -> Portfolio -> Edit.
  await switcherPill.click();
  await page
    .getByRole('button', { name: /Demo Portfolio/i })
    .first()
    .click();
  await nav.getByRole('button', { name: 'Portfolio' }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeEnabled();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit Allocation' })).toBeVisible();

  // Evenly allocate top-level (60/40 -> 50/50), then tweak & Normalize to 100%.
  await page.getByRole('button', { name: 'Evenly allocate' }).click();
  await expect(page.getByLabel('Equity weight percent')).toHaveValue('50');
  await expect(page.getByLabel('Fixed Income weight percent')).toHaveValue('50');
  await page.getByLabel('Equity weight percent').fill('75');
  await expect(page.getByRole('button', { name: 'Normalize to 100%' })).toBeVisible();
  await page.getByRole('button', { name: 'Normalize to 100%' }).click();
  await expect(page.getByLabel('Equity weight percent')).toHaveValue('60');
  await expect(page.getByLabel('Fixed Income weight percent')).toHaveValue('40');

  // Wrap both top-level items into a new group, then ungroup back losslessly.
  await page.getByRole('button', { name: 'Group items' }).click();
  await expectInputsPreventIosZoom(page);
  await page.getByRole('button', { name: 'Select Equity' }).click();
  await page.getByRole('button', { name: 'Select Fixed Income' }).click();
  await page.getByLabel('New group name').fill('Core');
  await page.getByRole('button', { name: 'Wrap 2' }).click();
  await expect(page.getByRole('button', { name: /Core.*100\.0% of total/i })).toBeVisible();

  // Full Tree Preview modal -> jump to US Large Cap Blend leaf.
  await page.getByRole('button', { name: 'Full Tree Preview' }).click();
  await expect(page.getByRole('heading', { name: 'Full Tree Preview' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/13-v13-tree-preview-light.png' });
  await page.getByRole('button', { name: /US Large Cap Blend/i }).click();

  // Leaf detail: add secondary ticker, promote to #1 BUY, remove held VTI -> verify drop guard dialog.
  await expect(page.getByLabel('Asset Class Name')).toHaveValue('US Large Cap Blend');
  await expectInputsPreventIosZoom(page);
  await page.getByLabel('Add ticker symbol').fill('SPY');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('SPY', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Make #1 BUY' }).last().click();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/screenshots/14-v13-leaf-tickers-light.png' });

  // Remove held VTI (3 sh) and click Save -> must warn with held-share confirmation dialog.
  await page.getByRole('button', { name: 'Remove VTI' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Remove held ticker(s)?' })).toBeVisible();
  await expect(page.getByText(/VTI \(3 shares\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Save & Drop' }).click();

  // Back on Portfolio -> verify SPY is now shown as #1 BUY in saved portfolio.
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(page.getByText('SPY')).toBeVisible();

  // 3. Verify Portfolio Edit button is disabled during an active buying session.
  await nav.getByRole('button', { name: 'Invest' }).click();
  await page.getByRole('button', { name: /Start Guided Buying/i }).click();
  await expect(page.getByRole('heading', { name: 'Guided Buying' })).toBeVisible();
  await nav.getByRole('button', { name: 'Portfolio' }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeDisabled();
  await expect(
    page.getByText('Finish or cancel your active buying session before editing your allocation.'),
  ).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});
