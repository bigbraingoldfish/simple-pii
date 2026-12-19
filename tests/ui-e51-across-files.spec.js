import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { confirmKept, unlockKey } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const PASSPHRASE = 'correct horse battery';
const RESTRICTED = [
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
const JOIN_NOTE =
  'Joining files? Clean them together in one tab. Files cleaned in another tab or on another day get different numbers.';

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
    await window.__pii.whenIdle();
  }, key);
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function decideRequired(page) {
  const needs = page.getByTestId('needs-you');
  if (await needs.isVisible().catch(() => false)) {
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  for (let i = 0; i < 200; i += 1) {
    const state = await page.evaluate((restricted) => {
      const ok = window.__pii.canExport().ok;
      const pendingIds = window.__pii
        .detections()
        .filter((d) => d.status === 'pending' && restricted.includes(d.type))
        .map((d) => d.id);
      return { ok, pendingIds };
    }, RESTRICTED);
    if (state.ok) break;
    if (!state.pendingIds.length) break;
    await page.evaluate(async (id) => {
      await window.__pii.decide(id, 'apply');
      await window.__pii.whenIdle();
    }, state.pendingIds[0]);
  }
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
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

test('one file keeps the single-file key name and shows no join note', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'customers');
  await decideRequired(page);
  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await expect(page.getByTestId('join-note')).toHaveCount(0);

  const doneKeyText = await page.getByTestId('done-key').textContent();
  expect(doneKeyText).toMatch(
    /This tab remembers what \[[A-Z]+_\d+\] stands for, and \d+ more, until you close it\./
  );
  expect(doneKeyText).not.toContain('across');

  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await expect(page.getByTestId('key-coverage')).toBeHidden();
  await page.getByTestId('key-pass-1').fill(PASSPHRASE);
  await page.getByTestId('key-pass-2').fill(PASSPHRASE);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('key-save').click(),
  ]);
  expect(download.suggestedFilename()).toBe('customer-list-restore-key-2026-03-02.json');
  problems();
  await context.close();
});

test('two files add the join note, the across-files count and a key naming both files', async ({
  browser,
}, testInfo) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'customers');
  await decideRequired(page);
  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await expect(page.getByTestId('join-note')).toHaveCount(0);

  await loadSample(page, 'tickets');
  await decideRequired(page);
  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await expect(page.getByTestId('join-note')).toHaveText(JOIN_NOTE);
  const doneKeyText = await page.getByTestId('done-key').textContent();
  expect(doneKeyText).toContain('and 142 more across 2 files');

  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  const coverage = page.getByTestId('key-coverage');
  await expect(coverage).toBeVisible();
  await expect(coverage).toContainText('customer-list.csv');
  await expect(coverage).toContainText('support-tickets.csv');
  await expect(coverage).toContainText('(143 placeholders)');
  await page.getByTestId('key-pass-1').fill(PASSPHRASE);
  await page.getByTestId('key-pass-2').fill(PASSPHRASE);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('key-save').click(),
  ]);
  expect(download.suggestedFilename()).toBe('simple-pii-restore-key-2-files-2026-03-02.json');
  await download.saveAs(testInfo.outputPath('two-files-key.json'));
  problems();
  await context.close();

  const second = await openTestPage(browser);
  const page2 = second.page;
  await page2.getByTestId('nav-restore').click();
  await expect(page2.getByTestId('screen-restore')).toBeVisible();
  await unlockKey(
    page2,
    {
      name: 'simple-pii-restore-key-2-files-2026-03-02.json',
      mimeType: 'application/json',
      buffer: readFileSync(testInfo.outputPath('two-files-key.json')),
    },
    PASSPHRASE
  );
  await expect(page2.getByTestId('restore-source')).toContainText('143 placeholders');
  second.problems();
  await second.context.close();
});
