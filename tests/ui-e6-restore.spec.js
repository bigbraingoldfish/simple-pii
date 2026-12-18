import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../src/engine/csv.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));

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

test('the Restore screen: pasted text, cleaned files, stats, and copy', async ({
  browser,
}, testInfo) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  // ---------- (a) cold state ----------
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-output')).toHaveText(
    'Nothing to put back yet. Clean a file in this tab, or use a saved restore key.'
  );
  await expect(page.getByTestId('restore-pick')).toBeDisabled();
  await expect(page.getByTestId('restore-pick-reason')).toHaveText(
    'Clean a file in this tab, or use a saved restore key.'
  );

  // ---------- (b) email sample: live pasted restore ----------
  await page.evaluate(async () => window.__pii.loadSample('email'));
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('restore-source')).toContainText('email-thread.txt');
  await expect(page.getByTestId('restore-source')).toContainText('10');
  await expect(page.getByTestId('restore-warning')).toHaveText(rules.notices.restoreWarning);
  await expect(page.getByTestId('restore-warning')).toHaveCount(1);
  await expect(page.locator('#restore-source-bar #restore-key-link')).toHaveCount(1);

  const input = 'Hi [NAME_2], we refunded the card. Call [PHONE_1]. [NAME_9]';
  const outputText = 'Hi Priya, we refunded the card. Call +44 7700 900123. [NAME_9]';
  await page.getByTestId('restore-input').fill(input);

  const marks = page.locator('#restore-output mark.restore-hit');
  await expect(marks).toHaveCount(2);
  await expect(marks.nth(0)).toHaveText('Priya');
  await expect(marks.nth(1)).toHaveText('+44 7700 900123');
  await expect(page.getByTestId('restore-output')).toHaveText(outputText);
  await expect(page.getByTestId('restore-stats')).toHaveText('2 of 3 placeholders put back. 1 not recognised.');

  const restoreColours = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.backgroundColor = 'var(--tok-bg)';
    const tokBg = getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor = 'var(--mark)';
    const markBg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const hit = document.querySelector('#restore-output mark.restore-hit');
    const screen = document.getElementById('screen-restore');
    const usingMark = screen
      ? Array.from(screen.querySelectorAll('*')).some(
          (el) => getComputedStyle(el).backgroundColor === markBg
        )
      : false;
    return {
      hitBackground: hit ? getComputedStyle(hit).backgroundColor : null,
      tokBg,
      usingMark,
      hasMarkToken: Boolean(cs.getPropertyValue('--mark').trim()),
    };
  });
  expect(restoreColours.hitBackground).toBe(restoreColours.tokBg);
  expect(restoreColours.usingMark).toBe(false);

  await expect(page.getByTestId('restore-unknown')).toContainText('[NAME_9]');
  await expect(page.getByTestId('restore-unknown')).toContainText(
    "The AI changed it or it isn't in this file."
  );
  await expect(
    page.locator('[data-testid="restore-results"] > li[data-testid="restore-unknown"]')
  ).toHaveCount(1);

  const apiResult = await page.evaluate(async (t) => window.__pii.restore(t), input);
  expect(apiResult).toEqual({ text: outputText, restored: 2, unknown: ['[NAME_9]'] });

  await page.getByTestId('restore-copy').click();
  await page.waitForFunction((expected) => window.__pii.lastCopied === expected, outputText);
  expect(await page.evaluate(async () => window.__pii.lastCopied)).toBe(outputText);

  // Visual smoke: the restore screen at the pasted-reply state.
  fs.mkdirSync(path.join(root, '.autodev/pipeline/visual-smoke'), { recursive: true });
  await page.screenshot({
    path: '.autodev/pipeline/visual-smoke/UI-E25-restore.png',
    fullPage: true,
  });

  // ---------- (c) tickets sample: cleaned CSV restore ----------
  const tickets = await page.evaluate(async () => window.__pii.loadSample('tickets'));
  // __pii.output applies the export gate: decide the sample's uncertain card.
  await page.evaluate(async (id) => {
    const restricted = [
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
    for (const d of window.__pii.detections(id)) {
      if (d.status === 'pending' && restricted.includes(d.type)) {
        await window.__pii.decide(d.id, 'apply', id);
      }
    }
  }, tickets.id);
  const clean = await page.evaluate(async (id) => window.__pii.output(id), tickets.id);
  expect(clean.name).toBe('support-tickets-clean.csv');
  await page.getByTestId('nav-restore').click();
  await page.getByTestId('restore-input').fill('');

  const ticketsPath = testInfo.outputPath('support-tickets-restored.csv');
  const [ticketsDownload] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.getByTestId('restore-pick').click();
      await page.getByTestId('restore-file').setInputFiles({
        name: 'support-tickets-clean.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(clean.text),
      });
    })(),
  ]);
  expect(ticketsDownload.suggestedFilename()).toBe('support-tickets-clean-restored.csv');
  await ticketsDownload.saveAs(ticketsPath);
  await expect(page.getByTestId('restore-file-status')).toContainText('Restored');
  await expect(page.getByTestId('restore-file-status')).toContainText(
    'support-tickets-clean-restored.csv'
  );
  await expect(page.getByTestId('restore-unknown')).toBeHidden();

  const restoredText = fs.readFileSync(ticketsPath, 'utf8');
  const restored = parseCsv(restoredText, ',');
  const cleanedRows = parseCsv(clean.text, ',');
  expect(restored.rows.length).toBe(cleanedRows.rows.length);
  const header = restored.rows[0].map((c) => c.trim());
  const requesterIdx = header.indexOf('Requester');
  const emailIdx = header.indexOf('Requester Email');
  const descriptionIdx = header.indexOf('Description');
  expect(requesterIdx).toBeGreaterThanOrEqual(0);
  expect(emailIdx).toBeGreaterThanOrEqual(0);
  expect(descriptionIdx).toBeGreaterThanOrEqual(0);
  const firstRow = restored.rows[1];
  expect(firstRow[requesterIdx]).toBe('Maria Gonzalez');
  expect(firstRow[emailIdx]).toBe('maria.gonzalez@example.com');
  expect(firstRow[descriptionIdx].endsWith('Thanks, Maria')).toBe(true);

  // ---------- (d) chats sample: cleaned JSON Lines restore ----------
  const chats = await page.evaluate(async () => window.__pii.loadSample('chats'));
  const chatClean = await page.evaluate(async (id) => window.__pii.output(id), chats.id);
  expect(chatClean.name).toBe('chat-transcripts-clean.jsonl');
  await page.getByTestId('nav-restore').click();
  await page.getByTestId('restore-input').fill('');

  const chatsPath = testInfo.outputPath('chat-transcripts-restored.jsonl');
  const [chatsDownload] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.getByTestId('restore-pick').click();
      await page.getByTestId('restore-file').setInputFiles({
        name: 'chat-transcripts-clean.jsonl',
        mimeType: 'application/x-ndjson',
        buffer: Buffer.from(chatClean.text),
      });
    })(),
  ]);
  expect(chatsDownload.suggestedFilename()).toBe('chat-transcripts-clean-restored.jsonl');
  await chatsDownload.saveAs(chatsPath);
  await expect(page.getByTestId('restore-file-status')).toContainText('Restored');
  await expect(page.getByTestId('restore-file-status')).toContainText(
    'chat-transcripts-clean-restored.jsonl'
  );

  const lines = fs
    .readFileSync(chatsPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0);
  const parsed = lines.map((line) => JSON.parse(line));
  expect(parsed[0].customer.name).toBe('Laura Chen');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
