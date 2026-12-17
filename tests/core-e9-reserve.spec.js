import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset } from '../src/engine/scan.js';
import {
  createSession,
  reserveFrom,
  assignPlaceholders,
  renderDataset,
  restoreEntries,
} from '../src/engine/treat.js';
import {
  restoreText,
  restoreDocument,
  restoreMapFromEntries,
} from '../src/engine/restore.js';
import { parseCsv } from '../src/engine/csv.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');

const sampleBytes = (name) => fs.readFileSync(path.join(root, 'fixtures', 'samples', name));
const enc = (text) => new TextEncoder().encode(text);

test('literal placeholder is never issued and survives clean and restore', () => {
  const text = 'Contact [EMAIL_1], ana.lopez@example.com or ben.cho@example.net.';
  const { dataset: ds } = loadDataset('note.txt', enc(text), R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  const { detections } = scanDataset(ds, {}, R);
  assignPlaceholders(session, detections, R);

  const emails = detections.filter((d) => d.type === 'EMAIL');
  expect(emails.map((d) => d.placeholder)).toEqual(['[EMAIL_2]', '[EMAIL_3]']);
  expect(detections.map((d) => d.value)).toEqual([
    'ana.lopez@example.com',
    'ben.cho@example.net',
  ]);

  const out = renderDataset(ds, detections, {}, R);
  expect((out.match(/\[EMAIL_1\]/g) || []).length).toBe(1);
  expect(out).toContain('[EMAIL_2]');
  expect(out).toContain('[EMAIL_3]');
  expect(out).not.toContain('[EMAIL_1]ana.lopez');

  const restored = restoreDocument(
    'text',
    out,
    restoreMapFromEntries(restoreEntries([detections])),
    R,
    { skip: session.reserved }
  );
  expect(restored.text).toBe(text);
  expect(restored.unknown).toEqual([]);
});

test('case variants share one placeholder and restore in their own case', () => {
  const original = 'email\nMAREN.QUILL@EXAMPLE.TEST\nmaren.quill@example.test\n';
  const { dataset: ds } = loadDataset('maren.csv', enc(original), R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  const { detections } = scanDataset(ds, {}, R);
  assignPlaceholders(session, detections, R);

  const emails = detections.filter((d) => d.type === 'EMAIL');
  expect(emails.length).toBe(2);
  expect(emails.map((d) => d.placeholder)).toEqual(['[EMAIL_1]', '[EMAIL_1]']);
  expect(emails.map((d) => d.status)).toEqual(['applied', 'applied']);

  const out = renderDataset(ds, detections, {}, R);
  expect(new Set(out.match(/\[EMAIL_\d+\]/g)).size).toBe(1);
  expect(out).toContain('[EMAIL_1]\n[EMAIL_1]\n');

  expect(restoreEntries([detections])).toEqual([
    ['[EMAIL_1]', 'MAREN.QUILL@EXAMPLE.TEST'],
    ['[EMAIL_1]', 'maren.quill@example.test'],
  ]);

  const restored = restoreDocument(
    'csv',
    out,
    restoreMapFromEntries(restoreEntries([detections])),
    R
  );
  expect(restored.text).toBe(original);
  expect(restored.unknown).toEqual([]);
});

test('shipped samples are unchanged by reservation', () => {
  for (const key of ['tickets', 'customers', 'email', 'chats']) {
    const ref = reference.samples[key];
    const { dataset: ds } = loadDataset(ref.file, sampleBytes(ref.file), R);
    const session = createSession();
    reserveFrom(session, ds.text, R);
    const { detections } = scanDataset(ds, {}, R);
    assignPlaceholders(session, detections, R);
    const out = renderDataset(ds, detections, {}, R);

    expect([...session.byToken.entries()].slice(0, 12), `${key} placeholders`).toEqual(
      ref.placeholders
    );
    expect((out.match(/\[[A-Z]+_\d+\]/g) || []).length, `${key} output count`).toBe(
      ref.placeholdersInOutput
    );
    if (key === 'tickets') {
      const parsed = parseCsv(out, ds.delimiter);
      for (const index of Object.keys(ref.cleanedRows)) {
        expect(parsed.rows[Number(index)], `${key} row ${index}`).toEqual(
          ref.cleanedRows[index]
        );
      }
    }
  }
});

test('restoreText honours skip and per-occurrence originals', () => {
  const map = new Map([['[EMAIL_1]', ['First@Example.test', 'second@example.test']]]);
  expect(restoreText('a [EMAIL_1] b', map, R)).toEqual({
    text: 'a First@Example.test b',
    restored: 1,
    unknown: [],
  });
  expect(restoreText('[EMAIL_1] [EMAIL_1]', map, R)).toEqual({
    text: 'First@Example.test second@example.test',
    restored: 2,
    unknown: [],
  });
  expect(restoreText('[EMAIL_1] [EMAIL_1] [EMAIL_1]', map, R).text).toBe(
    'First@Example.test second@example.test second@example.test'
  );
  expect(restoreText('[EMAIL_1] [EMAIL_1]', map, R, { skip: new Set(['[EMAIL_1]']) })).toEqual({
    text: '[EMAIL_1] [EMAIL_1]',
    restored: 0,
    unknown: [],
  });
  // Legacy plain-string maps still work.
  expect(restoreText('[NAME_1]', new Map([['[NAME_1]', 'Jane Doe']]), R).text).toBe('Jane Doe');
});

// ---------------------------------------------------------------- page flow

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const PASSPHRASE = 'correct horse battery staple';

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

test('a literal placeholder survives the page flow and a restore key', async ({
  browser,
}, testInfo) => {
  const ORIGINAL = 'Contact [EMAIL_1], ana.lopez@example.com or ben.cho@example.net.';

  const first = await openTestPage(browser);
  const page = first.page;

  await page.getByTestId('paste-open').click();
  await page.getByTestId('paste-text').fill(ORIGINAL);
  await page.getByTestId('paste-name').fill('note.txt');
  await page.getByTestId('paste-submit').click();
  await expect(page.getByTestId('review-step')).toBeVisible();

  const cleaned = await page.evaluate(async () => window.__pii.output().text);
  expect(cleaned).toContain('[EMAIL_1]');
  expect(cleaned).toContain('[EMAIL_2]');
  expect(cleaned).toContain('[EMAIL_3]');

  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.getByTestId('restore-input').fill(cleaned);
  await expect(page.getByTestId('restore-output')).toHaveText(ORIGINAL);
  await expect(page.getByTestId('restore-stats')).toHaveText('2 filled');
  await expect(page.getByTestId('restore-unknown')).toBeHidden();

  const apiResult = await page.evaluate(async (t) => window.__pii.restore(t), cleaned);
  expect(apiResult.text).toBe(ORIGINAL);
  expect(apiResult.restored).toBe(2);
  expect(apiResult.unknown).toEqual([]);

  // ---------- save a restore key ----------
  await page.getByTestId('nav-clean').click();
  await expect(page.getByTestId('screen-clean')).toBeVisible();
  await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await page.getByTestId('key-pass-1').fill(PASSPHRASE);
  await page.getByTestId('key-pass-2').fill(PASSPHRASE);

  const keyPath = testInfo.outputPath('restore-key.json');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.getByTestId('key-save').click(),
  ]);
  const keyName = download.suggestedFilename();
  expect(keyName).toMatch(/-restore-key-2026-03-02\.json$/);
  await download.saveAs(keyPath);

  const keyJson = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  expect(keyJson.format).toBe('simple-pii-restore-key');
  expect(Object.keys(keyJson)).toEqual([
    'format',
    'version',
    'createdAt',
    'kdf',
    'cipher',
    'data',
  ]);

  expectClean(first.consoleErrors, first.pageErrors, first.requests);
  await first.context.close();

  // ---------- a fresh context restores through the key ----------
  const second = await openTestPage(browser);
  const page2 = second.page;

  await page2.getByTestId('nav-restore').click();
  await page2.getByTestId('restore-key-link').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeVisible();
  await page2.getByTestId('key-file').setInputFiles({
    name: keyName,
    mimeType: 'application/json',
    buffer: fs.readFileSync(keyPath),
  });
  await page2.getByTestId('key-pass').fill(PASSPHRASE);
  await page2.getByTestId('key-unlock').click();
  await expect(page2.getByTestId('key-status')).toContainText('Unlocked');
  await page2.getByTestId('key-use').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeHidden();

  await page2.getByTestId('restore-input').fill(cleaned);
  await expect(page2.getByTestId('restore-output')).toHaveText(ORIGINAL);

  expectClean(second.consoleErrors, second.pageErrors, second.requests);
  await second.context.close();
});
