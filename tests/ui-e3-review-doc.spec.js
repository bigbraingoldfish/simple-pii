import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';



async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

async function ensureOriginal(page) {
  const btn = page.getByTestId('view-original');
  if ((await btn.count()) > 0 && (await btn.getAttribute('aria-pressed')) === 'false') {
    await btn.click();
    await page.evaluate(() => window.__pii && window.__pii.whenIdle && window.__pii.whenIdle());
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(readFileSync(resolve(here, '../fixtures/reference-values.json'), 'utf8'));
const emailFileText = readFileSync(resolve(here, '../fixtures/samples/email-thread.txt'), 'utf8');
const chatsFileText = readFileSync(resolve(here, '../fixtures/samples/chat-transcripts.jsonl'), 'utf8');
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

async function markByText(page, text) {
  await ensureOriginal(page);
  return page.locator('[data-testid="hl"]').filter({ hasText: text }).first();
}

test('the email sample shows a document preview with marks and a side-by-side view', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('email'));
  await expect(page.getByTestId('doc')).toBeVisible();
  await ensureOriginal(page);
  expect(await page.getByTestId('doc').textContent()).toBe(emailFileText);
  await expect(page.locator('[data-testid="hl"]')).toHaveCount(19);

  await page.getByTestId('view-split').click();
  await expect(page.getByTestId('doc-original')).toBeVisible();
  await expect(page.getByTestId('doc-clean')).toBeVisible();
  expect(await page.getByTestId('doc-original').textContent()).toBe(emailFileText);
  expect(await page.getByTestId('doc-clean').textContent()).toBe(
    reference.samples.email.cleanedText
  );

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the chats sample renders JSON Lines highlights in place', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('chats'));
  await ensureOriginal(page);
  await expect(page.getByTestId('doc-block')).toHaveCount(5);
  const originalBlock0 = await page.getByTestId('doc-block').nth(0).textContent();
  expect(JSON.parse(originalBlock0)).toEqual(JSON.parse(chatsFileText.split('\n')[0]));
  await expect(page.locator('[data-testid="doc"] [data-testid="hl"]')).toHaveCount(37);

  const laura = await markByText(page, 'Laura Chen');
  await expect(laura).toHaveCount(1);
  expect(await laura.textContent()).toBe('Laura Chen');

  await page.getByTestId('view-clean').click();
  await expect(page.getByTestId('doc-block')).toHaveCount(5);
  const cleanedLines = reference.samples.chats.cleanedText
    .trim()
    .split('\n')
    .filter((line) => line.trim().length > 0);
  const cleanedBlocks = page.getByTestId('doc-block');
  for (let i = 0; i < 5; i += 1) {
    const blockText = await cleanedBlocks.nth(i).textContent();
    expect(JSON.parse(blockText)).toEqual(JSON.parse(cleanedLines[i]));
  }

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('detections inside escaped JSON strings map to the right offsets', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () =>
    window.__pii.loadText('esc.json', '{"note":"say \\"hi\\" to Jane Doe today"}')
  );
  await ensureOriginal(page);
  await expect(page.locator('[data-testid="hl"]')).toHaveCount(1);
  await ensureOriginal(page);
  expect(await page.locator('[data-testid="hl"]').first().textContent()).toBe('Jane Doe');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the details popover explains a finding and decisions update the statuses', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await (await markByText(page, 'Dallas')).click();

  const popover = page.getByTestId('det-popover');
  await expect(popover).toBeVisible();
  await expect(page.getByTestId('det-type')).toHaveText('Person name');
  await expect(page.getByTestId('det-method')).toHaveText(
    'Found because it looks like a person name (common first name that is also an ordinary word).'
  );
  await expect(page.getByTestId('det-confidence')).toHaveText('Confidence: Low');
  await expect(page.getByTestId('det-becomes')).toHaveText(
    'Not changed unless you choose Change it'
  );
  await expect(page.getByTestId('det-apply')).toBeVisible();
  await expect(page.getByTestId('det-ignore')).toHaveText('Leave just this one');

  await page.getByTestId('det-ignore').click();
  await expect(popover).toHaveCount(0);
  await page.evaluate(() => window.__pii.whenIdle());
  const summary = await page.evaluate(async () => window.__pii.summary());
  expect(summary.keptByYou).toBe(1);
  expect(summary.leftForReview).toBe(1);

  await (await markByText(page, 'Dallas')).click();
  await expect(page.getByTestId('det-apply')).toBeVisible();
  await page.getByTestId('det-apply').click();
  await page.evaluate(() => window.__pii.whenIdle());
  const status = await page.evaluate(
    () => window.__pii.detections().find((d) => d.value === 'Dallas').status
  );
  expect(status).toBe('applied');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('a restricted pending finding uses the card wording on det-ignore', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  const nearMiss = page.locator(
    '[data-testid="hl"][data-type="CARD_NUMBER"][data-status="pending"]'
  );
  await expect(nearMiss).toHaveCount(1);
  await nearMiss.click();
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await expect(page.getByTestId('det-ignore')).toHaveText('Not a real card or bank number');
  await page.getByTestId('det-close').click();
  await expect(page.getByTestId('det-popover')).toHaveCount(0);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the popover opens and closes from the keyboard only on the right keys', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  const dallas = await markByText(page, 'Dallas');
  const id = await dallas.getAttribute('data-id');
  await page.evaluate(async (detId) => {
    document.querySelector(`[data-testid="hl"][data-id="${detId}"]`).focus();
  }, id);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('det-popover')).toBeVisible();

  const before = await page.evaluate(async () => window.__pii.summary());
  await page.keyboard.press('x');
  await expect(page.getByTestId('det-popover')).toBeVisible();
  const after = await page.evaluate(async () => window.__pii.summary());
  expect(after).toEqual(before);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('det-popover')).toHaveCount(0);
  const focused = await page.evaluate(async () => document.activeElement?.getAttribute('data-id'));
  expect(focused).toBe(id);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('not sensitive anywhere ignores every matching finding in the file', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  const text = 'Email a@example.com or A@EXAMPLE.COM again a@example.com';
  await page.evaluate(async (value) => window.__pii.loadText('e.txt', value), text);
  await ensureOriginal(page);
  await expect(page.locator('[data-testid="hl"]')).toHaveCount(3);

  await ensureOriginal(page);
  await page.locator('[data-testid="hl"]').first().click();
  await page.getByTestId('det-ignore-all').click();
  await page.evaluate(() => window.__pii.whenIdle());

  const statuses = await page.evaluate(async () =>
    window.__pii.detections().map((d) => d.status)
  );
  expect(statuses).toEqual(['ignored', 'ignored', 'ignored']);
  expect(await page.evaluate(async () => window.__pii.output().text)).toBe(text);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('a very long text file says it is showing the first 200,000 characters', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadText('long.txt', 'a'.repeat(200005)));
  await expect(page.getByTestId('doc-truncated')).toHaveText(
    'Showing the first 200,000 characters of 200,005. The whole file is cleaned when you export.'
  );
  expect(await page.getByTestId('doc').textContent().then((t) => t.length)).toBe(200000);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the split view lays out side by side and stays inside the viewport', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('email'));
  await page.getByTestId('view-split').click();
  const boxes = await page.evaluate(async () => {
    const a = document.querySelector('[data-testid="doc-original"]').getBoundingClientRect();
    const b = document.querySelector('[data-testid="doc-clean"]').getBoundingClientRect();
    return { ax: a.x, aw: a.width, bx: b.x, bw: b.width };
  });
  expect(boxes.ax).toBeLessThan(boxes.bx);
  expect(boxes.aw).toBeGreaterThan(300);
  expect(boxes.bw).toBeGreaterThan(300);

  await page.setViewportSize({ width: 900, height: 800 });
  await expect
    .poll(() => page.evaluate(async () => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(900);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the CSV table preview keeps its marks and summary', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.locator('#grid tbody tr')).toHaveCount(24);
  await ensureOriginal(page);
  await expect(page.locator('[data-testid="hl"]')).toHaveCount(119);
  await expect(page.getByTestId('rail-intro')).toHaveText(
    'We found 119 personal details in 24 rows. Everything below is already handled with safe defaults.'
  );

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
