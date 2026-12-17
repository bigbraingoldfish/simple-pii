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
  treatmentOf,
} from '../src/engine/treat.js';
import { restoreDocument, restoreMapFromEntries } from '../src/engine/restore.js';
import { encodeText } from '../src/engine/text.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const readJson = (name) =>
  JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const CATALOG = R.catalog;

const sampleBytes = (name) => fs.readFileSync(path.join(root, 'fixtures', 'samples', name));

const CASES = [
  {
    name: 'bom.csv',
    mimeType: 'text/csv',
    sample: null,
    bytes: Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('name,email\r\nJane Doe,jane.doe@example.com\r\n', 'utf8'),
    ]),
  },
  {
    name: 'escapes.json',
    mimeType: 'application/json',
    sample: null,
    bytes: Buffer.from('{"note":"caf\\u00e9 menu","name":"Jane Doe"}', 'utf8'),
  },
  {
    name: 'phone-number.json',
    mimeType: 'application/json',
    sample: null,
    bytes: Buffer.from(
      '{"phone": 8033241548, "name": "Jane Doe", "note": "caf\\u00e9"}',
      'utf8'
    ),
  },
  {
    name: 'lines.jsonl',
    mimeType: 'application/x-ndjson',
    sample: null,
    bytes: Buffer.from('{"name":"Jane Doe","n": 1}\n{"name":"Tom Smith","n": 2}\n', 'utf8'),
  },
  {
    name: 'table.tsv',
    mimeType: 'text/tab-separated-values',
    sample: null,
    bytes: Buffer.from('name\temail\r\nJane Doe\tjane.doe@example.com\r\n', 'utf8'),
  },
  {
    name: 'thread.txt',
    mimeType: 'text/plain',
    sample: null,
    bytes: Buffer.from('Hi Jane Doe, mail jane.doe@example.com\n', 'utf8'),
  },
  {
    name: 'support-tickets.csv',
    mimeType: 'text/csv',
    sample: 'tickets',
    bytes: sampleBytes('support-tickets.csv'),
  },
  {
    name: 'customer-list.csv',
    mimeType: 'text/csv',
    sample: 'customers',
    bytes: sampleBytes('customer-list.csv'),
  },
  {
    name: 'email-thread.txt',
    mimeType: 'text/plain',
    sample: 'email',
    bytes: sampleBytes('email-thread.txt'),
  },
  {
    name: 'chat-transcripts.jsonl',
    mimeType: 'application/x-ndjson',
    sample: 'chats',
    bytes: sampleBytes('chat-transcripts.jsonl'),
  },
];

// The recon procedure: load, scan, ignore mask/remove detections, assign
// placeholders, render cleaned text, then restore through the session map.
function cleanCase(bytes, name) {
  const { dataset: ds, error } = loadDataset(name, bytes, R);
  if (error) throw new Error(`load failed for ${name}: ${JSON.stringify(error)}`);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  const { detections } = scanDataset(ds, {}, R);
  for (const d of detections) {
    const t = treatmentOf(d.type, {}, R);
    if (t === 'mask' || t === 'remove') d.status = 'ignored';
  }
  assignPlaceholders(session, detections, R);
  const cleaned = renderDataset(ds, detections, {}, R);
  const entries = restoreEntries([detections]);
  const restored = restoreDocument(
    ds.kind,
    cleaned,
    restoreMapFromEntries(entries),
    R,
    { skip: session.reserved }
  );
  return { ds, session, detections, cleaned, entries, restored };
}

test('a cleaned file restores to the original bytes for every supported kind', () => {
  expect(CASES.length).toBe(10);
  for (const item of CASES) {
    const { ds, cleaned, restored } = cleanCase(item.bytes, item.name);
    expect(restored.unknown, `${item.name} unknown`).toEqual([]);
    const restoredBytes = Buffer.from(encodeText(restored.text, ds.bom));
    const originalBytes = Buffer.from(encodeText(ds.text, ds.bom));
    expect(
      Buffer.compare(restoredBytes, originalBytes),
      `${item.name} engine round trip`
    ).toBe(0);
    // Every non-UTF-16 case must equal the exact raw input bytes.
    expect(Buffer.compare(restoredBytes, item.bytes), `${item.name} raw bytes`).toBe(0);

    if (item.name === 'bom.csv') {
      expect(ds.bom).toBe(true);
      expect(restoredBytes.slice(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
      expect(cleaned).not.toContain('\ufeff');
    }
    if (item.name === 'escapes.json') {
      expect(restored.text).toContain('\\u00e9');
      expect(restored.text).not.toContain('caf\u00e9');
    }
  }
});

test('a JSON number comes back as a number, not a quoted string', () => {
  const bytes = CASES.find((c) => c.name === 'phone-number.json').bytes;
  const { cleaned, restored, ds } = cleanCase(bytes, 'phone-number.json');
  expect(ds.bom).toBe(false);
  expect(cleaned).toContain('"[PHONE_1]"');
  expect(restored.text).toContain('8033241548');
  expect(typeof JSON.parse(restored.text).phone).toBe('number');
  expect(restored.text).not.toContain('"8033241548"');

  // Direct engine call: a whole-placeholder string literal holding a number is
  // spliced back as the bare number.
  const map = restoreMapFromEntries([['[PHONE_1]', '8033241548'], ['[NAME_1]', 'Jane Doe']]);
  const direct = restoreDocument(
    'json',
    '{"phone": "[PHONE_1]", "name": "[NAME_1]"}',
    map,
    R
  );
  expect(direct.text).toBe('{"phone": 8033241548, "name": "Jane Doe"}');
  // A literal with surrounding text stays a JSON string.
  const wrapped = restoreDocument(
    'json',
    '{"note": "pre [PHONE_1]"}',
    restoreMapFromEntries([['[PHONE_1]', '8033241548']]),
    R
  );
  expect(wrapped.text).toBe('{"note": "pre 8033241548"}');
});

test('restoreEntries keeps every distinct original per placeholder token', () => {
  const bytes = sampleBytes('email-thread.txt');
  const { dataset: ds } = loadDataset('email-thread.txt', bytes, R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  const { detections } = scanDataset(ds, {}, R);
  assignPlaceholders(session, detections, R);
  const entries = restoreEntries([detections]);
  expect(entries.length).toBe(11);
  expect(new Set(entries.map((e) => e[0])).size).toBe(10);
  expect(entries.filter((e) => e[0] === '[PHONE_1]')).toEqual([
    ['[PHONE_1]', '+44 7700 900123'],
    ['[PHONE_1]', '07700 900123'],
  ]);
});

// ---------------------------------------------------------------- page flow

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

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

async function loadCase(page, item) {
  const before = await page.evaluate(async () => window.__pii.datasets().length);
  if (item.sample) {
    await page.evaluate(async (key) => window.__pii.loadSample(key), item.sample);
  } else {
    await page.getByTestId('file-input').setInputFiles({
      name: item.name,
      mimeType: item.mimeType,
      buffer: item.bytes,
    });
  }
  await page.waitForFunction(
    (n) => window.__pii.datasets().length > n,
    before,
    { timeout: 30000 }
  );
  await expect(page.getByTestId('review-step')).toBeVisible();
  const id = await page.evaluate(async () => window.__pii.active());
  expect(id).toBeTruthy();
  return id;
}

// Ignore every detection whose effective treatment is mask or remove, re-reading
// detections each round because decide() rescans and may replace ids.
async function ignoreMasked(page, id) {
  return page.evaluate(
    async ({ id, catalog }) => {
      const treatments = window.__pii.treatments();
      const byType = new Map(catalog.map((c) => [c.type, c]));
      const eff = (type) => {
        const entry = byType.get(type);
        const chosen = treatments[type];
        if (chosen && entry && Array.isArray(entry.allowed) && entry.allowed.includes(chosen)) {
          return chosen;
        }
        return entry ? entry.default : 'keep';
      };
      let guard = 0;
      for (;;) {
        const d = window.__pii
          .detections(id)
          .find((x) => {
            const t = eff(x.type);
            return (t === 'mask' || t === 'remove') && x.status !== 'ignored';
          });
        if (!d) break;
        await window.__pii.decide(d.id, 'ignore', id);
        guard += 1;
        if (guard > 1000) throw new Error('ignore loop did not settle');
      }
      return window.__pii.canExport(id);
    },
    { id, catalog: CATALOG }
  );
}

test('the Restore screen gives back every byte of a cleaned file', async ({
  browser,
}, testInfo) => {
  test.slow();
  for (const item of CASES) {
    const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
    const id = await loadCase(page, item);

    const gate = await ignoreMasked(page, id);
    expect(gate, `${item.name} gate`).toEqual({ ok: true, mustDecide: 0 });

    // Expected cleaned bytes come from the same engine helper.
    const expected = cleanCase(item.bytes, item.name);
    const expectedCleanedBytes = Buffer.from(encodeText(expected.cleaned, expected.ds.bom));

    const [cleanDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('download-clean').click(),
    ]);
    const cleanedPath = testInfo.outputPath(item.name + '-clean');
    await cleanDownload.saveAs(cleanedPath);
    const cleanedBytes = fs.readFileSync(cleanedPath);
    expect(
      Buffer.compare(cleanedBytes, expectedCleanedBytes),
      `${item.name} cleaned output unchanged`
    ).toBe(0);

    await page.getByTestId('nav-restore').click();
    await expect(page.getByTestId('screen-restore')).toBeVisible();
    const [restoredDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('restore-file').setInputFiles({
        name: cleanDownload.suggestedFilename(),
        mimeType: item.mimeType,
        buffer: cleanedBytes,
      }),
    ]);
    const restoredPath = testInfo.outputPath(item.name + '-restored');
    await restoredDownload.saveAs(restoredPath);
    const restoredBytes = fs.readFileSync(restoredPath);
    expect(
      Buffer.compare(restoredBytes, item.bytes),
      `${item.name} restored through the tab`
    ).toBe(0);
    if (item.name === 'bom.csv') {
      expect(restoredBytes.slice(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    }
    await expect(page.getByTestId('restore-unknown')).toBeHidden();

    expectClean(consoleErrors, pageErrors, requests);
    await context.close();
  }
});

test('a saved and reopened restore key restores the same bytes', async ({
  browser,
}, testInfo) => {
  test.slow();
  const PASSPHRASE = 'correct horse battery staple';

  // ---------- context 1: load every case, then save a key ----------
  const first = await openTestPage(browser);
  const page = first.page;
  const cleanedByCase = [];
  for (const item of CASES) {
    const id = await loadCase(page, item);
    const gate = await ignoreMasked(page, id);
    expect(gate, `${item.name} gate`).toEqual({ ok: true, mustDecide: 0 });
    const out = await page.evaluate(async (id) => window.__pii.output(id), id);
    expect(out.ok, `${item.name} output ok`).toBe(true);
    const dsBom = item.name === 'bom.csv';
    cleanedByCase.push(Buffer.from(encodeText(out.text, dsBom)));
  }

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
  const [keyDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('key-save').click(),
  ]);
  const keyName = keyDownload.suggestedFilename();
  expect(keyName).toMatch(/-restore-key-2026-03-02\.json$/);
  await keyDownload.saveAs(keyPath);
  expectClean(first.consoleErrors, first.pageErrors, first.requests);
  await first.context.close();

  // ---------- context 2: unlock the key and restore every case ----------
  const second = await openTestPage(browser);
  const page2 = second.page;
  await page2.getByTestId('nav-restore').click();
  await expect(page2.getByTestId('screen-restore')).toBeVisible();
  await page2.getByTestId('restore-key-link').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeVisible();
  await page2.getByTestId('key-file').setInputFiles({
    name: keyName,
    mimeType: 'application/json',
    buffer: fs.readFileSync(keyPath),
  });
  await page2.getByTestId('key-pass').fill(PASSPHRASE);
  await page2.getByTestId('key-unlock').click();
  await expect(page2.getByTestId('key-status')).toHaveText(
    /^Unlocked \d+ placeholders from .+\.json\.$/
  );
  await expect(page2.getByTestId('key-use')).toBeEnabled();
  await page2.getByTestId('key-use').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeHidden();

  for (let i = 0; i < CASES.length; i += 1) {
    const item = CASES[i];
    const [restoredDownload] = await Promise.all([
      page2.waitForEvent('download'),
      page2.getByTestId('restore-file').setInputFiles({
        name: item.name,
        mimeType: item.mimeType,
        buffer: cleanedByCase[i],
      }),
    ]);
    const restoredPath = testInfo.outputPath(item.name + '-key-restored');
    await restoredDownload.saveAs(restoredPath);
    const restoredBytes = fs.readFileSync(restoredPath);
    expect(
      Buffer.compare(restoredBytes, item.bytes),
      `${item.name} restored through the key`
    ).toBe(0);
  }

  expectClean(second.consoleErrors, second.pageErrors, second.requests);
  await second.context.close();
});
