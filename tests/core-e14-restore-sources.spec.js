// CORE-E14: one restore source per cleaned file that survives removal, keys
// added only on request, every source labelled, and collisions flagged.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { unlockKey } from './helpers/ui.js';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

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

async function openTestPage(browser) {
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

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function decideRestrictedPending(page, id) {
  await page.evaluate(
    async ({ id, restricted }) => {
      for (const d of window.__pii.detections(id)) {
        if (d.status === 'pending' && restricted.includes(d.type)) {
          await window.__pii.decide(d.id, 'apply', id);
        }
      }
    },
    { id, restricted: RESTRICTED }
  );
}

test('a removed file keeps its restore source, a new file is selected, and keys never steal selection', async ({
  browser,
}, testInfo) => {
  // ---------- context 1: removal keeps the source; newest file is selected ----------
  const first = await openTestPage(browser);
  const page = first.page;

  const ticketsLoad = await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await decideRestrictedPending(page, ticketsLoad.id);

  let sources = await page.evaluate(async () => window.__pii.sources());
  expect(sources.length).toBe(1);
  expect(sources[0].id.startsWith('file:')).toBe(true);
  expect(sources[0].count).toBe(70);
  expect(sources[0].label).toMatch(/^support-tickets\.csv, \d{2}:\d{2}$/);
  expect(sources[0].selected).toBe(true);
  const ticketsSourceId = sources[0].id;

  await ensureFileMenuOpen(page);
  await page.getByTestId('file-remove').click();

  sources = await page.evaluate(async () => window.__pii.sources());
  expect(sources.length).toBe(1);
  expect(sources[0].id).toBe(ticketsSourceId);
  expect(sources[0].count).toBe(70);
  expect(sources[0].label).toMatch(/^support-tickets\.csv, \d{2}:\d{2}$/);
  expect(sources[0].selected).toBe(true);

  expect(await page.evaluate(async () => window.__pii.restore('[NAME_1]'))).toEqual({
    text: 'Maria Gonzalez',
    restored: 1,
    unknown: [],
  });

  await page.evaluate(async () => window.__pii.loadSample('customers'));
  sources = await page.evaluate(async () => window.__pii.sources());
  expect(sources.length).toBe(3);
  // UI-E52: with two cleaned files, the synthetic All source is listed first
  // and is the selected source.
  expect(sources[0]).toEqual({
    id: 'all',
    kind: 'all',
    label: 'All files in this tab',
    time: null,
    date: null,
    sourceName: 'All files in this tab',
    count: 143,
    selected: true,
  });
  const ticketsSource = sources.find((s) => s.id === ticketsSourceId);
  const customersSource = sources.find((s) => s.id !== ticketsSourceId && s.id !== 'all');
  expect(ticketsSource).toBeTruthy();
  expect(customersSource).toBeTruthy();
  expect(ticketsSource.selected).toBe(false);
  expect(ticketsSource.count).toBe(70);
  expect(ticketsSource.label).toMatch(/^support-tickets\.csv, \d{2}:\d{2}$/);
  expect(customersSource.selected).toBe(false);
  expect(customersSource.label).toMatch(/^customer-list\.csv, \d{2}:\d{2}$/);

  expectClean(first.consoleErrors, first.pageErrors, first.requests);
  await first.context.close();

  // ---------- context 2: save a restore key for the customer sample ----------
  const second = await openTestPage(browser);
  const page2 = second.page;
  const customersLoad = await page2.evaluate(async () => window.__pii.loadSample('customers'));
  await decideRestrictedPending(page2, customersLoad.id);
  const customerName = await page2.evaluate(async () => window.__pii.restore('[NAME_1]').text);
  expect(customerName).not.toBe('Maria Gonzalez');

  await Promise.all([
    page2.waitForEvent('download'),
    page2.getByTestId('download-clean').click(),
  ]);
  await expect(page2.getByTestId('done-panel')).toBeVisible();
  await page2.getByTestId('save-key-open').click();
  await expect(page2.getByTestId('key-dialog')).toBeVisible();
  await page2.getByTestId('key-pass-1').fill(PASSPHRASE);
  await page2.getByTestId('key-pass-2').fill(PASSPHRASE);
  const keyPath = testInfo.outputPath('restore-key.json');
  const [download] = await Promise.all([
    page2.waitForEvent('download', { timeout: 20000 }),
    page2.getByTestId('key-save').click(),
  ]);
  const keyName = download.suggestedFilename();
  expect(keyName).toMatch(/-restore-key-2026-03-02\.json$/);
  await download.saveAs(keyPath);
  await expect(page2.getByTestId('key-dialog')).toBeHidden();

  expectClean(second.consoleErrors, second.pageErrors, second.requests);
  await second.context.close();

  // ---------- context 3: unlocking never selects; collisions are flagged ----------
  const third = await openTestPage(browser);
  const page3 = third.page;
  const ticketsLoad3 = await page3.evaluate(async () => window.__pii.loadSample('tickets'));
  await decideRestrictedPending(page3, ticketsLoad3.id);

  await page3.getByTestId('nav-restore').click();
  await expect(page3.getByTestId('screen-restore')).toBeVisible();
  await unlockKey(
    page3,
    { name: keyName, mimeType: 'application/json', buffer: fs.readFileSync(keyPath) },
    PASSPHRASE
  );

  sources = await page3.evaluate(async () => window.__pii.sources());
  // Only one file is cleaned here, so there is no All source: one file and one key.
  expect(sources.length).toBe(2);
  const tickets3 = sources.find((s) => s.id.startsWith('file:'));
  const key3 = sources.find((s) => s.id.startsWith('key:'));
  expect(tickets3).toBeTruthy();
  expect(key3).toBeTruthy();
  expect(key3.selected).toBe(true);
  expect(tickets3.selected).toBe(false);
  expect(key3.label).toMatch(/-restore-key-2026-03-02\.json, \d{4}-\d{2}-\d{2}$/);
  await expect(page3.getByTestId('restore-source')).toContainText('Using restore key');
  const select3 = page3.getByTestId('restore-source-select');
  await expect(select3).toBeVisible();
  expect(await select3.locator('option').allTextContents()).toHaveLength(2);

  const ticketsOk = await page3.evaluate(async (id) => window.__pii.selectSource(id), tickets3.id);
  expect(ticketsOk).toBe(true);
  await page3.getByTestId('restore-input').fill('[NAME_1]');
  await expect(page3.getByTestId('restore-output')).toHaveText('Maria Gonzalez');
  const collision = page3.getByTestId('restore-collision');
  await expect(collision).toBeVisible();
  await expect(collision).toHaveText(
    /^\[NAME_1\] means different things in support-tickets\.csv, \d{2}:\d{2} and .+?-restore-key-2026-03-02\.json, \d{4}-\d{2}-\d{2}\. Check that the selected source is the one this answer came from\.$/
  );
  const collisionBox = await collision.boundingBox();
  const panesBox = await page3.locator('#screen-restore .restore-panes').boundingBox();
  expect(collisionBox).not.toBeNull();
  expect(panesBox).not.toBeNull();
  expect(collisionBox.y + collisionBox.height).toBeLessThanOrEqual(panesBox.y + 1);

  const ok = await page3.evaluate(async (id) => window.__pii.selectSource(id), key3.id);
  expect(ok).toBe(true);
  await expect(page3.getByTestId('restore-output')).toHaveText(customerName);
  await expect(page3.getByTestId('restore-source')).toContainText('Using restore key');

  expectClean(third.consoleErrors, third.pageErrors, third.requests);
  await third.context.close();
});
