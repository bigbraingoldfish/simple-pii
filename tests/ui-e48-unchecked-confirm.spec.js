// UI-E48 — nothing sent by surprise: grouped column options with a help line,
// unchecked columns shown and counted, and the confirm dialog on every export.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { openColumnsSheet, closeColumnsSheet } from './helpers/rail.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const rules = JSON.parse(
  fs.readFileSync(new URL('../fixtures/rules-v1.json', import.meta.url), 'utf8')
);

const HELP_TEXT =
  'Auto finds details for you. Send as written skips the column and asks you to confirm each export. Leave out drops it from the download.';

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

async function chipText(page, col) {
  return (
    await page
      .locator('#columns-sheet [data-testid="column-row"][data-col="' + col + '"] [data-testid="column-chip"]')
      .textContent()
  ).trim();
}

async function setDescriptionMode(page, mode) {
  await openColumnsSheet(page);
  await page
    .locator('#columns-sheet [data-testid="column-mode"][data-col="7"]')
    .selectOption(mode);
  await page.evaluate(() => window.__pii.whenIdle());
  await closeColumnsSheet(page);
  await expect(page.locator('#columns-sheet')).toBeHidden();
}

test('column options are grouped and explained', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await openColumnsSheet(page);

    await expect(page.getByTestId('column-help')).toBeVisible();
    expect(await page.getByTestId('column-help').textContent()).toBe(HELP_TEXT);

    const groups = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#columns-sheet select.column-mode')[0].querySelectorAll('optgroup')).map(
        (g) => ({
          label: g.getAttribute('label'),
          options: Array.from(g.querySelectorAll('option')).map((o) => ({
            value: o.value,
            label: o.textContent.trim(),
          })),
        })
      )
    );
    expect(groups).toHaveLength(3);
    expect(groups[0].label).toBe('Find details automatically');
    expect(groups[0].options).toEqual([
      { value: 'auto', label: 'Auto (recommended)' },
      { value: 'TEXT', label: 'Scan as free text' },
    ]);
    expect(groups[1].label).toBe('Treat the whole column as');
    expect(groups[1].options.map((o) => o.value)).toEqual(rules.catalog.map((c) => c.type));
    expect(groups[2].label).toBe("Don't change this column");
    expect(groups[2].options).toEqual([
      { value: 'SKIP', label: 'Send as written (not checked)' },
      { value: 'OMIT', label: 'Leave out of the download' },
    ]);

    expect(await chipText(page, 7)).toBe('Scanned as text');
    expect(await chipText(page, 3)).toBe('Found: Person name');
    expect(await chipText(page, 4)).toBe('Found: Email address');

    await page
      .locator('#columns-sheet [data-testid="column-mode"][data-col="7"]')
      .selectOption({ label: 'Send as written (not checked)' });
    await page.evaluate(() => window.__pii.whenIdle());
    await closeColumnsSheet(page);
    await openColumnsSheet(page);
    expect(await chipText(page, 7)).toBe('Not checked');
    await closeColumnsSheet(page);

    problems();
  } finally {
    await context.close();
  }
});

test('a column sent as written is shown, counted and confirmed on every export', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');

    for (let i = 0; i < 10; i += 1) {
      const card = page.locator('[data-testid="needs-you"] [data-testid="decide-change"]');
      if ((await card.count()) === 0) break;
      if (!(await card.first().isVisible().catch(() => false))) break;
      await card.first().click();
      await page.evaluate(() => window.__pii.whenIdle());
    }
    await expect(page.locator('[data-testid="needs-you"] [data-testid="decide-change"]')).toHaveCount(0);
    await page.evaluate(() => window.__pii.whenIdle());
    const original = await page.evaluate(() => window.__pii.output().text);

    await setDescriptionMode(page, 'SKIP');

    // The skipped column stays in "Columns with personal details".
    await expect(page.getByTestId('cols-personal')).toHaveAttribute('aria-pressed', 'true');
    const header = page.locator('#grid th[data-col="7"]');
    await expect(header).toBeVisible();
    await expect(header).toContainText('Not checked');
    const colour = await page.evaluate(() => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      probe.style.color = 'var(--attn)';
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      const note = document.querySelector('#grid th[data-col="7"] [data-testid="col-not-changed"]');
      return { resolved, actual: getComputedStyle(note).color };
    });
    expect(colour.actual).toBe(colour.resolved);

    await expect(page.getByTestId('kept-summary')).toHaveText('1 column not checked');

    // Download: the confirm dialog names the column and no download runs first.
    let fired = false;
    const early = page.waitForEvent('download', { timeout: 500 }).then(
      (dl) => {
        fired = true;
        return dl;
      },
      () => null
    );
    await page.getByTestId('download-clean').click();
    const dialog = page.getByTestId('kept-confirm');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-title')).toHaveText(
      'Send 1 unchecked column as written?'
    );
    const items = page.getByTestId('kept-confirm-item');
    await expect(items).toHaveCount(1);
    expect((await items.first().textContent()).trim()).toBe(
      'Description column (24 rows, not checked)'
    );
    await expect(page.getByTestId('kept-confirm-review')).toBeHidden();
    await early;
    expect(fired).toBe(false);

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('kept-confirm-go').click();
    const download = await downloadPromise;
    await expect(dialog).toBeHidden();
    expect(download.suggestedFilename()).toBe('support-tickets-clean.csv');
    const filePath = await download.path();
    const fileText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const outText = await page.evaluate(() => window.__pii.output().text);
    expect(fileText).toBe(outText);

    // A second download asks again.
    await page.getByTestId('download-clean').click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('kept-confirm-cancel').click();
    await expect(dialog).toBeHidden();

    // Copy asks too.
    await page.getByTestId('copy-clean').click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-go')).toHaveText('Copy anyway');
    await page.getByTestId('kept-confirm-go').click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(() => page.evaluate(async () => window.__pii.lastCopied))
      .toBe(outText);

    await page.getByTestId('done-back').click();
    await expect(page.getByTestId('review-step')).toBeVisible();

    // Back to automatic: the file is exactly as before and no summary shows.
    await setDescriptionMode(page, 'auto');
    expect(await page.evaluate(() => window.__pii.output().text)).toBe(original);
    await expect(page.getByTestId('kept-summary')).toHaveCount(0);

    // Kept details plus an unchecked column are counted together. (Keeping a
    // type that lives in the skipped column would leave 0 details to keep, so
    // this keeps Phone numbers from their own column alongside the skip.)
    await page.evaluate(async () => {
      await window.__pii.setTreatment('PHONE', 'keep');
      await window.__pii.whenIdle();
    });
    await setDescriptionMode(page, 'SKIP');
    await expect(page.getByTestId('kept-summary')).toHaveText(
      '8 kept as written, 1 column not checked'
    );
    await page.getByTestId('download-clean').click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-title')).toHaveText(
      'Send 8 details and 1 unchecked column as written?'
    );
    const both = page.getByTestId('kept-confirm-item');
    await expect(both).toHaveCount(2);
    expect((await both.nth(1).textContent()).trim()).toBe(
      'Description column (24 rows, not checked)'
    );
    await page.getByTestId('kept-confirm-cancel').click();
    await expect(dialog).toBeHidden();

    problems();
  } finally {
    await context.close();
  }
});
