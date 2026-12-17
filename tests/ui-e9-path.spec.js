import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

async function openTestPage(browser, viewport = { width: 1280, height: 720 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors };
}

async function decideAllMustDecide(page) {
  for (let i = 0; i < 3; i += 1) {
    const must = await page.evaluate(async () => window.__pii.canExport().mustDecide);
    if (must === 0) break;
    await page.getByTestId('check-item').first().getByTestId('check-apply').click();
  }
  await expect
    .poll(() => page.evaluate(async () => window.__pii.canExport().mustDecide))
    .toBe(0);
}

async function expectDownloadInViewport(page) {
  const box = await page.getByTestId('download-clean').boundingBox();
  expect(box).not.toBeNull();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
}

test('one clear path: disabled steps state a reason, and Next: Export leads to Download', async ({
  browser,
}) => {
  const { context, page, consoleErrors } = await openTestPage(browser);

  // ---------- Empty page ----------
  for (const id of ['step-review', 'step-export']) {
    const step = page.locator('#' + id);
    await expect(step).toHaveAttribute('title', 'Add a file first');
    await expect(step).toHaveAttribute('aria-description', 'Add a file first');
  }
  await expect(page.getByTestId('stepper-hint')).toBeVisible();
  await expect(page.getByTestId('stepper-hint')).toHaveText(
    'Start by adding a file or trying a sample'
  );

  // ---------- Full path ----------
  await page.getByTestId('sample-tickets').click();
  const goExport = page.getByTestId('go-export');
  await expect(goExport).toBeEnabled();
  await expect(goExport).toHaveText('Decide on 1 item first');
  await goExport.click();
  await expect(page.getByTestId('check-panel')).toBeVisible();

  await decideAllMustDecide(page);
  await page.getByTestId('check-close').click();
  await expect(page.getByTestId('check-panel')).toBeHidden();

  await expect(goExport).toHaveText('Next: Export');
  await goExport.click();
  await expect(page.locator('#step-export')).toBeVisible();

  const download = page.getByTestId('download-clean');
  await expect(download).toBeEnabled();
  await expectDownloadInViewport(page);

  await expect(page.getByTestId('export-headline')).toHaveText(/^We'll change \d+ of \d+ items?$/);

  await expect(page.getByTestId('export-details')).toBeHidden();
  await expect(page.locator('[data-testid="export-type"]')).toHaveCount(0);
  await page.getByTestId('export-details-toggle').click();
  await expect(page.getByTestId('export-details')).toBeVisible();
  await expect(page.locator('[data-testid="export-type"]')).toHaveCount(17);
  await expect(page.getByTestId('export-details-toggle')).toHaveText('Hide details');

  expect(consoleErrors).toEqual([]);
  await context.close();
});

test('blocked Export puts the reason beside the disabled Download', async ({ browser }) => {
  const { context, page, consoleErrors } = await openTestPage(browser);

  await page.getByTestId('sample-tickets').click();
  await page.locator('#step-export').click();

  const download = page.getByTestId('download-clean');
  await expect(download).toBeDisabled();
  const reason = page.getByTestId('export-blocked-reason');
  await expect(reason).toBeVisible();
  await expect(reason).toContainText('Decide on 1 item first');

  expect(
    await page.evaluate(async () => document.getElementById('download-clean').parentElement.id)
  ).toBe('export-primary-actions');
  expect(
    await page.evaluate(async () => document.getElementById('export-blocked-reason').parentElement.id)
  ).toBe('export-primary-actions');

  await page.getByTestId('export-open-check').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();

  expect(consoleErrors).toEqual([]);
  await context.close();
});

test('Download stays in view at three widths and in both themes', async ({ browser }) => {
  for (const viewport of [
    { width: 900, height: 800 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    const { context, page, consoleErrors } = await openTestPage(browser, viewport);

    await page.getByTestId('sample-tickets').click();
    await page.getByTestId('go-export').click();
    await expect(page.getByTestId('check-panel')).toBeVisible();
    await decideAllMustDecide(page);
    await page.getByTestId('check-close').click();
    await expect(page.getByTestId('go-export')).toHaveText('Next: Export');
    await page.getByTestId('go-export').click();
    await expect(page.getByTestId('download-clean')).toBeEnabled();
    await expectDownloadInViewport(page);

    // Light → dark.
    await page.getByTestId('theme-toggle').click();
    await expect
      .poll(() => page.evaluate(async () => document.documentElement.dataset.theme))
      .toBe('dark');
    await expectDownloadInViewport(page);

    // Dark → light.
    await page.getByTestId('theme-toggle').click();
    await expect
      .poll(() => page.evaluate(async () => document.documentElement.dataset.theme))
      .toBe('light');
    await expectDownloadInViewport(page);

    expect(consoleErrors).toEqual([]);
    await context.close();
  }
});
