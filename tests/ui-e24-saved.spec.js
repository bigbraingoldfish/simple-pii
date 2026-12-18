import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { goHome, confirmKept } from './helpers/ui.js';

const here = dirname(fileURLToPath(import.meta.url));
const rules = JSON.parse(
  readFileSync(resolve(here, '../fixtures/rules-v1.json'), 'utf8')
);
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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
  return { context, page, consoleErrors, pageErrors, requests, problems };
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

async function decideRequired(page) {
  const needs = page.getByTestId('needs-you');
  if (await needs.isVisible().catch(() => false)) {
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
}

async function loadTickets(page) {
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

test('the Saved panel reports what was saved and what to check', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);

  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await expect(page.getByTestId('done-back')).toHaveText('Back to support-tickets.csv');
  await expect(page.getByTestId('done-title')).toHaveText('Saved support-tickets-clean.csv');
  const summary = await page.getByTestId('done-summary').textContent();
  expect(summary).toContain('117 personal details were changed and 2 were left as they were.');
  expect(summary).toContain('ready to give to your AI tool');

  const check = page.getByTestId('done-check');
  await expect(check).toBeVisible();
  await expect(check.locator('h2')).toHaveText('Before you paste it');
  await expect(check.locator('li')).toHaveCount(3);

  const key = page.getByTestId('done-key');
  await expect(key).toBeVisible();
  const keyText = await key.textContent();
  expect(keyText).toContain('[NAME_1]');
  expect(keyText).toContain('69 more');
  expect(await key.locator('code').count()).toBeGreaterThanOrEqual(1);

  await expect(page.getByTestId('save-key-open')).toHaveClass(/btn-primary/);
  await expect(page.getByTestId('done-restore')).toHaveText('Put values back now');
  await expect(page.getByTestId('download-report-md')).toHaveText('Download report');
  await expect(page.getByTestId('download-report-json')).toHaveText('JSON');
  await expect(page.getByTestId('done-panel')).toContainText(
    'It lists what changed, never the values themselves.'
  );
  expect(await page.locator('[data-testid="done-panel"] .btn-primary').count()).toBe(1);

  problems();
  await context.close();
});

test('saving a restore key names it by file and date', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
  await downloadTo(page, 'download-clean');

  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  const pass = 'twelve-chars';
  await page.getByTestId('key-pass-1').fill(pass);
  await page.getByTestId('key-pass-2').fill(pass);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('key-save').click(),
  ]);
  expect(download.suggestedFilename()).toBe('support-tickets-restore-key-2026-03-02.json');
  const chunks = [];
  const stream = await download.createReadStream();
  for await (const chunk of stream) chunks.push(chunk);
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(parsed.format).toBe('simple-pii-restore-key');

  problems();
  await context.close();
});

test('Put values back now opens Restore with this file selected', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
  const statusText = await page.getByTestId('status-ready').innerText();
  const statusesBefore = await page.evaluate(() =>
    window.__pii.detections().map((d) => [d.id, d.status])
  );
  await downloadTo(page, 'download-clean');

  await page.getByTestId('done-restore').click();
  await expect(page).toHaveURL(/#\/restore$/);
  expect(await page.evaluate(() => location.hash)).toBe('#/restore');
  const sources = await page.evaluate(() => window.__pii.sources());
  expect(sources.length).toBeGreaterThanOrEqual(1);
  const fileSource = sources.find((s) => s.selected && s.sourceName === 'support-tickets.csv');
  expect(fileSource).toBeTruthy();
  expect(fileSource.label.startsWith('support-tickets.csv,')).toBe(true);

  await goHome(page);
  await page.getByTestId('home-file-open').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await expect(page.getByTestId('done-panel')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(statusText);
  const statusesAfter = await page.evaluate(() =>
    window.__pii.detections().map((d) => [d.id, d.status])
  );
  expect(statusesAfter).toEqual(statusesBefore);

  problems();
  await context.close();
});

test('a file without placeholders hides the key card', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await page.evaluate(() =>
    window.__pii.loadText('note.txt', 'The quarterly report is ready for review.')
  );
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);

  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await expect(page.getByTestId('done-key')).toBeHidden();
  await expect(page.getByTestId('done-restore')).toBeHidden();
  await expect(page.getByTestId('save-key-open')).toBeHidden();

  problems();
  await context.close();
});

test('the not-checked list lives only on About', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  const itemCount = rules.notices.notChecked.length;
  const countOn = () => page.locator('#not-checked-list li').count();

  await expect(page.locator('#not-checked-list li')).toHaveCount(0);
  await loadTickets(page);
  await expect(page.locator('#not-checked-list li')).toHaveCount(0);
  await decideRequired(page);
  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();

  await page.getByTestId('done-skips-link').click();
  await expect(page).toHaveURL(/#\/about$/);
  expect(await page.evaluate(() => location.hash)).toBe('#/about');
  await expect(page.locator('#not-checked-list li')).toHaveCount(itemCount);
  expect(
    await page.evaluate(() => {
      const el = document.getElementById('not-checked');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top < window.innerHeight && r.bottom > 0;
    })
  ).toBe(true);

  await page.getByTestId('nav-restore').click();
  await expect(page.locator('#not-checked-list li')).toHaveCount(0);
  await goHome(page);
  await expect(page.locator('#not-checked-list li')).toHaveCount(0);

  problems();
  await context.close();

  // The notice card is hidden in test mode; verify its link in a first-visit page.
  {
    const first = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await first.newPage();
    await p.goto('http://localhost:4111/');
    await p.waitForFunction(() => window.__pii && window.__pii.ready === true);
    await expect(p.getByTestId('notice-what-link')).toBeVisible();
    await p.getByTestId('notice-what-link').click();
    await expect(p).toHaveURL(/#\/about$/);
    expect(await p.evaluate(() => location.hash)).toBe('#/about');
    await expect(p.locator('#not-checked-list li')).toHaveCount(itemCount);
    await first.close();
  }
});

test('the first copy shows the key reminder', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
  await downloadTo(page, 'download-clean');
  await page.getByTestId('done-back').click();
  await expect(page.getByTestId('review-step')).toBeVisible();

  await page.getByTestId('copy-clean').click();
  await confirmKept(page);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Cleaned text copied.');
  await expect(toast).toContainText(
    'This tab remembers what [NAME_1] stands for, and 69 more, until you close it.'
  );
  {
    const toastBox = await toast.boundingBox();
    const barBox = await page.getByTestId('action-bar').boundingBox();
    const overlaps =
      toastBox.x < barBox.x + barBox.width &&
      barBox.x < toastBox.x + toastBox.width &&
      toastBox.y < barBox.y + barBox.height &&
      barBox.y < toastBox.y + toastBox.height;
    expect(overlaps).toBe(false);
  }

  await page.getByTestId('copy-clean').click();
  await confirmKept(page);
  await expect(toast).toContainText('Cleaned text copied.');
  expect(await toast.textContent()).not.toContain('This tab remembers');

  problems();
  await context.close();
});

test('singular wording for one change and one kept', async ({ browser }) => {
  {
    const { context, page, problems } = await openTestPage(browser);
    await page.evaluate(() =>
      window.__pii.loadText('contact.txt', 'Contact Jane Doe about the invoice.')
    );
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
    await decideRequired(page);
    await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
    await downloadTo(page, 'download-clean');
    await expect(page.getByTestId('done-panel')).toBeVisible();
    const summary = await page.getByTestId('done-summary').textContent();
    expect(summary.startsWith('1 personal detail was changed')).toBe(true);
    problems();
    await context.close();
  }
  {
    const { context, page, problems } = await openTestPage(browser);
    await page.evaluate(() =>
      window.__pii.loadText('contact.txt', 'Contact Jane Doe about the invoice.')
    );
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
    await decideRequired(page);
    await page.evaluate(() => window.__pii.setTreatment('NAME', 'keep'));
    await page.evaluate(() => window.__pii.whenIdle());
    await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
    await downloadTo(page, 'download-clean');
    await expect(page.getByTestId('done-panel')).toBeVisible();
    const summary = await page.getByTestId('done-summary').textContent();
    expect(summary).toContain('and 1 was kept by you');
    problems();
    await context.close();
  }
});
