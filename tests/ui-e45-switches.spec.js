// UI-E45 — two matching view switches: the legend on the left, the row switch
// and the column switch side by side on the right under the card.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(root, 'test-results/round7');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser, { width = 1440, height = 900 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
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

function pngDims(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('legend on the left, two switches on the right, and columns filtered the same way', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'customers');

    const geo = await page.evaluate(() => {
      const note = document.getElementById('preview-note');
      const left = document.getElementById('preview-note-left');
      const right = document.getElementById('view-filters');
      const legend = document.getElementById('color-legend');
      const rows = document.getElementById('filter-changed');
      const cols = document.getElementById('column-filter');
      const preview = document.getElementById('preview');
      const rr = rows.getBoundingClientRect();
      const cr = cols.getBoundingClientRect();
      const vr = right.getBoundingClientRect();
      const pr = preview.getBoundingClientRect();
      return {
        firstChildId: note.firstElementChild && note.firstElementChild.id,
        lastChildId: note.lastElementChild && note.lastElementChild.id,
        legendInLeft: left.contains(legend),
        rowsInRight: right.contains(rows),
        colsInRight: right.contains(cols),
        rowsBeforeCols: Boolean(rows.compareDocumentPosition(cols) & Node.DOCUMENT_POSITION_FOLLOWING),
        gap: cr.left - rr.right,
        rightEdgeDelta: Math.abs(vr.right - pr.right),
        colClass: cols.className,
        colRole: cols.getAttribute('role'),
        colLabel: cols.getAttribute('aria-label'),
        personalText: document.getElementById('cols-personal').textContent.trim(),
        personalPressed: document.getElementById('cols-personal').getAttribute('aria-pressed'),
        allText: document.getElementById('show-all-columns').textContent.trim(),
        allPressed: document.getElementById('show-all-columns').getAttribute('aria-pressed'),
        columnLines: document.querySelectorAll('#column-line, [data-testid="column-line"]').length,
      };
    });
    expect(geo.firstChildId).toBe('preview-note-left');
    expect(geo.lastChildId).toBe('view-filters');
    expect(geo.legendInLeft).toBe(true);
    expect(geo.rowsInRight).toBe(true);
    expect(geo.colsInRight).toBe(true);
    expect(geo.rowsBeforeCols).toBe(true);
    expect(Math.abs(geo.gap - 12)).toBeLessThanOrEqual(2);
    expect(geo.rightEdgeDelta).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('column-filter')).toHaveAttribute(
      'title',
      "View only. Downloads include every column that isn't left out."
    );
    expect(geo.colClass.split(/\s+/)).toContain('seg');
    expect(geo.colRole).toBe('group');
    expect(geo.colLabel).toBe('Columns');
    expect(geo.personalText).toBe('Columns with personal details');
    expect(geo.personalPressed).toBe('true');
    expect(geo.allText).toBe('All 14 columns');
    expect(geo.allPressed).toBe('false');
    expect(geo.columnLines).toBe(0);

    await expect(page.locator('#grid thead th')).toHaveCount(9);

    // Pressing the already-pressed option does nothing.
    await page.getByTestId('cols-personal').click();
    await expect(page.locator('#grid thead th')).toHaveCount(9);

    await page.getByTestId('show-all-columns').click();
    await expect(page.locator('#grid thead th')).toHaveCount(14);
    await expect(page.getByTestId('show-all-columns')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('cols-personal')).toHaveAttribute('aria-pressed', 'false');

    // Pressing the already-pressed all-columns option does nothing.
    await page.getByTestId('show-all-columns').click();
    await expect(page.locator('#grid thead th')).toHaveCount(14);

    await page.getByTestId('cols-personal').click();
    await expect(page.locator('#grid thead th')).toHaveCount(9);
    await expect(page.getByTestId('cols-personal')).toHaveAttribute('aria-pressed', 'true');

    problems();
  } finally {
    await context.close();
  }
});

test('the switches line up with the needs-you card', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await expect(page.getByTestId('needs-you')).toBeVisible();
    await expect(
      page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
    ).toBeVisible();

    const geo = await page.evaluate(() => {
      const right = document.getElementById('view-filters');
      const card = document.getElementById('needs-you');
      const preview = document.getElementById('preview');
      const vr = right.getBoundingClientRect();
      return {
        cardDelta: Math.abs(vr.right - card.getBoundingClientRect().right),
        previewDelta: Math.abs(vr.right - preview.getBoundingClientRect().right),
      };
    });
    expect(geo.cardDelta).toBeLessThanOrEqual(2);
    expect(geo.previewDelta).toBeLessThanOrEqual(2);

    await expect(page.getByTestId('column-filter')).toBeVisible();
    await expect(page.getByTestId('show-all-columns')).toHaveText('All 11 columns');

    problems();
  } finally {
    await context.close();
  }
});

test('a document has no column switch', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'email');
    await expect(page.getByTestId('column-filter')).toHaveCount(0);
    await expect(page.getByTestId('show-all-columns')).toHaveCount(0);
    await expect(page.getByTestId('filter-changed')).toHaveCount(0);
    problems();
  } finally {
    await context.close();
  }
});

test('layout holds at 1024 and 390 px', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'customers');

    await page.setViewportSize({ width: 1024, height: 768 });
    const mid = await page.evaluate(() => {
      const right = document.getElementById('view-filters');
      const legend = document.getElementById('color-legend');
      const preview = document.getElementById('preview');
      const vr = right.getBoundingClientRect();
      return {
        belowLegend: vr.top >= legend.getBoundingClientRect().bottom - 0.5,
        rightDelta: Math.abs(vr.right - preview.getBoundingClientRect().right),
        widthOk: vr.width <= preview.getBoundingClientRect().width + 1,
      };
    });
    expect(mid.belowLegend).toBe(true);
    expect(mid.rightDelta).toBeLessThanOrEqual(2);
    expect(mid.widthOk).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    // The narrow layout re-renders the preview as row cards; let that settle.
    await expect(page.locator('#row-cards')).toBeVisible();
    const small = await page.evaluate(() => {
      const right = document.getElementById('view-filters');
      const rows = document.getElementById('filter-changed');
      const cols = document.getElementById('column-filter');
      const legend = document.getElementById('color-legend');
      const vr = right.getBoundingClientRect();
      const rr = rows.getBoundingClientRect();
      const cr = cols.getBoundingClientRect();
      return {
        rowsWidthDelta: Math.abs(rr.width - vr.width),
        colsWidthDelta: Math.abs(cr.width - vr.width),
        colsBelowRows: cr.top >= rr.bottom - 0.5,
        belowLegend: vr.top >= legend.getBoundingClientRect().bottom - 0.5,
      };
    });
    expect(small.rowsWidthDelta).toBeLessThanOrEqual(1);
    expect(small.colsWidthDelta).toBeLessThanOrEqual(1);
    expect(small.colsBelowRows).toBe(true);
    expect(small.belowLegend).toBe(true);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
      .toBe(true);

    problems();
  } finally {
    await context.close();
  }
});

test('round 7 screenshot set is saved', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const files = [];
  for (const theme of ['light', 'dark']) {
    const first = await openPage(browser);
    const { context, page, problems } = first;
    try {
      if (theme === 'dark') {
        await setTheme(page, 'dark');
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      }
      await loadSample(page, 'customers');
      await expect(page.getByTestId('filter-changed')).toBeVisible();
      await expect(page.getByTestId('column-filter')).toBeVisible();
      const customersShot = path.join(SHOTS, `workspace-customers-${theme}-1440.png`);
      await page.screenshot({ path: customersShot });
      files.push(customersShot);

      await page.evaluate(() => window.__pii.reset());
      await loadSample(page, 'tickets');
      await expect(
        page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
      ).toBeVisible();
      const ticketsShot = path.join(SHOTS, `workspace-tickets-${theme}-1440.png`);
      await page.screenshot({ path: ticketsShot });
      files.push(ticketsShot);
      problems();
    } finally {
      await context.close();
    }

    const second = await openPage(browser);
    try {
      const page2 = second.page;
      if (theme === 'dark') {
        await setTheme(page2, 'dark');
        await expect(page2.locator('html')).toHaveAttribute('data-theme', 'dark');
      }
      await loadSample(page2, 'customers');
      await page2.evaluate(async () => {
        await window.__pii.setTreatment('ADDRESS', 'keep');
        await window.__pii.whenIdle();
      });
      await page2.getByTestId('download-clean').click();
      await expect(page2.getByTestId('kept-confirm')).toBeVisible();
      const keptShot = path.join(SHOTS, `kept-confirm-${theme}-1440.png`);
      await page2.screenshot({ path: keptShot });
      files.push(keptShot);
      second.problems();
    } finally {
      await second.context.close();
    }
  }

  expect(files.length).toBe(6);
  for (const file of files) {
    const buffer = fs.readFileSync(file);
    expect(buffer.length).toBeGreaterThan(0);
    expect(pngDims(buffer)).toEqual({ width: 1440, height: 900 });
  }
});
