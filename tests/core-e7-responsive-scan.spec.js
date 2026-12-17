// CORE-E7: a mid-sized export must show progress at once, leave the page
// responsive, and cancel the moment it is asked to.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const reference = JSON.parse(
  fs.readFileSync(path.join(root, 'fixtures', 'reference-values.json'), 'utf8')
);

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const TARGET_BYTES = 6 * 1024 * 1024;

// Seeded, deterministic 6 MB 8-column CSV. Every row plants exactly one email.
function buildCsv(targetBytes) {
  const rows = ['name,email,phone,city,order_id,date,amount,note'];
  let planted = 0;
  let size = rows[0].length + 1;
  for (let i = 0; size < targetBytes; i += 1) {
    const email = `user${i}@example.com`;
    planted += 1;
    const row = [
      `Person${i} Example`,
      email,
      '+1 312 555 0148',
      'Springfield',
      `ORD-${100000 + i}`,
      '2026-03-02',
      `${i}.50`,
      `Ticket ${i} mentions a refund and a shipping delay`,
    ].join(',');
    rows.push(row);
    size += row.length + 1;
  }
  return { text: rows.join('\n') + '\n', planted, bytes: size };
}

const { text: BIG_CSV, planted: PLANTED_EMAILS, bytes: BIG_BYTES } = buildCsv(TARGET_BYTES);

test('a 6 MB CSV shows progress, stays responsive, cancels at once, and finishes under a minute', async ({
  browser,
}) => {
  expect(BIG_BYTES).toBeGreaterThanOrEqual(6 * 1024 * 1024);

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

  // Sample every animation frame so we can see the longest main-thread block.
  // Also stamp the change event inside the page and the first frame on which
  // the progress bar is on screen, so time-to-progress is measured from the
  // moment the app receives the file (capture phase runs before the app's
  // onchange handler) and excludes Playwright's file transfer into the browser.
  await page.evaluate(async () => {
    window.__rafGaps = [];
    window.__scanStarts = [];
    window.__scanEnds = [];
    window.__rafSampling = true;
    window.__progressTiming = { changeAt: null, appearedAt: null };
    window.addEventListener(
      'change',
      (e) => {
        const target = e.target;
        if (
          target &&
          (target.id === 'file-input' ||
            (target.getAttribute && target.getAttribute('data-testid') === 'file-input')) &&
          window.__progressTiming.changeAt === null
        ) {
          window.__progressTiming.changeAt = performance.now();
        }
      },
      true
    );
    let last = performance.now();
    const visible = () => {
      const bar = document.querySelector('[data-testid="scan-progress"]');
      return Boolean(bar && !bar.hidden);
    };
    const markAppeared = () => {
      if (
        window.__progressTiming.changeAt !== null &&
        window.__progressTiming.appearedAt === null &&
        visible()
      ) {
        window.__progressTiming.appearedAt = performance.now();
      }
    };
    // The bar is revealed by removing its `hidden` attribute; observe that so we
    // do not depend on which animation frame we happen to sample next.
    const barEl = document.querySelector('[data-testid="scan-progress"]');
    if (barEl && typeof MutationObserver === 'function') {
      new MutationObserver(markAppeared).observe(barEl, {
        attributes: true,
        attributeFilter: ['hidden'],
      });
    }
    let wasVisible = visible();
    const loop = (time) => {
      const nowVisible = visible();
      if (nowVisible && !wasVisible) markAppeared();
      // A gap counts as "during the scan" only when the bar was on screen both
      // when the frame started and when it ended: the file-input transfer and
      // the review render happen outside the scan.
      window.__rafGaps.push({
        gap: time - last,
        at: time,
        scanning: wasVisible && nowVisible,
      });
      wasVisible = nowVisible;
      last = time;
      if (window.__rafSampling) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });

  const upload = () =>
    page.getByTestId('file-input').setInputFiles({
      name: 'big.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(BIG_CSV, 'utf8'),
    });

  const markScanStart = () =>
    page.evaluate(async () => window.__scanStarts.push(performance.now()));
  const markScanEnd = () =>
    page.evaluate(async () => window.__scanEnds.push(performance.now()));

  // (a) progress appears within one second of the app receiving the file and
  // names it. Timing comes from in-page performance.now() stamps: the change
  // event (capture phase, before the app's handler) and the first frame the bar
  // is visible. That measures the app's time-to-progress, not the Playwright
  // protocol transfer of the 6 MB buffer.
  await upload();
  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 1000 });
  await page.waitForFunction(() => window.__progressTiming.appearedAt !== null, undefined, {
    timeout: 1000,
  });
  const progressTiming = await page.evaluate(async () => window.__progressTiming);
  expect(progressTiming.changeAt).not.toBeNull();
  expect(progressTiming.appearedAt).not.toBeNull();
  expect(progressTiming.appearedAt - progressTiming.changeAt).toBeLessThan(1000);
  await markScanStart();
  await expect(page.getByTestId('scan-progress-text')).toContainText('big.csv');

  // (b) at least three distinct percentage values while it scans
  const seen = new Set();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && seen.size < 3) {
    const value = await page.evaluate(async () =>
      Number(
        document
          .querySelector('[data-testid="scan-progress"]')
          ?.getAttribute('aria-valuenow') ?? -1
      )
    );
    if (value >= 0) seen.add(value);
    await page.waitForTimeout(60);
  }
  expect(seen.size).toBeGreaterThanOrEqual(3);

  // (c) Cancel answers within one second and leaves nothing behind
  const clickAt = Date.now();
  await page.getByTestId('scan-cancel').click({ timeout: 1000 });
  expect(Date.now() - clickAt).toBeLessThan(1000);
  await expect(page.getByTestId('dropzone')).toBeVisible({ timeout: 2000 });
  await expect(page.getByTestId('scan-progress')).toBeHidden({ timeout: 2000 });
  await markScanEnd();
  expect(await page.evaluate(async () => window.__pii.datasets().length)).toBe(0);

  // (d) the same file again finishes under a minute and finds every email
  test.setTimeout(180000);
  const secondStart = Date.now();
  await upload();
  await expect(page.getByTestId('scan-progress')).toBeVisible({ timeout: 1000 });
  await markScanStart();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="scan-progress"]')?.hidden === true,
    undefined,
    { timeout: 120000 }
  );
  await markScanEnd();
  const elapsed = Date.now() - secondStart;
  expect(elapsed).toBeLessThan(60000);

  const emailCount = await page.evaluate(
    () => window.__pii.detections().filter((d) => d.type === 'EMAIL').length
  );
  expect(emailCount).toBe(PLANTED_EMAILS);

  // no frame gap longer than 250 ms while the progress bar is on screen
  const longestGap = await page.evaluate(async () => {
    window.__rafSampling = false;
    const scanned = window.__rafGaps.filter((entry) => entry.scanning);
    return scanned.reduce((max, entry) => Math.max(max, entry.gap), 0);
  });
  expect(await page.evaluate(async () => window.__scanStarts.length)).toBe(2);
  expect(longestGap).toBeLessThan(250);

  // (e) every sample still matches the reference counts
  for (const key of Object.keys(reference.samples)) {
    await page.evaluate(async (sampleKey) => window.__pii.loadSample(sampleKey), key);
    const counts = await page.evaluate(async () => {
      const out = {};
      for (const d of window.__pii.detections()) out[d.type] = (out[d.type] || 0) + 1;
      return out;
    });
    expect(counts, key).toEqual(reference.samples[key].counts);
  }

  for (const url of requests) expect(url.startsWith(ORIGIN)).toBe(true);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  await context.close();
});
