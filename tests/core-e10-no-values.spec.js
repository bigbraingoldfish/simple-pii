import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset } from '../src/engine/scan.js';
import {
  createSession,
  assignPlaceholders,
  renderDataset,
  restoreEntries,
} from '../src/engine/treat.js';
import { parseJsonLiterals } from '../src/engine/json.js';
import { restoreDocument, restoreMapFromEntries } from '../src/engine/restore.js';
import { buildReport, reportMarkdown } from '../src/engine/report.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const readJson = (name) =>
  JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');
const enc = (text) => new TextEncoder().encode(text);

const JSON_TEXT = '{"owners":{"wren.penhaligon76@example.net":{"role":"admin"}},"note":"ok"}';
const EMAIL = 'wren.penhaligon76@example.net';

test('key spans do not change the two-argument tokenizer result', () => {
  const plain = parseJsonLiterals(JSON_TEXT, 'json');
  expect(Object.keys(plain)).toEqual(['literals', 'records']);

  const withKeys = parseJsonLiterals(JSON_TEXT, 'json', { keys: true });
  expect(Object.keys(withKeys).sort()).toEqual(['keys', 'literals', 'records']);
  const emailKeys = withKeys.keys.filter((k) => k.value === EMAIL);
  expect(emailKeys.length).toBe(1);
  const key = emailKeys[0];
  expect(key.value).toBe(EMAIL);
  expect(key.path).toBe('owners');
  expect(key.record).toBe(1);
  expect(JSON_TEXT.slice(key.start, key.end)).toBe('"' + EMAIL + '"');

  // Every shipped reference case still matches with the two-argument call.
  for (const entry of reference.json || []) {
    expect(parseJsonLiterals(entry.text, entry.kind), entry.id).toEqual(entry.expect);
  }
});

test('a field name holding a detection is cleaned and restored byte for byte', () => {
  const { dataset: ds } = loadDataset('owners.json', enc(JSON_TEXT), R);
  const { detections } = scanDataset(ds, {}, R);

  const emails = detections.filter((d) => d.type === 'EMAIL');
  expect(emails.length).toBe(1);
  expect(emails[0].key).toBe(true);
  expect(emails[0].value).toBe(EMAIL);

  const session = createSession();
  assignPlaceholders(session, detections, R);

  const out = renderDataset(ds, detections, {}, R);
  const parsed = JSON.parse(out);
  expect(parsed.owners['[EMAIL_1]'].role).toBe('admin');
  expect(out).not.toContain(EMAIL);

  const restored = restoreDocument(
    'json',
    out,
    restoreMapFromEntries(restoreEntries([detections])),
    R
  );
  expect(restored.text).toBe(JSON_TEXT);
  expect(restored.unknown).toEqual([]);
});

test('reports redact a field name that holds a detection', () => {
  const { dataset: ds } = loadDataset('owners.json', enc(JSON_TEXT), R);
  const { detections, columns } = scanDataset(ds, {}, R);

  const report = buildReport({
    ds,
    detections,
    columns,
    treatments: {},
    nonEnglish: false,
    now: '2026-03-02T09:00:00.000Z',
    inputSha256: 'a'.repeat(64),
    output: { name: 'owners-clean.json', bytes: 100, sha256: 'b'.repeat(64) },
    restoreKeySaved: false,
    termsCount: 0,
    version: '1.0.0',
    R,
  });

  const asJson = JSON.stringify(report);
  const asMarkdown = reportMarkdown(report);
  expect(asJson).not.toContain(EMAIL);
  expect(asJson).not.toContain('wren penhaligon76 example net');
  expect(asMarkdown).not.toContain(EMAIL);
  expect(asMarkdown).not.toContain('wren penhaligon76 example net');
  expect(asJson).toContain('[redacted field 1]');
  expect(asMarkdown).toContain('[redacted field 1]');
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

test('no personal value reaches a report, storage or the rules file', async ({
  browser,
}, testInfo) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.getByTestId('paste-open').click();
  await page.getByTestId('paste-text').fill(JSON_TEXT);
  await page.getByTestId('paste-name').fill('owners.json');
  await page.getByTestId('paste-submit').click();
  await expect(page.getByTestId('review-step')).toBeVisible();

  // ---------- cleaned file ----------
  const [cleanDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  const cleanPath = testInfo.outputPath('owners-clean.json');
  await cleanDownload.saveAs(cleanPath);
  const cleanText = fs.readFileSync(cleanPath, 'utf8');
  const cleanJson = JSON.parse(cleanText);
  expect(cleanJson.owners['[EMAIL_1]'].role).toBe('admin');
  expect(cleanText).not.toContain(EMAIL);

  // ---------- restore gives the exact input bytes back ----------
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  const [restoredDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('restore-file').setInputFiles({
      name: 'owners-clean.json',
      mimeType: 'application/json',
      buffer: fs.readFileSync(cleanPath),
    }),
  ]);
  const restoredPath = testInfo.outputPath('owners-restored.json');
  await restoredDownload.saveAs(restoredPath);
  expect(fs.readFileSync(restoredPath)).toEqual(Buffer.from(JSON_TEXT, 'utf8'));

  // ---------- Remember on, set the personal field to Skip ----------
  await page.getByTestId('nav-clean').click();
  await expect(page.getByTestId('screen-clean')).toBeVisible();
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-close')).toBeVisible();
  const remember = page.getByTestId('remember-toggle');
  if (!(await remember.isChecked())) await remember.check();
  await page.getByTestId('settings-close').click();

  const columnPath = await page.evaluate(async (email) => {
    const entry = window.__pii.datasets()[0];
    const cols = window.__pii.columns(entry.id);
    const found = cols.find((c) => String(c.index).includes(email));
    return found ? found.index : null;
  }, EMAIL);
  expect(columnPath).toBe('owners.' + EMAIL + '.role');
  await page.evaluate(async (p) => await window.__pii.setColumnMode(p, 'SKIP'), columnPath);

  // A non-personal change so the rules file is worth exporting.
  await page.evaluate(async () => await window.__pii.setTreatment('PHONE', 'mask'));
  const previewReport = await page.evaluate(() => window.__pii.report());
  const previewText = [
    'Found', previewReport.summary.detected,
    'Changed', previewReport.summary.changed,
    'Kept by you', previewReport.summary.keptByYou,
    'Not sure, left as they were', previewReport.summary.leftForReview,
    'From terms you added', previewReport.summary.terms,
    'Terms', previewReport.summary.terms,
  ].join(' ') + ' ' + JSON.stringify(previewReport);
  expect(previewText).toContain('[redacted field 1]');
  expect(previewText).not.toContain(EMAIL);
  expect(previewText).not.toContain('wren penhaligon76 example net');

  const [jsonReport] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-report-json').click(),
  ]);
  const jsonReportPath = testInfo.outputPath('owners-report.json');
  await jsonReport.saveAs(jsonReportPath);
  const jsonReportText = fs.readFileSync(jsonReportPath, 'utf8');

  const [mdReport] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-report-md').click(),
  ]);
  const mdReportPath = testInfo.outputPath('owners-report.md');
  await mdReport.saveAs(mdReportPath);
  const mdReportText = fs.readFileSync(mdReportPath, 'utf8');

  await page.getByTestId('settings-open').click();
  const [rulesFile] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('rules-export').click(),
  ]);
  const rulesPath = testInfo.outputPath('simple-pii-rules.json');
  await rulesFile.saveAs(rulesPath);
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  await page.getByTestId('settings-close').click();

  const storage = await page.evaluate(async () =>
    Object.entries(localStorage).map(([k, v]) => k + '=' + v)
  );

  const corpus = [jsonReportText, mdReportText, rulesText, ...storage];
  for (const text of corpus) {
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain('wren penhaligon76 example net');
    expect(text).not.toContain('wren.penhaligon76@example');
  }
  expect(jsonReportText).toContain('[redacted field 1]');
  expect(mdReportText).toContain('[redacted field 1]');
  const columns = await page.evaluate(async (email) =>
    window.__pii.columns().find((c) => String(c.index).includes(email)), EMAIL);
  expect(columns.mode).toBe('SKIP');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('__pii.output applies the export gate and the API takes a dataset id', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.getByTestId('paste-open').click();
  await page.getByTestId('paste-text').fill('card 4732 1839 4347 1922');
  await page.getByTestId('paste-name').fill('note.txt');
  await page.getByTestId('paste-submit').click();
  await expect(page.getByTestId('review-step')).toBeVisible();

  const blocked = await page.evaluate(async () => window.__pii.output());
  expect(blocked.ok).toBe(false);
  expect(blocked.code).toBe('EXPORT_BLOCKED');
  expect(blocked.text).toBeNull();
  const blockedText = JSON.stringify(blocked);
  expect(blockedText).not.toContain('4732183943471922');
  expect(blockedText).not.toContain('4732 1839 4347 1922');

  const pendingId = await page.evaluate(async () => {
    const d = window.__pii.detections().find((x) => x.type === 'CARD_NUMBER');
    return d ? d.id : null;
  });
  expect(pendingId).not.toBeNull();
  await page.evaluate(async (id) => await window.__pii.decide(id, 'apply'), pendingId);

  const allowed = await page.evaluate(async () => window.__pii.output());
  expect(allowed.ok).toBe(true);
  expect(typeof allowed.text).toBe('string');
  expect(allowed.text.length).toBeGreaterThan(0);

  // ---------- dataset ids ----------
  const firstId = await page.evaluate(async () => window.__pii.loadSample('tickets').then((r) => r.id));
  const secondId = await page.evaluate(async () =>
    window.__pii.loadSample('customers').then((r) => r.id)
  );
  expect(firstId).not.toBe(secondId);

  // The tickets sample ships an uncertain card number: decide it, as a person
  // would in Check these, then the gate opens.
  await page.evaluate(async (id) => {
    for (const d of window.__pii.detections(id)) {
      if (d.status === 'pending') await window.__pii.decide(d.id, 'apply', id);
    }
  }, firstId);

  const gateForFirst = await page.evaluate(async (id) => window.__pii.canExport(id), firstId);
  expect(gateForFirst).toEqual({ ok: true, mustDecide: 0 });

  const exported = await page.evaluate(async (id) => window.__pii.exportCleaned(id), firstId);
  expect(exported.name).toBe('support-tickets-clean.csv');

  const activeGate = await page.evaluate(async (id) => ({
    byId: window.__pii.canExport(id),
    active: window.__pii.canExport(),
    activeId: window.__pii.active(),
  }), firstId);
  expect(activeGate.active).toEqual(activeGate.byId);

  const before = await page.evaluate(async (ids) => ({
    first: window.__pii.columns(ids.first).map((c) => c.mode),
    second: window.__pii.columns(ids.second).map((c) => c.mode),
  }), { first: firstId, second: secondId });

  await page.evaluate(async (id) => await window.__pii.setColumnMode('10', 'SKIP', id), firstId);

  const after = await page.evaluate(async (ids) => ({
    first: window.__pii.columns(ids.first).map((c) => c.mode),
    second: window.__pii.columns(ids.second).map((c) => c.mode),
  }), { first: firstId, second: secondId });

  expect(after.first[10]).toBe('SKIP');
  expect(after.first).not.toEqual(before.first);
  expect(after.second).toEqual(before.second);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
