import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  chooseTreatment,
  openRailEntry,
  openColumnsSheet,
  setColumnMode,
  closeColumnsSheet,
  ensureRailOpen,
} from './helpers/rail.js';



async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

async function ensureDetailsOpen(page) {
  await ensureFileMenuOpen(page);
  const details = page.locator('#file-details');
  if ((await details.count()) > 0 && !(await details.evaluate((el) => el.open))) {
    await details.locator('summary').click();
  }
}

async function closeFileMenu(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && (await menu.isVisible())) {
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
const tickets = reference.samples.tickets;
const rules = JSON.parse(readFileSync(resolve(here, '../fixtures/rules-v1.json'), 'utf8'));
const prefixTypes = rules.catalog.filter((c) => c.prefix != null).map((c) => c.type);
const chipTypes = rules.catalog.filter((c) => c.prefix == null).map((c) => c.type);
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, options = {}) {
  // The Review panels open by default at 1400px and above; use that width here
  // so the findings and column controls are usable without an extra click.
  const context = await browser.newContext({ viewport: { width: 1440, height: 800 }, ...options });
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

async function cellText(page, row, col) {
  return page.evaluate(
    ({ row, col }) => {
      const td = document.querySelector(`#grid td[data-row="${row}"][data-col="${col}"]`);
      return td ? td.textContent : null;
    },
    { row, col }
  );
}

test('the Review step lists findings, shows highlights, and follows treatments', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  // (1) Findings rail
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('rail-intro')).toHaveText(
    'We found 119 personal details in 24 rows. Everything below is already handled with safe defaults.'
  );

  const expectedTypes = Object.keys(tickets.counts);
  const expectedPrefix = prefixTypes.filter((t) => tickets.counts[t] > 0);
  const expectedChips = chipTypes.filter((t) => tickets.counts[t] > 0);
  const types = page.locator('[data-testid="rail-type"]');
  await expect(types).toHaveCount(expectedPrefix.length);
  expect(await types.evaluateAll((els) => els.map((el) => el.dataset.type))).toEqual(
    expectedPrefix
  );
  const chipsLoc = page.locator('[data-testid="rail-chip"]');
  await expect(chipsLoc).toHaveCount(expectedChips.length);
  expect(await chipsLoc.evaluateAll((els) => els.map((el) => el.dataset.type))).toEqual(
    expectedChips
  );

  const counts = await page.locator('[data-testid="rail-type"]').evaluateAll((els) =>
    Object.fromEntries(
      els.map((el) => [
        el.dataset.type,
        el.querySelector('[data-testid="rail-count"]').textContent,
      ])
    )
  );
  for (const type of expectedPrefix) {
    expect(counts[type]).toBe(Number(tickets.counts[type]).toLocaleString('en-US') + ' found');
  }

  const cardChip = page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]');
  await cardChip.click();
  await expect(
    page.locator(
      '[data-testid="treatment-seg"][data-type="CARD_NUMBER"] [data-testid="treatment-name"]'
    )
  ).toHaveText(['Mask', 'Remove']);
  const secretInfo = await page
    .locator('[data-testid="rail-chip"][data-type="SECRET"]')
    .evaluate((el) => ({
      tag: el.tagName,
      role: el.getAttribute('role'),
      pressed: el.getAttribute('aria-pressed'),
    }));
  expect(secretInfo).toEqual({ tag: 'BUTTON', role: null, pressed: 'false' });
  await expect(
    page.locator('#rail').getByRole('button', { name: /^Password or secret key/ })
  ).toHaveCount(1);
  await expect(
    page.locator('[data-testid="rail-type"][data-type="EMAIL"] [data-testid="rail-example"]')
  ).toHaveText('[EMAIL_1]');
  await page.getByTestId('type-filter-clear').click();
  await page.evaluate(() => window.__pii.whenIdle());

  // (2) Original view
  await expect(page.locator('#grid tbody tr')).toHaveCount(24);
  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u201324 of 24');
  await ensureOriginal(page);
  await expect(page.locator('[data-testid="hl"]')).toHaveCount(119);
  await ensureOriginal(page);
  await expect(page.locator('[data-testid="hl"][data-status="pending"]')).toHaveCount(3);

  const cellMarks = await page.evaluate(async () =>
    Array.from(
      document.querySelectorAll('#grid td[data-row="1"][data-col="7"] [data-testid="hl"]')
    ).map((el) => el.dataset.type)
  );
  expect(cellMarks).toEqual(['CARD_NUMBER', 'CARD_EXPIRY', 'CARD_CVV', 'NAME']);

  const markAttrs = await page.evaluate(async () =>
    Array.from(document.querySelectorAll('#grid [data-testid="hl"]')).every(
      (el) => el.getAttribute('tabindex') === '-1' && el.getAttribute('role') === 'button'
    )
  );
  expect(markAttrs).toBe(true);

  // (3) Cleaned view and live treatment changes
  await page.getByTestId('view-clean').click();
  expect(await cellText(page, 1, 7)).toBe(tickets.cleanedRows['1'][7]);

  await chooseTreatment(page, 'EMAIL', 'mask');
  expect(await cellText(page, 1, 4)).toBe('m***@example.com');
  expect(await page.evaluate(async () => window.__pii.treatments().EMAIL)).toBe('mask');

  await chooseTreatment(page, 'EMAIL', 'placeholder');
  expect(await cellText(page, 1, 4)).toBe('[EMAIL_1]');

  // The export API now applies the export gate: resolve the uncertain card
  // number the tickets sample ships with before reading the cleaned text.
  await page.evaluate(async () => {
    const restricted = [
      'SECRET',
      'GIFT_CARD',
      'CARD_NUMBER',
      'CARD_CVV',
      'PIN',
      'IBAN',
      'BANK_ACCOUNT',
      'SSN',
      'NINO',
    ];
    for (const d of window.__pii.detections()) {
      if (d.status === 'pending' && restricted.includes(d.type)) {
        await window.__pii.decide(d.id, 'apply');
      }
    }
  });

  expect(await page.evaluate(async () => window.__pii.output().text)).toContain('[EMAIL_1]');
  expect(await page.evaluate(async () => window.__pii.output().name)).toBe('support-tickets-clean.csv');

  // (4) Columns sheet
  await openColumnsSheet(page);
  await expect(page.locator('#columns-sheet [data-testid="column-row"]')).toHaveCount(11);
  const chips = await page.evaluate(async () =>
    Object.fromEntries(
      Array.from(
        document.querySelectorAll('#columns-sheet [data-testid="column-row"]')
      ).map((el) => [
        el.dataset.col,
        el.querySelector('[data-testid="column-chip"]').textContent,
      ])
    )
  );
  expect(chips['3']).toBe('Found: Person name');
  expect(chips['4']).toBe('Found: Email address');
  expect(chips['5']).toBe('Found: Phone number');
  expect(chips['8']).toBe('Found: Person name');
  const scannedAsText = ['0', '1', '2', '6', '7', '9', '10'];
  for (const col of scannedAsText) expect(chips[col]).toBe('Scanned as text');

  await setColumnMode(page, '#columns-sheet [data-testid="column-mode"][data-col="8"]', 'SKIP');
  expect(await page.evaluate(async () => window.__pii.summary().detected)).toBe(95);
  await closeColumnsSheet(page);
  await ensureOriginal(page);
  await expect(page.locator('#grid td[data-col="8"] [data-testid="hl"]')).toHaveCount(0);

  await setColumnMode(page, '#columns-sheet [data-testid="column-mode"][data-col="8"]', 'auto');
  expect(await page.evaluate(async () => window.__pii.summary().detected)).toBe(119);
  await closeColumnsSheet(page);

  // (5) Row filter
  await page.evaluate(async () =>
    window.__pii.loadText('f.csv', 'id,note\n1,hello\n2,call 312-555-0148\n3,fine\n')
  );
  await page.getByTestId('rows-changed').click();
  await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#grid tbody tr')).toHaveCount(1);

  // (6) Paging through 120 rows
  const rows120 = 'id,note\n' + Array.from({ length: 120 }, (_, i) => `${i + 1},row ${i + 1}`).join('\n') + '\n';
  await page.evaluate(async (text) => window.__pii.loadText('big.csv', text), rows120);
  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u201350 of 120');
  await page.getByTestId('page-next').click();
  await expect(page.getByTestId('page-info')).toHaveText('Rows 51\u2013100 of 120');
  await page.getByTestId('page-next').click();
  await expect(page.getByTestId('page-info')).toHaveText('Rows 101\u2013120 of 120');
  await expect(page.getByTestId('page-next')).toBeDisabled();

  // (7) Header toggle
  await page.evaluate(async () => window.__pii.loadText('two.csv', 'jane@example.com,Jane\nbob@example.com,Bob\n'));
  await ensureDetailsOpen(page);
  await expect(page.getByTestId('header-toggle')).not.toBeChecked();
  expect(await page.evaluate(async () => window.__pii.detections().length)).toBe(4);
  await page.getByTestId('header-toggle').check();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u20131 of 1');

  // (8) Delimiter select
  await page.evaluate(async () => window.__pii.loadText('semi.csv', 'a;b\n1;2\n'));
  await ensureDetailsOpen(page);
  await expect(page.getByTestId('delimiter-select')).toHaveValue(';');
  await closeFileMenu(page);
  await openColumnsSheet(page);
  await expect(page.locator('#columns-sheet [data-testid="column-row"]')).toHaveCount(2);
  await closeColumnsSheet(page);
  await ensureFileMenuOpen(page);
  await page.getByTestId('delimiter-select').selectOption(',');
  await page.evaluate(() => window.__pii.whenIdle());
  await closeFileMenu(page);
  await openColumnsSheet(page);
  await expect(page.locator('#columns-sheet [data-testid="column-row"]')).toHaveCount(1);
  await closeColumnsSheet(page);

  // (9) Layout: at wide widths the rail sits left of the preview; below 1180px
  // the summary sits above the preview and opens the rail as a sheet.
  const detailsEl = page.locator('#file-details');
  if ((await detailsEl.count()) > 0 && (await detailsEl.evaluate((el) => el.open))) {
    await ensureFileMenuOpen(page);
    await detailsEl.locator('summary').click();
  }
  await closeFileMenu(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('rail')).toBeVisible();
  await expect(page.locator('#rail [data-testid="rail-people"]')).toBeVisible();
  await expect(page.locator('#rail [data-testid="rail-numbers"]')).toBeVisible();

  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await ensureRailOpen(page);
    await openColumnsSheet(page);
    const metrics = await page.evaluate(async () => {
      const rail = document.querySelector('[data-testid="rail"]').getBoundingClientRect();
      const preview = document.querySelector('[data-testid="preview"]').getBoundingClientRect();
      const selects = [...document.querySelectorAll('[data-testid="column-mode"]')];
      return {
        railRight: rail.right,
        railWidth: rail.width,
        previewLeft: preview.left,
        docScrollWidth: document.documentElement.scrollWidth,
        clipped: selects.filter((s) => s.scrollWidth > s.clientWidth + 1).length,
      };
    });
    expect(metrics.railRight, `rail left of preview at ${width}px`).toBeLessThanOrEqual(
      metrics.previewLeft + 1
    );
    expect(metrics.railWidth, `rail width at ${width}px`).toBeGreaterThanOrEqual(299);
    expect(metrics.docScrollWidth, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(width);
    expect(metrics.clipped, `clipped column selects at ${width}px`).toBe(0);
    await closeColumnsSheet(page);
  }

  for (const width of [1100, 900]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByTestId('rail')).toBeHidden();
    await expect(page.getByTestId('rail-summary')).toBeVisible();
    const order = await page.evaluate(async () => {
      const summary = document.querySelector('[data-testid="rail-summary"]').getBoundingClientRect();
      const preview = document.querySelector('[data-testid="preview"]').getBoundingClientRect();
      const grid = document.querySelector('[data-testid="grid"]').getBoundingClientRect();
      return {
        summaryBottom: summary.bottom,
        previewTop: preview.top,
        gridTop: grid.top,
        docScrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(order.summaryBottom, `summary above preview at ${width}px`).toBeLessThanOrEqual(
      order.previewTop + 1
    );
    expect(order.previewTop, `preview above grid at ${width}px`).toBeLessThanOrEqual(order.gridTop);
    expect(order.docScrollWidth, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(width);

    await page.getByTestId('rail-summary').click();
    await expect(page.getByTestId('rail')).toBeVisible();
    await openColumnsSheet(page);
    const clipped = await page.evaluate(async () =>
      [...document.querySelectorAll('[data-testid="column-mode"]')].filter(
        (s) => s.scrollWidth > s.clientWidth + 1
      ).length
    );
    expect(clipped, `clipped column selects in sheet at ${width}px`).toBe(0);
    await closeColumnsSheet(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('rail')).toBeHidden();
  }

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);

  await context.close();
});
