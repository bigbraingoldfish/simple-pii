import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../src/engine/csv.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
const reference = JSON.parse(
  fs.readFileSync(path.join(root, 'fixtures/reference-values.json'), 'utf8')
);

async function openTestPage(browser, options = {}) {
  const context = await browser.newContext(options);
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

async function decidePending(page, type, action) {
  return page.evaluate(
    ({ type, action }) => {
      const d = window.__pii.detections().find((x) => x.status === 'pending' && x.type === type);
      if (!d) return null;
      return window.__pii.decide(d.id, action);
    },
    { type, action }
  );
}

async function downloadTo(page, testId, target) {
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(testId).click(),
  ]);
  const name = dl.suggestedFilename();
  await dl.saveAs(target);
  return { name, buffer: fs.readFileSync(target) };
}

test('the Export step: summary, downloads, reports, and toasts', async ({ browser }, testInfo) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  // ---------- 1. Blocked while a restricted finding is pending ----------
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.getByTestId('step-export').click();

  await expect(page.getByTestId('download-clean')).toBeDisabled();
  await expect(page.getByTestId('copy-clean')).toBeDisabled();
  await expect(page.getByTestId('download-report-json')).toBeDisabled();
  await expect(page.getByTestId('download-report-md')).toBeDisabled();
  await expect(page.getByTestId('export-blocked-reason')).toContainText(
    'Decide on 1 item first'
  );

  // ---------- 2. Decide: apply the near-miss card, ignore the two names ----------
  await decidePending(page, 'CARD_NUMBER', 'apply');
  await decidePending(page, 'NAME', 'ignore');
  await decidePending(page, 'NAME', 'ignore');

  await expect.poll(() => page.evaluate(async () => window.__pii.canExport())).toEqual({
    ok: true,
    mustDecide: 0,
  });
  await expect(page.getByTestId('export-blocked-reason')).toBeHidden();
  await expect(page.getByTestId('download-clean')).toBeEnabled();
  await expect(page.getByTestId('copy-clean')).toBeEnabled();
  await expect(page.getByTestId('download-report-json')).toBeEnabled();
  await expect(page.getByTestId('download-report-md')).toBeEnabled();

  // ---------- 3. Summary and kept line ----------
  await expect(page.getByTestId('export-headline')).toHaveText(
    "We'll change 117 of 119 items"
  );
  await expect(page.getByTestId('export-kept')).toHaveText(
    '2 items left unchanged because you chose to keep them.'
  );
  await page.getByTestId('export-details-toggle').click();
  await expect(page.getByTestId('export-details-toggle')).toHaveText('Hide details');
  const types = await page
    .locator('[data-testid="export-type"]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-type')));
  expect(types).toHaveLength(17);
  expect(new Set(types).size).toBe(17);

  // ---------- 4. Before you share, work reminder, report preview ----------
  const riskText = await page.getByTestId('residual-risk').innerText();
  for (const item of rules.notices.notChecked) expect(riskText).toContain(item);
  expect(riskText).toContain(rules.notices.noFindingsWarning);
  const workText = await page.getByTestId('work-reminder').innerText();
  expect(workText).toContain(rules.notices.workReminder);
  await expect(page.getByTestId('work-reminder').locator('a')).toHaveText(
    'What to ask your team'
  );
  await expect(page.getByTestId('work-reminder').locator('a')).toHaveAttribute(
    'href',
    '#/about'
  );
  const previewText = await page.getByTestId('export-details').innerText();
  expect(previewText).toContain('By type');

  // ---------- 5. Clean download ----------
  const cleanPath = testInfo.outputPath('support-tickets-clean.csv');
  const [cleanDl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  expect(cleanDl.suggestedFilename()).toBe('support-tickets-clean.csv');
  await cleanDl.saveAs(cleanPath);
  const cleanBuffer = fs.readFileSync(cleanPath);
  const outText = await page.evaluate(async () => window.__pii.output().text);
  expect(cleanBuffer.equals(Buffer.from(outText, 'utf8'))).toBe(true);

  const parsed = parseCsv(cleanBuffer.toString('utf8'), ',');
  expect(parsed.error).toBeNull();
  expect(parsed.rows[13][7]).toBe('My card number **** **** **** 1112 was declined again.');

  // Every unchanged cell of the original export is still there.
  expect(cleanBuffer.toString('utf8')).toBe(outText);
  await expect(page.getByTestId('toast')).toHaveText('Downloaded support-tickets-clean.csv');

  // ---------- 6. Copy ----------
  await page.getByTestId('copy-clean').click();
  await expect.poll(() => page.evaluate(async () => window.__pii.lastCopied)).toBe(outText);
  await expect(page.getByTestId('toast')).toHaveText('Cleaned text copied.');

  // ---------- 7. JSON report ----------
  const jsonPath = testInfo.outputPath('support-tickets-report.json');
  const [jsonDl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-report-json').click(),
  ]);
  expect(jsonDl.suggestedFilename()).toBe('support-tickets-report.json');
  await jsonDl.saveAs(jsonPath);
  const reportRaw = fs.readFileSync(jsonPath, 'utf8');
  const report = JSON.parse(reportRaw);

  expect(report.generatedAt).toBe('2026-03-02T09:00:00.000Z');
  expect(report.input.name).toBe('support-tickets.csv');
  expect(report.input.sha256).toBe(
    crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(root, 'fixtures/samples/support-tickets.csv')))
      .digest('hex')
  );
  expect(report.output.name).toBe('support-tickets-clean.csv');
  expect(report.output.sha256).toBe(
    crypto.createHash('sha256').update(cleanBuffer).digest('hex')
  );
  expect(report.summary).toEqual({
    detected: 119,
    changed: 117,
    keptByYou: 2,
    leftForReview: 0,
    mustDecide: 0,
    terms: 0,
  });
  for (const value of [
    'Maria Gonzalez',
    'maria.gonzalez@example.com',
    '4111 1111 1111 1111',
    'Summer2024!',
    '123-45-6789',
  ]) {
    expect(reportRaw).not.toContain(value);
  }

  // ---------- 8. Markdown report ----------
  const mdPath = testInfo.outputPath('support-tickets-report.md');
  const [mdDl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-report-md').click(),
  ]);
  expect(mdDl.suggestedFilename()).toBe('support-tickets-report.md');
  await mdDl.saveAs(mdPath);
  const markdown = fs.readFileSync(mdPath, 'utf8');
  expect(markdown.startsWith('# Simple PII report: support-tickets.csv')).toBe(true);
  expect(markdown).toContain('## Not checked');
  for (const item of rules.notices.notChecked) expect(markdown).toContain(item);
  for (const paragraph of rules.notices.notice.paragraphs) expect(markdown).toContain(paragraph);
  for (const value of [
    'Maria Gonzalez',
    'maria.gonzalez@example.com',
    '4111 1111 1111 1111',
    'Summer2024!',
    '123-45-6789',
  ]) {
    expect(markdown).not.toContain(value);
  }

  // ---------- 9. Chats sample: one left for review, nothing to decide ----------
  await page.evaluate(async () => {
    window.__pii.reset();
    return window.__pii.loadSample('chats');
  });
  await page.getByTestId('step-export').click();
  const chatsPath = testInfo.outputPath('chat-transcripts-clean.jsonl');
  const chats = await downloadTo(page, 'download-clean', chatsPath);
  expect(chats.name).toBe('chat-transcripts-clean.jsonl');
  expect(chats.buffer.toString('utf8')).toBe(reference.samples.chats.cleanedText);

  // ---------- 10. A UTF-8 byte order mark survives export ----------
  const customersText = fs.readFileSync(
    path.join(root, 'fixtures/samples/customer-list.csv'),
    'utf8'
  );
  await page.evaluate(async () => window.__pii.reset());
  await page.evaluate(
    (text) => window.__pii.loadText('customer-list-bom.csv', '\ufeff' + text),
    customersText
  );
  await page.getByTestId('step-export').click();
  const bomPath = testInfo.outputPath('customer-list-bom-clean.csv');
  const bomOut = await downloadTo(page, 'download-clean', bomPath);
  expect(bomOut.name).toBe('customer-list-bom-clean.csv');
  expect([...bomOut.buffer.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);

  // ---------- 11. Language warning ----------
  await page.evaluate(async () => window.__pii.reset());
  await page.evaluate(
    (text) => window.__pii.loadText('spanish.txt', text),
    reference.language[0].text
  );
  await page.getByTestId('step-export').click();
  await expect(page.getByTestId('residual-language')).toHaveText(rules.notices.languageWarning);
  const riskLanguage = await page.getByTestId('residual-risk').innerText();
  expect(riskLanguage).toContain(rules.notices.languageWarning);
  const languageReport = await page.evaluate(async () => window.__pii.report());
  expect(languageReport.warnings).toEqual([rules.notices.languageWarning]);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
