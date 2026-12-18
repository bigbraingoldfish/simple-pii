// CORE-E16: every action after loading a large file answers within a second or
// shows progress with Cancel, and the preview/filter use indexed lookups.
import { test, expect } from '@playwright/test';
import {
  openRailEntry,
  openColumnsSheet,
  closeColumnsSheet,
  ensureRailOpen,
} from './helpers/rail.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import {
  loadDataset,
  scanDataset,
  scanAsync,
  buildCellIndex,
  cellKey,
} from '../src/engine/scan.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

function buildLargeCsv() {
  const header = 'name,email,phone,city,order_id,date,amount,note';
  const firstNames = ['Dana', 'Kevin', 'Maria', 'Sam', 'Leah', 'Robert', 'Priya', 'Tomas', 'Maya', 'Dev'];
  const lastNames = ['Whitfield', 'Walsh', 'Gonzalez', 'Rivera', 'Kim', 'Singh', 'Tremblay', 'Novak', 'Chen', 'Patel'];
  const cities = ['Springfield', 'Portland', 'Madison', 'Riverton', 'Lakewood', 'Fairview', 'Georgetown', 'Clinton'];
  const filler = [
    'Customer reports the package arrived late and asks for a replacement before Friday',
    'Customer asks for a new invoice because the previous copy was lost yesterday',
    'User says the login page does not work on a phone and needs a password reset today',
    'Customer wonders about the status of the refund and asks us to confirm by email',
  ];
  const cardNote =
    'Customer reports card number 4111 1111 1111 1112 was charged twice and wants a refund';
  let seed = 123456789;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const rows = [];
  let bytes = header.length + 1;
  const target = 6 * 1024 * 1024 + 65536;
  let i = 0;
  while (bytes < target) {
    const r = next();
    const baseNote = filler[r % filler.length];
    const longNote = [];
    for (let k = 0; k < 12; k += 1) {
      longNote.push(baseNote + ' item ' + ((r + k) % 100000));
    }
    const note = i < 10 ? cardNote : longNote.join('. ') + '.';
    const line = [
      firstNames[r % firstNames.length] + ' ' + lastNames[(r >>> 3) % lastNames.length],
      'customer' + i + '@example.com',
      '312-555-' + String(1000 + (i % 9000)),
      cities[(r >>> 5) % cities.length],
      'ORD-' + String(100000 + i),
      '2026-11-' + String(10 + (i % 18)),
      String(10 + (i % 900)) + '.00',
      note,
    ].join(',');
    rows.push(line);
    bytes += line.length + 1;
    i += 1;
  }
  return header + '\n' + rows.join('\n') + '\n';
}

test('byCell index matches direct grouping for scanDataset and scanAsync', async () => {
  const bytes = new TextEncoder().encode(
    fs.readFileSync(path.join(root, 'fixtures', 'samples', 'support-tickets.csv'), 'utf8')
  );
  const loaded = loadDataset('support-tickets.csv', bytes, R);
  expect(loaded.error).toBeUndefined();
  const ds = loaded.dataset;
  const sync = scanDataset(ds, {}, R);
  const asyncRes = await scanAsync(ds, {}, R);

  const direct = new Map();
  for (const d of sync.detections) {
    if (d.row == null || d.col == null) continue;
    const k = cellKey(d.row, d.col);
    if (!direct.has(k)) direct.set(k, []);
    direct.get(k).push(d.id);
  }

  expect([...sync.byCell.keys()].sort()).toEqual([...direct.keys()].sort());
  expect([...asyncRes.byCell.keys()].sort()).toEqual([...direct.keys()].sort());
  for (const [k, ids] of direct) {
    expect(sync.byCell.get(k).map((d) => d.id)).toEqual(ids);
    expect(asyncRes.byCell.get(k).map((d) => d.id)).toEqual(ids);
  }

  const idx = buildCellIndex([
    { id: 'd1', row: 1, col: 0 },
    { id: 'd2', row: 2, col: 3 },
  ]);
  expect(idx.get(cellKey(1, 0))[0].id).toBe('d1');
  expect(idx.get(cellKey(9, 9))).toBeUndefined();
  expect(buildCellIndex([{ id: 'x', start: 0, end: 1 }]).size).toBe(0);
});

async function measureClick(page, selector, value) {
  await page.evaluate(
    ({ selector, value, isSelect }) => {
      window.__longTasks = [];
      if (window.__ltObs) {
        try {
          window.__ltObs.disconnect();
        } catch {
          /* ignore */
        }
      }
      window.__ltObs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__longTasks.push({ startTime: e.startTime, duration: e.duration });
        }
      });
      try {
        window.__ltObs.observe({ type: 'longtask' });
      } catch {
        /* longtask not observable in this browser */
      }
      const el = document.querySelector(selector);
      if (!el) throw new Error('missing element: ' + selector);
      let settleResolve;
      window.__settled = new Promise((resolve) => {
        settleResolve = resolve;
      });
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        settleResolve(true);
      };
      window.__clickStart = performance.now();
      if (isSelect) {
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.click();
      }
      requestAnimationFrame(() => requestAnimationFrame(finish));
      const poll = setInterval(() => {
        const p = document.querySelector('[data-testid="scan-progress"]');
        if (p && !p.hidden) {
          clearInterval(poll);
          finish();
        }
      }, 10);
      setTimeout(() => {
        clearInterval(poll);
        finish();
      }, 900);
    },
    { selector, value: value === undefined ? null : value, isSelect: value !== undefined }
  );

  await page.evaluate(() => window.__settled);
  const elapsed = await page.evaluate(() => performance.now() - window.__clickStart);
  expect(elapsed, 'settle time for ' + selector).toBeLessThanOrEqual(1000);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('scan-progress')).toBeHidden();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 80)));
  const longTasks = await page.evaluate(() => {
    if (window.__ltObs) {
      try {
        for (const e of window.__ltObs.takeRecords()) {
          window.__longTasks.push({ startTime: e.startTime, duration: e.duration });
        }
      } catch {
        /* ignore */
      }
      window.__ltObs.disconnect();
      window.__ltObs = null;
    }
    return window.__longTasks.filter((t) => t.startTime >= window.__clickStart);
  });
  for (const t of longTasks) {
    expect(t.duration, 'longtask after ' + selector).toBeLessThanOrEqual(200);
  }
}

async function sameAsRecorded(page) {
  return page.evaluate(() => {
    const out = window.__pii.output();
    return Boolean(out && out.ok) && out.text === window.__recordedText;
  });
}

test('large file actions settle within a second and undo restores the output', async ({
  page,
  context,
}) => {
  test.setTimeout(240000);
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  const csv = buildLargeCsv();
  expect(csv.length).toBeGreaterThanOrEqual(6 * 1024 * 1024);
  await page.setInputFiles('[data-testid="file-input"]', {
    name: 'large-orders.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  await page.waitForFunction(
    () => window.__pii.datasets().length === 1,
    null,
    { timeout: 120000 }
  );
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible();

  // Decide the first required item through the UI.
  await page.getByTestId('go-to-decision').click();
  await expect(page.getByTestId('needs-you')).toBeVisible();
  const firstApply = page
    .locator('[data-testid="needs-you"] [data-testid="decide-change"]')
    .first();
  await expect(firstApply).toBeVisible();
  // Measure the click on the first required item.
  await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="needs-you"] [data-testid="decide-change"]');
    btn.setAttribute('data-measure-target', 'first-apply');
  });
  await measureClick(page, '[data-measure-target="first-apply"]');
  await page.evaluate(() => window.__pii.whenIdle());

  // Finish all remaining pending restricted items, then record the output.
  const info = await page.evaluate(async () => {
    let guard = 0;
    for (;;) {
      const pending = window.__pii
        .detections()
        .filter((d) => d.status === 'pending' && d.type === 'CARD_NUMBER');
      if (!pending.length || guard >= 40) break;
      guard += 1;
      await window.__pii.decide(pending[0].id, 'apply');
    }
    const out = window.__pii.output();
    window.__recordedText = out.text;
    return {
      ok: out.ok,
      pendingRestricted: window.__pii
        .detections()
        .filter((d) => d.status === 'pending' && d.type === 'CARD_NUMBER').length,
      length: out.text.length,
    };
  });
  expect(info.ok).toBe(true);
  expect(info.pendingRestricted).toBe(0);
  // The cleaned output is slightly shorter than the input because placeholders
  // replace emails, phones, and names, but it must still represent the whole file.
  expect(info.length).toBeGreaterThan(csv.length - 200000);

  // Change the city column to Skip, then undo.
  const citySelector = '#columns-sheet [data-testid="column-mode"][data-col="3"]';
  await openColumnsSheet(page);
  await measureClick(page, citySelector, 'SKIP');
  await page.getByTestId('toast-undo').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('scan-progress')).toBeHidden();
  expect(await sameAsRecorded(page)).toBe(true);
  await closeColumnsSheet(page);

  // Add a term, cancel the rescan, confirm the term is gone.
  await page.evaluate(() => {
    document.querySelector('[data-testid="term-open"]').click();
  });
  await expect(page.getByTestId('term-dialog')).toBeVisible();
  await page.getByTestId('term-text').fill('Zebrafish');
  await page.evaluate(() => {
    document.querySelector('[data-testid="term-add"]').click();
  });
  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 1000 });
  await page.evaluate(() => {
    document.querySelector('[data-testid="scan-cancel"]').click();
  });
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('scan-progress')).toBeHidden();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="term-text"]');
    return el && el.value === '';
  });
  const afterCancel = await page.evaluate(() => window.__pii.terms());
  expect(afterCancel.some((t) => String(t.text).toLowerCase() === 'zebrafish')).toBe(false);
  expect(await sameAsRecorded(page)).toBe(true);

  // Add the term again, then remove it via the term list.
  await page.getByTestId('term-text').fill('Zebrafish');
  await measureClick(page, '[data-testid="term-add"]');
  const removeSelector =
    '[data-testid="term-item"][data-term="zebrafish"] [data-testid="term-remove"]';
  await page.waitForSelector(removeSelector);
  await page.evaluate((sel) => {
    const btn = document.querySelector(sel);
    if (!btn) throw new Error('term remove button missing');
    btn.click();
  }, removeSelector);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('scan-progress')).toBeHidden();
  expect(await sameAsRecorded(page)).toBe(true);
  await page.evaluate(() => {
    const close = document.querySelector('[data-testid="term-close"]');
    if (close) close.click();
  });

  // Toggle Only rows with changes.
  const expectedChangedRows = await page.evaluate(() => {
    const T = window.__pii.treatments();
    const rows = new Set();
    for (const d of window.__pii.detections()) {
      if (d.status === 'applied' && d.row != null && T[d.type] !== 'keep') rows.add(d.row);
    }
    return Math.min(50, rows.size);
  });
  const beforeRows = await page.locator('#grid tbody tr').count();
  await measureClick(page, '[data-testid="filter-changed"]');
  const afterRows = await page.locator('#grid tbody tr').count();
  expect(afterRows).toBe(expectedChangedRows);
  expect(afterRows).toBeLessThanOrEqual(beforeRows);
  await measureClick(page, '[data-testid="filter-changed"]');
  expect(await sameAsRecorded(page)).toBe(true);

  // Change the NAME treatment to mask, then undo.
  const previousName = await page.evaluate(() => window.__pii.treatments().NAME);
  await ensureRailOpen(page);
  await openRailEntry(page, 'NAME');
  // Selecting a rail row filters the table and the helper clears that again,
  // so select the row once more to open its treatment control for the click.
  await page.locator('[data-testid="rail-type-head"][data-type="NAME"]').click();
  await measureClick(page, '[data-testid="treatment-seg"][data-type="NAME"] [data-testid="treatment-opt"][data-value="mask"]');
  await page.getByTestId('toast-undo').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('scan-progress')).toBeHidden();
  expect(await sameAsRecorded(page)).toBe(true);
  expect(await page.evaluate(() => window.__pii.treatments().NAME)).toBe(previousName);
  if ((await page.locator('[data-testid="type-filter-clear"]').count()) > 0) {
    await page.locator('[data-testid="type-filter-clear"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }

  // Selecting a rail row on the 6 MB file answers within a second.
  await ensureRailOpen(page);
  const railRowSelector =
    (await page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]').count()) > 0
      ? '[data-testid="rail-chip"][data-type="CARD_NUMBER"]'
      : '[data-testid="rail-type-head"]';
  await measureClick(page, railRowSelector);
  await expect(page.getByTestId('type-filter')).toBeVisible();
  const filteredRowCount = await page.locator('#grid tbody tr').count();
  expect(filteredRowCount).toBeGreaterThan(0);
  expect(filteredRowCount).toBeLessThanOrEqual(50);
  await page.locator('[data-testid="type-filter-clear"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('type-filter')).toHaveCount(0);
  expect(await sameAsRecorded(page)).toBe(true);

  await expect(page.getByTestId('scan-progress')).toBeHidden();
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});
