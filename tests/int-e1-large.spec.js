import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const SAMPLE_CSV = fs.readFileSync(
  new URL('../fixtures/samples/support-tickets.csv', import.meta.url),
  'utf8'
);
const EMAIL = fs.readFileSync(
  new URL('../fixtures/samples/email-thread.txt', import.meta.url),
  'utf8'
);

function splitCsv() {
  const parts = SAMPLE_CSV.split(/\r?\n/).filter((line) => line.length > 0);
  return { header: parts[0], body: parts.slice(1) };
}

function buildBigCsv(copies) {
  const { header, body } = splitCsv();
  const rows = [];
  for (let i = 0; i < copies; i += 1) rows.push(...body);
  return [header, ...rows].join('\r\n') + '\r\n';
}

async function openPage(browser) {
  const context = await browser.newContext();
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

function expectNoErrors(consoleErrors, pageErrors) {
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
}

function expectOnlyDocumentRequests(requests) {
  for (const url of requests) expect(url.startsWith(ORIGIN)).toBe(true);
}

async function uploadText(page, name, text, mimeType = 'text/csv') {
  await page.getByTestId('file-input').setInputFiles({
    name,
    mimeType,
    buffer: Buffer.from(text, 'utf8'),
  });
}

async function uploadBuffer(page, name, buffer, mimeType = 'text/csv') {
  await page.getByTestId('file-input').setInputFiles({ name, mimeType, buffer });
}

async function progressValue(page) {
  return page.evaluate(async () =>
    Number(document.querySelector('[data-testid="scan-progress"]')?.getAttribute('aria-valuenow') ?? -1)
  );
}

test('large CSV shows a moving progress bar, keeps the page responsive, and finishes under 60 seconds', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser);
  const big = buildBigCsv(1000);
  expect(Buffer.byteLength(big, 'utf8')).toBeGreaterThan(4700000);
  expect(Buffer.byteLength(big, 'utf8')).toBeLessThan(5300000);

  const started = Date.now();
  await uploadText(page, 'big.csv', big);

  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 10000 });

  const values = new Set();
  const initialTheme = await page.evaluate(async () => document.documentElement.dataset.theme);
  let clicked = false;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const now = await progressValue(page);
    if (now >= 0) values.add(now);
    if (!clicked && now > 0 && now < 100) {
      clicked = true;
      const nextTheme = initialTheme === 'light' ? 'dark' : 'light';
      const started = Date.now();
      await setTheme(page, nextTheme);
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme), { timeout: 2000 }).toBe(nextTheme);
      expect(Date.now() - started).toBeLessThan(2000);
    }
    const hidden = await page.evaluate(
      () => document.querySelector('[data-testid="scan-progress"]')?.hidden === true
    );
    if (hidden && values.size >= 3) break;
  }

  await page.waitForFunction(
    () => document.querySelector('[data-testid="scan-progress"]')?.hidden === true,
    undefined,
    { timeout: 60000 }
  );
  const elapsed = Date.now() - started;
  expect(elapsed).toBeLessThan(60000);
  expect(values.size).toBeGreaterThanOrEqual(3);

  const summary = await page.evaluate(async () => window.__pii.summary());
  expect(summary.detected).toBe(119000);
  expect(summary.leftForReview).toBe(2000);
  expect(summary.mustDecide).toBe(1000);

  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u201350 of 24,000');
  await expect(page.locator('#grid tbody tr')).toHaveCount(50);
  await expect(page.locator('[data-testid="rail-intro"]')).toHaveText(
    'We found 119,000 personal details in 24,000 rows. Everything below is already handled with safe defaults.'
  );

  expectOnlyDocumentRequests(requests);
  expectNoErrors(consoleErrors, pageErrors);
  await context.close();
});

test('Cancel stops a second load and discards the file', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openPage(browser);
  const big = buildBigCsv(1000);

  await uploadText(page, 'big.csv', big);
  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 10000 });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="scan-progress"]')?.hidden === true,
    undefined,
    { timeout: 120000 }
  );
  await page.waitForFunction(() => window.__pii.datasets().length === 1, undefined, {
    timeout: 10000,
  });
  const before = await page.evaluate(async () => window.__pii.datasets().length);
  expect(before).toBe(1);
  const activeBefore = await page.evaluate(async () => window.__pii.active());

  await uploadText(page, 'big2.csv', big);
  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 10000 });
  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid="scan-progress"]')?.getAttribute('aria-valuenow') ?? 0) >= 1,
    undefined,
    { timeout: 10000 }
  );
  await page.getByTestId('scan-cancel').click();

  await expect(page.getByTestId('scan-progress')).toBeHidden({ timeout: 2000 });
  await expect(page.getByTestId('load-note')).toBeVisible();
  await expect(page.getByTestId('load-note')).toHaveText('Stopped. Nothing from that file was kept.');
  expect(await page.evaluate(async () => window.__pii.datasets().length)).toBe(before);
  expect(await page.evaluate(async () => window.__pii.active())).toBe(activeBefore);
  expectNoErrors(consoleErrors, pageErrors);
  await context.close();
});

test('a file of 5 MB or more shows the large-file note', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openPage(browser);
  const filler = 'x'.repeat(400);
  const base = buildBigCsv(1000);
  const extraRows = Array.from({ length: 700 }, () => Array.from({ length: 11 }, () => filler).join(','));
  const big = base + extraRows.join('\r\n') + '\r\n';
  const buffer = Buffer.from(big, 'utf8');
  expect(buffer.length).toBeGreaterThan(5242880);

  await uploadBuffer(page, 'huge.csv', buffer);
  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('scan-large-note')).toBeVisible();
  await expect(page.getByTestId('scan-large-note')).toHaveText(
    'This is a large file. Checking it may take a minute.'
  );
  await page.waitForFunction(
    () => document.querySelector('[data-testid="scan-progress"]')?.hidden === true,
    undefined,
    { timeout: 120000 }
  );
  expectNoErrors(consoleErrors, pageErrors);
  await context.close();
});

test('a text longer than 200,000 characters shows only the preview head and still exports the whole file', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors } = await openPage(browser);
  const LONG = EMAIL.repeat(600);
  expect(LONG.length).toBe(645600);

  const res = await page.evaluate(async (text) => window.__pii.loadText('long.txt', text), LONG);
  expect(res && res.id).toBeTruthy();

  await expect(page.getByTestId('doc-truncated')).toHaveText(
    'Showing the first 200,000 characters of 645,600. The whole file is cleaned when you export.'
  );
  await page.getByTestId('view-original').click();
  const previewLength = await page.evaluate(
    () => (document.querySelector('[data-testid="doc"]')?.textContent || '').length
  );
  expect(previewLength).toBeLessThanOrEqual(200010);
  expect(previewLength).toBeGreaterThan(190000);

  expect(await page.evaluate(async () => window.__pii.summary().detected)).toBe(11400);

  const out = await page.evaluate(async () => window.__pii.output());
  expect(out.text.length).toBeGreaterThan(500000);
  const signature = '-----Original Message-----';
  const occurrences = out.text.split(signature).length - 1;
  expect(occurrences).toBe(600);

  expect(await page.getByTestId('page-info').count()).toBe(0);
  expectNoErrors(consoleErrors, pageErrors);
  await context.close();
});

test('a CSV with one 1 MB free-text cell finishes within 20 seconds', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openPage(browser);
  const cell = 'word '.repeat(200000);
  const csv = 'id,note\r\n1,"' + cell + '"\r\n';

  const started = Date.now();
  await uploadText(page, 'onecell.csv', csv);
  await page.waitForFunction(() => window.__pii.datasets().length === 1, undefined, {
    timeout: 20000,
  });
  expect(Date.now() - started).toBeLessThan(20000);
  await page.waitForFunction(
    () => document.querySelector('[data-testid="scan-progress"]')?.hidden === true,
    undefined,
    { timeout: 20000 }
  );
  expect(await page.getByTestId('file-item').count()).toBe(1);
  expectNoErrors(consoleErrors, pageErrors);
  await context.close();
});
