import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(readFileSync(resolve(here, '../fixtures/reference-values.json'), 'utf8'));
const tickets = reference.samples.tickets;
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

  // (1) Findings panel
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('findings-summary')).toHaveText('119 items in 17 types');

  const expectedTypes = Object.keys(tickets.counts);
  const rows = page.locator('[data-testid="type-row"]');
  await expect(rows).toHaveCount(expectedTypes.length);
  expect(await rows.evaluateAll((els) => els.map((el) => el.dataset.type))).toEqual(expectedTypes);

  const counts = await page
    .locator('[data-testid="type-row"]')
    .evaluateAll((els) =>
      Object.fromEntries(
        els.map((el) => [el.dataset.type, el.querySelector('[data-testid="type-count"]').textContent])
      )
    );
  for (const type of expectedTypes) {
    expect(counts[type]).toBe(String(tickets.counts[type]));
  }

  const cardSelect = page.locator('[data-testid="treatment-select"][data-type="CARD_NUMBER"]');
  await expect(cardSelect.locator('option')).toHaveText(['Mask', 'Remove']);
  await expect(
    page.locator('[data-testid="type-row"][data-type="CARD_NUMBER"] [data-testid="type-lock"]')
  ).toBeVisible();
  await expect(
    page.locator('[data-testid="type-row"][data-type="EMAIL"] [data-testid="type-example"]')
  ).toHaveText('maria.gonzalez@example.com \u2192 [EMAIL_1]');

  // (2) Original view
  await expect(page.locator('#grid tbody tr')).toHaveCount(24);
  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u201324 of 24');
  await expect(page.locator('[data-testid="hl"]')).toHaveCount(119);
  await expect(page.locator('[data-testid="hl"][data-status="pending"]')).toHaveCount(3);

  const cellMarks = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('#grid td[data-row="1"][data-col="7"] [data-testid="hl"]')
    ).map((el) => el.dataset.type)
  );
  expect(cellMarks).toEqual(['CARD_NUMBER', 'CARD_EXPIRY', 'CARD_CVV', 'NAME']);

  const markAttrs = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="hl"]')).every(
      (el) => el.getAttribute('tabindex') === '0' && el.getAttribute('role') === 'button'
    )
  );
  expect(markAttrs).toBe(true);

  // (3) Cleaned view and live treatment changes
  await page.getByTestId('view-clean').click();
  expect(await cellText(page, 1, 7)).toBe(tickets.cleanedRows['1'][7]);

  await page
    .locator('[data-testid="treatment-select"][data-type="EMAIL"]')
    .selectOption('mask');
  expect(await cellText(page, 1, 4)).toBe('m***@example.com');
  expect(await page.evaluate(() => window.__pii.treatments().EMAIL)).toBe('mask');

  await page
    .locator('[data-testid="treatment-select"][data-type="EMAIL"]')
    .selectOption('placeholder');
  expect(await cellText(page, 1, 4)).toBe('[EMAIL_1]');

  expect(await page.evaluate(() => window.__pii.output().text)).toContain('[EMAIL_1]');
  expect(await page.evaluate(() => window.__pii.output().name)).toBe('support-tickets-clean.csv');

  // (4) Columns panel
  await expect(page.locator('[data-testid="column-row"]')).toHaveCount(11);
  const chips = await page.evaluate(() =>
    Object.fromEntries(
      Array.from(document.querySelectorAll('[data-testid="column-row"]')).map((el) => [
        el.dataset.col,
        el.querySelector('[data-testid="column-chip"]').textContent,
      ])
    )
  );
  expect(chips['3']).toBe('Person name');
  expect(chips['4']).toBe('Email address');
  expect(chips['5']).toBe('Phone number');
  expect(chips['8']).toBe('Person name');
  const scannedAsText = ['0', '1', '2', '6', '7', '9', '10'];
  for (const col of scannedAsText) expect(chips[col]).toBe('Scanned as text');

  await page.locator('[data-testid="column-mode"][data-col="8"]').selectOption('SKIP');
  expect(await page.evaluate(() => window.__pii.summary().detected)).toBe(95);
  await expect(page.locator('#grid td[data-col="8"] [data-testid="hl"]')).toHaveCount(0);

  await page.locator('[data-testid="column-mode"][data-col="8"]').selectOption('auto');
  expect(await page.evaluate(() => window.__pii.summary().detected)).toBe(119);

  // (5) Row filter
  await page.evaluate(() =>
    window.__pii.loadText('f.csv', 'id,note\n1,hello\n2,call 312-555-0148\n3,fine\n')
  );
  await page.getByTestId('filter-changed').check();
  await expect(page.locator('#grid tbody tr')).toHaveCount(1);

  // (6) Paging through 120 rows
  const rows120 = 'id,note\n' + Array.from({ length: 120 }, (_, i) => `${i + 1},row ${i + 1}`).join('\n') + '\n';
  await page.evaluate((text) => window.__pii.loadText('big.csv', text), rows120);
  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u201350 of 120');
  await page.getByTestId('page-next').click();
  await expect(page.getByTestId('page-info')).toHaveText('Rows 51\u2013100 of 120');
  await page.getByTestId('page-next').click();
  await expect(page.getByTestId('page-info')).toHaveText('Rows 101\u2013120 of 120');
  await expect(page.getByTestId('page-next')).toBeDisabled();

  // (7) Header toggle
  await page.evaluate(() => window.__pii.loadText('two.csv', 'jane@example.com,Jane\nbob@example.com,Bob\n'));
  await expect(page.getByTestId('header-toggle')).not.toBeChecked();
  expect(await page.evaluate(() => window.__pii.detections().length)).toBe(4);
  await page.getByTestId('header-toggle').check();
  await expect(page.getByTestId('page-info')).toHaveText('Rows 1\u20131 of 1');

  // (8) Delimiter select
  await page.evaluate(() => window.__pii.loadText('semi.csv', 'a;b\n1;2\n'));
  await expect(page.getByTestId('delimiter-select')).toHaveValue(';');
  await expect(page.locator('[data-testid="column-row"]')).toHaveCount(2);
  await page.getByTestId('delimiter-select').selectOption(',');
  await expect(page.locator('[data-testid="column-row"]')).toHaveCount(1);

  // (9) Layout
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  const boxes = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="findings-panel"]').getBoundingClientRect();
    const grid = document.querySelector('[data-testid="grid"]').getBoundingClientRect();
    return { panelX: panel.x, gridX: grid.x };
  });
  expect(boxes.panelX).toBeLessThan(boxes.gridX);

  // The findings panel must keep its 320px basis at every width down to the
  // 899px stacking breakpoint, and its type rows must stay readable (labels on
  // one line, no overlap with the treatment select or the lock).
  for (const width of [1280, 1100, 1024, 960, 900]) {
    await page.setViewportSize({ width, height: 800 });
    const metrics = await page.evaluate(() => {
      const panelEl = document.querySelector('[data-testid="findings-panel"]');
      const panel = panelEl.getBoundingClientRect();
      const rows = [...panelEl.querySelectorAll('[data-testid="type-row"]')];
      let maxLabelWidth = Infinity;
      let maxLabelHeight = 0;
      let overlap = false;
      for (const row of rows) {
        const label = row.querySelector('.type-label');
        if (!label) continue;
        const lr = label.getBoundingClientRect();
        maxLabelWidth = Math.min(maxLabelWidth, lr.width);
        maxLabelHeight = Math.max(maxLabelHeight, lr.height);
        const select = row.querySelector('[data-testid="treatment-select"]');
        if (select && select.getBoundingClientRect().left < lr.right - 0.5) overlap = true;
      }
      return {
        panelWidth: panel.width,
        panelLeft: panel.left,
        gridLeft: document.querySelector('[data-testid="grid"]').getBoundingClientRect().left,
        docScrollWidth: document.documentElement.scrollWidth,
        maxLabelWidth,
        maxLabelHeight,
        overlap,
      };
    });
    expect(metrics.panelWidth, `panel width at ${width}px`).toBeCloseTo(320, 0);
    expect(metrics.panelLeft, `panel left of grid at ${width}px`).toBeLessThan(metrics.gridLeft);
    expect(metrics.docScrollWidth, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(width);
    expect(metrics.maxLabelWidth, `type label track width at ${width}px`).toBeGreaterThan(60);
    expect(metrics.maxLabelHeight, `type label height at ${width}px`).toBeLessThanOrEqual(60);
    expect(metrics.overlap, `treatment select overlaps label at ${width}px`).toBe(false);
  }

  await page.setViewportSize({ width: 900, height: 800 });
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(900);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);

  await context.close();
});
