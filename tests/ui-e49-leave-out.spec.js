// UI-E49 — leave a column out: a Leave out of the download option for CSV and
// TSV that drops the column from every export and the view.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { openColumnsSheet, closeColumnsSheet } from './helpers/rail.js';
import { parseCsv } from '../src/engine/csv.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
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
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, problems };
}

async function loadSample(page, key) {
  await page.evaluate(async (k) => {
    await window.__pii.loadSample(k);
  }, key);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function decideAllPending(page) {
  for (let i = 0; i < 40; i += 1) {
    const card = page.locator('[data-testid="needs-you"] [data-testid="decide-change"]');
    if ((await card.count()) === 0) break;
    if (!(await card.first().isVisible().catch(() => false))) break;
    await card.first().click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="decide-change"]')
  ).toHaveCount(0);
  await page.evaluate(() => window.__pii.whenIdle());
}

async function chipText(page, col) {
  return (
    await page
      .locator(
        '#columns-sheet [data-testid="column-row"][data-col="' +
          col +
          '"] [data-testid="column-chip"]'
      )
      .textContent()
  ).trim();
}

async function setColumn(page, col, mode) {
  await openColumnsSheet(page);
  await page
    .locator('#columns-sheet [data-testid="column-mode"][data-col="' + col + '"]')
    .selectOption(mode);
  await page.evaluate(() => window.__pii.whenIdle());
  await closeColumnsSheet(page);
  await expect(page.locator('#columns-sheet')).toBeHidden();
}

async function confirmIfNeeded(page) {
  const dialog = page.getByTestId('kept-confirm');
  const appeared = await dialog
    .waitFor({ state: 'visible', timeout: 400 })
    .then(() => true)
    .catch(() => false);
  if (appeared) {
    await page.getByTestId('kept-confirm-go').click();
    await expect(dialog).toBeHidden();
  }
}

function columnOptions(page, selectIndex = 0) {
  return page.evaluate((idx) => {
    const select = document.querySelectorAll('#columns-sheet select.column-mode')[idx];
    return Array.from(select.querySelectorAll('optgroup')).map((g) => ({
      label: g.getAttribute('label'),
      options: Array.from(g.querySelectorAll('option')).map((o) => ({
        value: o.value,
        label: o.textContent.trim(),
      })),
    }));
  }, selectIndex);
}

test('Leave out is offered for CSV and TSV only', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await openColumnsSheet(page);
    const groups = await columnOptions(page);
    expect(groups).toHaveLength(3);
    expect(groups[2].label).toBe("Don't change this column");
    expect(groups[2].options).toEqual([
      { value: 'SKIP', label: 'Send as written (not checked)' },
      { value: 'OMIT', label: 'Leave out of the download' },
    ]);
    await closeColumnsSheet(page);

    await loadSample(page, 'chats');
    await openColumnsSheet(page);
    const jsonGroups = await columnOptions(page);
    expect(jsonGroups[2].options.some((o) => o.value === 'OMIT')).toBe(false);
    expect(jsonGroups[2].options).toEqual([
      { value: 'SKIP', label: 'Send as written (not checked)' },
    ]);
    await closeColumnsSheet(page);

    const before = await page.evaluate(async () => {
      const cols = window.__pii.columns();
      const field = cols.find((c) => c.mode !== 'SKIP');
      const output = window.__pii.output().text;
      return { path: field.index, mode: field.mode, output };
    });
    const res = await page.evaluate(async (path) => {
      return await window.__pii.setColumnMode(path, 'OMIT');
    }, before.path);
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe('OMIT_UNSUPPORTED');
    const after = await page.evaluate(async (path) => {
      const col = window.__pii.columns().find((c) => String(c.index) === String(path));
      return { mode: col.mode, output: window.__pii.output().text };
    }, before.path);
    expect(after.mode).toBe(before.mode);
    expect(after.output).toBe(before.output);

    problems();
  } finally {
    await context.close();
  }
});

test('Leaving out a column drops it from every export and the view', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await decideAllPending(page);
    const baseline = await page.evaluate(() => window.__pii.output().text);
    await setColumn(page, 8, 'OMIT');
    await openColumnsSheet(page);
    expect(await chipText(page, 8)).toBe('Left out');
    await closeColumnsSheet(page);
    await expect(page.locator('#columns-sheet')).toBeHidden();

    const out = await page.evaluate(() => window.__pii.output().text);
    const parsed = parseCsv(out);
    const parsedBaseline = parseCsv(baseline);
    expect(parsed.rows[0]).not.toContain('Agent');
    expect(parsed.rows[0]).toHaveLength(10);
    expect(parsed.rows.every((r) => r.length === 10)).toBe(true);
    const expected = parsedBaseline.rows.map((r) => r.filter((_, i) => i !== 8));
    expect(parsed.rows).toEqual(expected);

    // Download omits the column and matches output().text.
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-clean').click();
    await confirmIfNeeded(page);
    const download = await downloadPromise;
    const filePath = await download.path();
    const fileText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    expect(fileText).toBe(out);

    // Copy text omits the column too.
    await page.getByTestId('copy-clean').click();
    await confirmIfNeeded(page);
    await expect.poll(() => page.evaluate(async () => window.__pii.lastCopied)).toBe(out);
    const copied = await page.evaluate(async () => window.__pii.lastCopied);
    const copiedParsed = parseCsv(copied);
    expect(copiedParsed.rows[0]).not.toContain('Agent');

    // Report columns omit the Agent column.
    const report = await page.evaluate(async () => await window.__pii.report());
    expect(report.columns.map((c) => c.name)).not.toContain('Agent');

    // Back to review: the Agent header is hidden by default and shows struck
    // through with a Left out note in All columns.
    await page.getByTestId('done-back').click();
    await expect(page.getByTestId('review-step')).toBeVisible();
    await expect(page.locator('#grid th[data-col="8"]')).toHaveCount(0);
    await page.getByTestId('show-all-columns').click();
    const header = page.locator('#grid th[data-col="8"]');
    await expect(header).toBeVisible();
    await expect(header.locator('[data-testid="col-left-out"]')).toHaveText('Left out');
    const deco = await header.evaluate((el) => getComputedStyle(el).textDecorationLine);
    expect(deco).toContain('line-through');

    await setColumn(page, 8, 'auto');
    const restored = await page.evaluate(() => window.__pii.output().text);
    expect(restored).toBe(baseline);
    await expect(page.locator('#grid th[data-col="8"] [data-testid="col-left-out"]')).toHaveCount(0);

    problems();
  } finally {
    await context.close();
  }
});

test('Leaving out an early column keeps the remaining cells aligned', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await decideAllPending(page);
    const baseline = await page.evaluate(() => window.__pii.output().text);
    const parsedBaseline = parseCsv(baseline);

    // Omit the first column (Ticket ID) — every later finding-bearing column
    // shifts left, which must not corrupt the remaining cells.
    await setColumn(page, 0, 'OMIT');
    const out = await page.evaluate(() => window.__pii.output().text);
    const parsed = parseCsv(out);
    expect(parsed.rows[0][0]).not.toBe('Ticket ID');
    expect(parsed.rows.every((r) => r.length === parsedBaseline.rows[0].length - 1)).toBe(true);
    const expected = parsedBaseline.rows.map((r) => r.filter((_, i) => i !== 0));
    expect(parsed.rows).toEqual(expected);

    await setColumn(page, 0, 'auto');
    expect(await page.evaluate(() => window.__pii.output().text)).toBe(baseline);
    problems();
  } finally {
    await context.close();
  }
});

test('Switching back to Auto restores the column and the original output', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await decideAllPending(page);
    const baseline = await page.evaluate(() => window.__pii.output().text);

    await setColumn(page, 8, 'OMIT');
    expect(await page.evaluate(() => window.__pii.output().text)).not.toBe(baseline);

    await setColumn(page, 8, 'auto');
    expect(await page.evaluate(() => window.__pii.output().text)).toBe(baseline);
    await expect(page.getByTestId('col-left-out')).toHaveCount(0);

    problems();
  } finally {
    await context.close();
  }
});
