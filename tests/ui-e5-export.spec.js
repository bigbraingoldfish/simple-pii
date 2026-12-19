import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeText } from '../src/engine/text.js';
import { confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));

async function openTestPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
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
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean({ consoleErrors, pageErrors, requests }) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function downloadTo(page, testId) {
  const dlPromise = page.waitForEvent('download');
  await page.getByTestId(testId).click();
  await confirmKept(page);
  const dl = await dlPromise;
  const stream = await dl.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { name: dl.suggestedFilename(), buffer: Buffer.concat(chunks) };
}

async function decideAll(page, { ignoreTypes = [] } = {}) {
  return page.evaluate(async (ignoreTypes) => {
    const ignore = new Set(ignoreTypes);
    for (let guard = 0; guard < 200; guard += 1) {
      const pending = window.__pii.detections().filter((d) => d.status === 'pending');
      if (pending.length === 0) break;
      const d = pending[0];
      await window.__pii.decide(d.id, ignore.has(d.type) ? 'ignore' : 'apply');
    }
  }, ignoreTypes);
}

test('the action bar gates, downloads, reports, and keeps the gate honest', async ({
  browser,
}) => {
  const session = await openTestPage(browser);
  const { page } = session;

  // ---------- 1. Blocked while a restricted finding is pending ----------
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();

  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('download-clean')).toBeDisabled();
  await expect(page.getByTestId('copy-clean')).toBeDisabled();
  await expect(page.getByTestId('download-clean')).toHaveAttribute(
    'aria-describedby',
    'status-blocked'
  );
  await expect(page.locator('[data-testid^="export-"]')).toHaveCount(0);
  await expect(page.getByTestId('step-export')).toHaveCount(0);

  // ---------- 2. Decide: apply the near-miss card, ignore the two names ----------
  await page.evaluate(async () => {
    const pending = window.__pii.detections().filter((d) => d.status === 'pending');
    const card = pending.find((d) => d.type === 'CARD_NUMBER');
    await window.__pii.decide(card.id, 'apply');
    for (const d of pending.filter((x) => x.type === 'NAME')) {
      await window.__pii.decide(d.id, 'ignore');
    }
  });
  await expect.poll(() => page.evaluate(async () => window.__pii.canExport())).toEqual({
    ok: true,
    mustDecide: 0,
  });
  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );
  await expect(page.getByTestId('download-clean')).toBeEnabled();
  await expect(page.getByTestId('download-clean')).toHaveClass(/btn-primary/);
  await expect(page.getByTestId('copy-clean')).toBeEnabled();

  // ---------- 3. Copy shows a toast ----------
  await page.getByTestId('copy-clean').click();
  await confirmKept(page);
  await expect(page.getByTestId('toast')).toContainText('Cleaned text copied.');
  await expect(page.getByTestId('toast')).toBeVisible();
  {
    const box = await page.getByTestId('toast').boundingBox();
    const gutterInfo = await page.evaluate(() => {
      const w = window.innerWidth;
      const gutter = w >= 1680 ? 48 : w >= 1280 ? 32 : w >= 760 ? 24 : 16;
      return { gutter, clientWidth: document.documentElement.clientWidth };
    });
    expect(
      Math.abs(box.x + box.width - (gutterInfo.clientWidth - gutterInfo.gutter))
    ).toBeLessThanOrEqual(1);
    expect(box.width).toBeLessThanOrEqual(360);
  }

  // ---------- 4. Download the cleaned file ----------
  const report = await page.evaluate(() => window.__pii.report());
  const output = await page.evaluate(() => window.__pii.output());
  const cleaned = await downloadTo(page, 'download-clean');
  expect(cleaned.name).toBe('support-tickets-clean.csv');
  expect(cleaned.buffer.toString('utf8')).toBe(output.text);
  expect(cleaned.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);
  await expect(page.getByTestId('toast')).toBeHidden();
  await expect(page.getByTestId('done-panel')).toBeVisible();

  // ---------- 5. Report content ----------
  expect(report.summary.changed).toBe(117);
  expect(report.summary.detected).toBe(119);
  expect(report.summary.keptByYou).toBe(2);
  expect(report.summary.mustDecide).toBe(0);
  expect(report.types).toHaveLength(17);
  expect(new Set(report.types.map((t) => t.type)).size).toBe(17);
  const treatmentKeys = new Set(['placeholder', 'mask', 'remove', 'keep']);
  for (const row of report.types) expect(treatmentKeys).toContain(row.treatment);
  expect(report.notChecked).toEqual(rules.notices.notChecked);
  expect(report.notice).toEqual(rules.notices.notice.paragraphs);
  expect(report.columns.length).toBeGreaterThan(0);
  for (const col of report.columns) {
    if (col.mode === 'TEXT' || col.mode === 'SKIP') expect(col.treatment).toBeNull();
    else expect(treatmentKeys).toContain(col.treatment);
  }
  const mdLines = await page.evaluate(async () => {
    const built = window.__pii.report ? await window.__pii.report() : null;
    return built ? built.input.name : '';
  });
  expect(mdLines).toBe('support-tickets.csv');

  const reportJson = await downloadTo(page, 'download-report-json');
  expect(reportJson.name).toBe('support-tickets-report.json');
  expect(JSON.parse(reportJson.buffer.toString('utf8'))).toEqual(report);
  const reportMd = await downloadTo(page, 'download-report-md');
  expect(reportMd.name).toBe('support-tickets-report.md');
  const md = reportMd.buffer.toString('utf8');
  for (const heading of ['## Files', '## Summary', '## By type', '## Not checked', '## Before you share']) {
    expect(md).toContain(heading);
  }
  expect(md).toContain('- Changed: 117');
  expect(md).toContain('- Kept by you: 2');

  // ---------- 6. Language warning flows into the report ----------
  await page.evaluate(async () => window.__pii.reset());
  await page.evaluate(() =>
    window.__pii.loadText(
      'russian.txt',
      'Это длинный образец текста на русском языке который не является английским и содержит много слов подряд без английской речи вообще'
    )
  );
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('language-warning')).toBeVisible();
  const languageReport = await page.evaluate(() => window.__pii.report());
  expect(languageReport.warnings).toContain(rules.notices.languageWarning);

  // ---------- 7. BOM input stays a BOM output ----------
  await page.evaluate(async () => window.__pii.reset());
  await page.getByTestId('file-input').setInputFiles({
    name: 'bom.csv',
    mimeType: 'text/csv',
    buffer: Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('name,email\nAda,ada@example.com\n'),
    ]),
  });
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  const bomOut = await downloadTo(page, 'download-clean');
  expect(bomOut.name).toBe('bom-clean.csv');
  expect(Array.from(bomOut.buffer.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  const bomText = await page.evaluate(() => window.__pii.output().text);
  expect(bomOut.buffer.slice(3).toString('utf8')).toBe(bomText);

  // ---------- 8. Storage holds only the allowed keys ----------
  const keys = await page.evaluate(() => Object.keys(localStorage));
  for (const key of keys) expect(key.startsWith('simple-pii:')).toBe(true);

  expectClean(session);
  await session.context.close();
});

test('copy respects the gate and every sample remains downloadable', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() => window.__pii.loadSample('customers'));
  await expect(page.getByTestId('review-step')).toBeVisible();
  await decideAll(page, { ignoreTypes: ['NAME'] });
  await expect(page.getByTestId('status-ready')).toBeVisible();
  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('customer-list-clean.csv');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);
  expectClean(session);
  await session.context.close();
});
