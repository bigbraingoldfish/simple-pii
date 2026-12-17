import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, options = {}) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (req) => requests.push(req.url()));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

const items = (page) => page.locator('[data-testid="check-item"]');
const requiredTags = (page) => page.locator('#check-panel [data-testid="check-required"]');

async function decideRequired(page) {
  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await page.getByTestId('check-item').first().getByTestId('check-apply').click();
  await expect.poll(() => page.evaluate(async () => window.__pii.canExport().mustDecide)).toBe(0);
}

async function readDownload(download) {
  const path = await download.path();
  return readFileSync(path);
}

test('required and optional counts agree everywhere', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('check-bar')).toBeVisible();

  const mustDecide = await page.evaluate(async () => window.__pii.canExport().mustDecide);
  expect(mustDecide).toBe(1);

  await expect(page.getByTestId('check-count-required')).toHaveText('1');
  await expect(page.getByTestId('check-badge')).toHaveText('1');
  await expect(page.getByTestId('check-count-optional')).toHaveText('2 worth a look');

  const goLabel = await page.getByTestId('go-export').textContent();
  expect(goLabel).toContain('1 item');
  expect(goLabel).toBe('Decide on 1 item first');

  await page.getByTestId('step-export').click();
  await expect(page.getByTestId('export-blocked-reason')).toBeVisible();
  await expect(page.getByTestId('export-blocked-text')).toHaveText('Decide on 1 item first');

  await page.getByTestId('step-review').click();
  await expect(page.getByTestId('check-count-required')).toHaveText('1');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('required items come first with their tag and short labels', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();

  const mustDecide = await page.evaluate(async () => window.__pii.canExport().mustDecide);
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).nth(0)).toHaveAttribute('data-type', 'CARD_NUMBER');
  await expect(requiredTags(page)).toHaveCount(mustDecide);
  await expect(requiredTags(page).first()).toHaveText('Required');
  await expect(page.getByTestId('must-decide')).toHaveCount(0);

  const keys = page.getByTestId('check-keys');
  await expect(keys).toBeVisible();
  await expect(keys).toContainText('Esc');
  await expect(keys).toContainText('\u2191');

  const first = items(page).nth(0);
  await expect(first.getByTestId('check-apply')).toHaveText('Remove it');
  await expect(first.getByTestId('check-ignore')).toHaveText('Not a card - keep');

  for (const testid of ['check-apply', 'check-ignore']) {
    const button = first.getByTestId(testid);
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box.height).toBeLessThanOrEqual(40);
    const whiteSpace = await button.evaluate(async (el) => getComputedStyle(el).whiteSpace);
    expect(whiteSpace).toBe('nowrap');
  }

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('focus stays in the panel and Escape returns it', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();

  for (let i = 0; i < 15; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(async () => {
      const panel = document.getElementById('check-panel');
      return Boolean(panel && panel.contains(document.activeElement));
    });
    expect(inside).toBe(true);
  }

  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const inside = await page.evaluate(async () => {
      const panel = document.getElementById('check-panel');
      return Boolean(panel && panel.contains(document.activeElement));
    });
    expect(inside).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('check-panel')).toBeHidden();
  await expect
    .poll(() => page.evaluate(async () => document.activeElement && document.activeElement.id))
    .toBe('check-open');

  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('finishing the last required item offers the file', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await decideRequired(page);

  await expect(page.getByTestId('check-empty')).toContainText('All decided. Your file is ready.');
  await expect(items(page)).toHaveCount(2);
  await expect(page.getByTestId('check-count-required')).toBeHidden();

  // The done block sits above the optional items.
  const doneBox = await page.getByTestId('check-empty').boundingBox();
  const firstOptional = await items(page).nth(0).boundingBox();
  expect(doneBox).not.toBeNull();
  expect(firstOptional).not.toBeNull();
  expect(doneBox.y).toBeLessThan(firstOptional.y);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('check-done-download').click(),
  ]);
  expect(download.suggestedFilename()).toBe('support-tickets-clean.csv');
  const doneBytes = await readDownload(download);

  // Compare with the Export step's own download in a fresh tab.
  const second = await openTestPage(browser);
  await second.page.evaluate(async () => window.__pii.loadSample('tickets'));
  await decideRequired(second.page);
  await second.page.getByTestId('check-close').click();
  await expect(second.page.getByTestId('check-panel')).toBeHidden();
  await second.page.getByTestId('step-export').click();
  await expect(second.page.getByTestId('download-clean')).toBeEnabled();
  const [exportDownload] = await Promise.all([
    second.page.waitForEvent('download'),
    second.page.getByTestId('download-clean').click(),
  ]);
  expect(exportDownload.suggestedFilename()).toBe('support-tickets-clean.csv');
  const exportBytes = await readDownload(exportDownload);

  expect(doneBytes.equals(exportBytes)).toBe(true);
  expect(exportBytes.length).toBeGreaterThan(0);

  expectClean(consoleErrors, pageErrors, requests);
  expectClean(second.consoleErrors, second.pageErrors, second.requests);
  await context.close();
  await second.context.close();
});

test('Go to Export moves to the Export step', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await decideRequired(page);

  await page.getByTestId('check-done-export').click();
  await expect(page.getByTestId('check-panel')).toBeHidden();
  await expect(page.locator('#step-export')).toBeVisible();
  await expect(page.locator('#step-export')).toHaveAttribute('aria-current', 'step');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('dark theme keeps the labels, tags and done state', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.getByTestId('theme-toggle').click();
  await expect
    .poll(() => page.evaluate(async () => document.documentElement.dataset.theme))
    .toBe('dark');

  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();

  const first = items(page).nth(0);
  await expect(first).toHaveAttribute('data-type', 'CARD_NUMBER');
  await expect(first.getByTestId('check-required')).toHaveText('Required');
  await expect(first.getByTestId('check-apply')).toHaveText('Remove it');
  await expect(first.getByTestId('check-ignore')).toHaveText('Not a card - keep');
  await expect(page.getByTestId('check-count-required')).toHaveText('1');

  await first.getByTestId('check-apply').click();
  await expect(page.getByTestId('check-empty')).toContainText('All decided. Your file is ready.');
  await expect(page.getByTestId('check-done-download')).toBeVisible();
  await expect(page.getByTestId('check-done-export')).toBeVisible();
  await expect(items(page)).toHaveCount(2);
  await expect(page.getByTestId('check-count-required')).toBeHidden();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
