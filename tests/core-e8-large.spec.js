// CORE-E8 — files up to 25 MB scan to completion, and a failed scan says so
// and recovers. Engine half imports src/engine/*.js in Node; page half drives
// the built page over http://localhost:4111.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, tableShape } from '../src/engine/scan.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const readFixture = (rel) => fs.readFileSync(path.join(HERE, '..', rel), 'utf8');

const R = compileRules(
  JSON.parse(readFixture('fixtures/rules-v1.json')),
  JSON.parse(readFixture('fixtures/lexicon-en.json'))
);
const REFERENCE = JSON.parse(readFixture('fixtures/reference-values.json'));

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const MAX_BYTES = 26214400;

// Nine columns, one planted email per row. `status` is a plain TEXT column with
// no detections of its own. The loop stops as soon as the target byte size is
// reached, so `rows` is whatever the target produced.
function buildCsv(targetBytes) {
  const header = 'name,email,phone,city,order_id,date,amount,status,note';
  const parts = [header];
  let bytes = Buffer.byteLength(header + '\n', 'utf8');
  let rows = 0;
  while (bytes < targetBytes) {
    rows += 1;
    const line =
      `Person${rows} Example,user${rows}@example.com,+1 312 555 0148,Springfield,` +
      `ORD-${100000 + rows},2026-03-02,${rows}.50,open,` +
      `Ticket ${rows} mentions a refund and a shipping delay`;
    parts.push(line);
    bytes += Buffer.byteLength(line + '\n', 'utf8');
  }
  const text = parts.join('\n') + '\n';
  return { text, planted: rows, rows, bytes: Buffer.byteLength(text, 'utf8') };
}

const BIG_13 = buildCsv(13000000);
const BIG_25 = buildCsv(25000000);

test.describe('engine', () => {
  test('13 MB CSV scans to completion with every planted email found', () => {
    test.setTimeout(300000);
    const dsRes = loadDataset('big.csv', new TextEncoder().encode(BIG_13.text), R);
    expect(dsRes.error).toBeUndefined();
    const ds = dsRes.dataset;
    expect(tableShape(ds).width).toBe(9);
    expect(ds.rows.length - 1).toBe(BIG_13.rows);

    let out;
    expect(() => {
      out = scanDataset(ds, {}, R);
    }).not.toThrow();
    expect(out.detections.filter((d) => d.type === 'EMAIL').length).toBe(BIG_13.planted);
    expect(out.detections.length).toBeGreaterThanOrEqual(BIG_13.planted);
  });

  test('a 25 MB CSV (under the 25 MB limit) scans to completion', () => {
    test.setTimeout(300000);
    expect(BIG_25.bytes).toBeLessThan(MAX_BYTES);
    const dsRes = loadDataset('big25.csv', new TextEncoder().encode(BIG_25.text), R);
    expect(dsRes.error).toBeUndefined();
    const ds = dsRes.dataset;
    expect(tableShape(ds).width).toBe(9);

    let out;
    expect(() => {
      out = scanDataset(ds, {}, R);
    }).not.toThrow();
    expect(out.detections.length).toBeGreaterThanOrEqual(BIG_25.rows);
  });
});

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

async function uploadText(page, name, text) {
  await page.getByTestId('file-input').setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(text, 'utf8'),
  });
}

test.describe('page', () => {
  test('13 MB and 25 MB uploads show progress above 0 within 2 s and finish', async ({
    browser,
  }) => {
    test.setTimeout(300000);
    const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser);
    try {
      for (const [name, big] of [
        ['big-13mb.csv', BIG_13],
        ['big-25mb.csv', BIG_25],
      ]) {
        await uploadText(page, name, big.text);
        // Progress must move off 0% quickly, not sit at 0 forever.
        await page.waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="scan-progress"]');
            return el && !el.hidden && Number(el.getAttribute('aria-valuenow')) > 0;
          },
          null,
          { timeout: 2000, polling: 50 }
        );
        await page.waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="scan-progress"]');
            return !!el && el.hidden;
          },
          null,
          { timeout: 300000, polling: 200 }
        );
        await expect
          .poll(() => page.evaluate(async () => window.__pii.datasets().length), { timeout: 300000 })
          .toBe(1);
        const described = await page.evaluate(async () => window.__pii.datasets()[0]);
        expect(described.rows).toBe(big.rows);
        await page.evaluate(async () => window.__pii.reset());
        await expect.poll(() => page.evaluate(async () => window.__pii.datasets().length)).toBe(0);
      }
      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
      for (const url of requests) expect(url.startsWith(ORIGIN)).toBe(true);
    } finally {
      await context.close();
    }
  });

  test('cancel during a large scan returns to Add, then a rescan completes', async ({
    browser,
  }) => {
    test.setTimeout(300000);
    const { context, page, pageErrors } = await openPage(browser);
    try {
      await uploadText(page, 'big-13mb.csv', BIG_13.text);
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="scan-progress"]');
          return el && !el.hidden && Number(el.getAttribute('aria-valuenow')) >= 1;
        },
        null,
        { timeout: 300000, polling: 50 }
      );
      const started = Date.now();
      await page.getByTestId('scan-cancel').click();
      await expect(page.getByTestId('dropzone')).toBeVisible({ timeout: 1000 });
      expect(Date.now() - started).toBeLessThan(1000);
      await expect(page.getByTestId('scan-progress')).toBeHidden();
      expect(await page.evaluate(async () => window.__pii.datasets().length)).toBe(0);
      await expect(page.getByTestId('load-note')).toHaveText(
        'Stopped. Nothing from that file was kept.'
      );

      await uploadText(page, 'big-13mb.csv', BIG_13.text);
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="scan-progress"]');
          return el && !el.hidden && Number(el.getAttribute('aria-valuenow')) > 0;
        },
        null,
        { timeout: 2000, polling: 50 }
      );
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="scan-progress"]');
          return !!el && el.hidden;
        },
        null,
        { timeout: 300000, polling: 200 }
      );
      await expect
        .poll(() => page.evaluate(async () => window.__pii.datasets().length), { timeout: 300000 })
        .toBe(1);
      const described = await page.evaluate(async () => window.__pii.datasets()[0]);
      expect(described.rows).toBe(BIG_13.rows);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('a forced scan error is shown in plain words and the page recovers', async ({
    browser,
  }) => {
    test.setTimeout(120000);
    const { context, page, pageErrors } = await openPage(browser);
    try {
      await page.evaluate(async () => window.__pii.failNextScan());
      await page.getByTestId('sample-tickets').click();

      const error = page.getByTestId('load-error');
      await expect(error).toBeVisible();
      await expect(error).toContainText("We couldn't finish checking this file");
      await expect(page.getByTestId('scan-progress')).toBeHidden();
      await expect(page.getByTestId('dropzone')).toBeVisible();
      expect(await page.evaluate(async () => window.__pii.datasets().length)).toBe(0);

      await page.getByTestId('sample-tickets').click();
      await expect(error).toBeHidden({ timeout: 30000 });
      await expect(page.getByTestId('scan-progress')).toBeHidden({ timeout: 30000 });
      await expect.poll(() => page.evaluate(async () => window.__pii.datasets().length)).toBe(1);
      const summary = await page.evaluate(async () => window.__pii.summary());
      expect(summary.detected).toBe(REFERENCE.samples.tickets.summary.detected);
      expect(summary.mustDecide).toBe(REFERENCE.samples.tickets.summary.mustDecide);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
