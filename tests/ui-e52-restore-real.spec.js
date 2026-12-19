// UI-E52: Put values back for real answers: restore from all files at once,
// one spelling per code in pasted answers, partial forms reported, unknowns
// reported for files, and a wider layout.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, decisionKey } from '../src/engine/scan.js';
import {
  createSession,
  assignPlaceholders,
  renderDataset,
  restoreEntries,
} from '../src/engine/treat.js';
import { restoreDocument, restoreMapFromEntries } from '../src/engine/restore.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const rulesJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
const lexiconJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/lexicon-en.json'), 'utf8'));
const R = compileRules(rulesJson, lexiconJson);

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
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
const LONG_NAME =
  'quarterly-customer-support-ticket-export-for-the-north-america-region-2026-03-02-cleaned.csv';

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

function tokensOf(text) {
  return [...new Set(String(text).match(/\[[A-Z]+_\d+\]/g) || [])];
}

async function cleanedText(page) {
  return page.evaluate(() => {
    const id = window.__pii.active();
    const out = window.__pii.output(id);
    return { id, text: out.text };
  });
}

// Engine oracle for the tickets sample cleaned exactly the way the page does:
// only uncertain restricted findings are decided as applied.
function engineTickets() {
  const bytes = fs.readFileSync(path.join(root, 'fixtures/samples/support-tickets.csv'));
  const { dataset: ds } = loadDataset('support-tickets.csv', bytes, R);
  let detections = scanDataset(ds, {}, R).detections;
  const decisions = {};
  for (const d of detections) {
    if (d.status === 'pending' && R.byType.get(d.type).restricted) {
      decisions[decisionKey(d)] = 'apply';
    }
  }
  detections = scanDataset(ds, { modes: {}, terms: [], decisions, ignored: new Set() }, R).detections;
  const session = createSession();
  assignPlaceholders(session, detections, R);
  const text = renderDataset(ds, detections, {}, R);
  const map = restoreMapFromEntries(restoreEntries([detections]));
  return { ds, detections, text, map };
}

test('(1) all files in this tab restores a cross-file answer with one spelling per code', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'customers');
  await decideRequired(page);
  const customers = await cleanedText(page);

  await loadSample(page, 'tickets');
  await decideRequired(page);
  const tickets = await cleanedText(page);

  const cTokens = tokensOf(customers.text);
  const tTokens = tokensOf(tickets.text);
  const shared = cTokens.find((t) => tTokens.includes(t));
  const customersOnly = cTokens.find((t) => !tTokens.includes(t));
  const ticketsOnly = tTokens.find((t) => !cTokens.includes(t));
  expect(shared, 'a placeholder shared by both samples').toBeTruthy();
  expect(customersOnly, 'a customers-only placeholder').toBeTruthy();
  expect(ticketsOnly, 'a tickets-only placeholder').toBeTruthy();
  // A code that appears twice in the tickets sample with two different originals.
  const repeated = '[PHONE_17]';
  expect(tickets.text.split(repeated).length - 1).toBeGreaterThanOrEqual(2);

  const placeholders = Object.fromEntries(
    await page.evaluate(() => window.__pii.placeholders())
  );
  expect(placeholders[repeated]).toBe('+1 646 555 0132');

  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();

  const before = await page.evaluate(() => window.__pii.sources());
  expect(before[0].id).toBe('all');
  expect(before[0].selected).toBe(true);
  const select = page.getByTestId('restore-source-select');
  await expect(select).toBeVisible();
  const optionTexts = await select.locator('option').allTextContents();
  expect(optionTexts[0]).toMatch(/^All files in this tab \(\d+ placeholders\)$/);
  expect(optionTexts[0]).toBe('All files in this tab (143 placeholders)');
  // Other options read `<name> · <n> placeholders` with the clean time in title.
  const fileOption = select.locator('option', { hasText: 'support-tickets.csv' });
  await expect(fileOption).toHaveCount(1);
  expect(await fileOption.textContent()).toBe('support-tickets.csv \u00b7 70 placeholders');
  expect(await fileOption.getAttribute('title')).toMatch(/^\d{2}:\d{2}$/);
  await expect(page.getByTestId('restore-source')).toHaveText(
    'Using 143 placeholders from all 2 files cleaned in this tab.'
  );

  const answer =
    'Hello ' +
    shared +
    ', ' +
    repeated +
    ' called back on ' +
    repeated +
    ' for ' +
    customersOnly +
    ' and ' +
    ticketsOnly +
    '.';
  await page.getByTestId('restore-input').fill(answer);
  const expected =
    'Hello ' +
    placeholders[shared] +
    ', ' +
    placeholders[repeated] +
    ' called back on ' +
    placeholders[repeated] +
    ' for ' +
    placeholders[customersOnly] +
    ' and ' +
    placeholders[ticketsOnly] +
    '.';
  await expect(page.getByTestId('restore-output')).toHaveText(expected);
  await expect(page.getByTestId('restore-stats')).toHaveText('5 of 5 placeholders put back.');
  await expect(page.getByTestId('restore-output')).not.toContainText('[');

  // The repeated code renders the same value both times.
  const outText = await page.getByTestId('restore-output').textContent();
  expect(outText.split(placeholders[repeated]).length - 1).toBe(2);

  // Killing single-file selection still works: selecting one file restores only its map.
  const ticketsSource = before.find((s) => s.kind === 'file' && s.sourceName === 'support-tickets.csv');
  expect(await page.evaluate((id) => window.__pii.selectSource(id), ticketsSource.id)).toBe(true);
  await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');
  await page.getByTestId('restore-input').fill(ticketsOnly + ' ' + repeated);
  await expect(page.getByTestId('restore-output')).toHaveText(
    placeholders[ticketsOnly] + ' ' + placeholders[repeated]
  );

  problems();
  await context.close();
});

test('(2) partial forms are counted and reported, known codes stay out of normalized', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'tickets');
  await decideRequired(page);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();

  await page.getByTestId('restore-input').fill(
    "[NAME_1] [NAME_1x] [NAME_1's] NAME1 [NAME_99] [name_1]"
  );
  // 3 recognised forms ([NAME_1], [name_1]), 3 partial forms and 1 unknown code.
  await expect(page.getByTestId('restore-stats')).toHaveText(
    '2 of 6 placeholders put back. 4 not recognised.'
  );
  await expect(page.getByTestId('restore-output')).toHaveText(
    "Maria Gonzalez [NAME_1x] [NAME_1's] NAME1 [NAME_99] Maria Gonzalez"
  );
  await expect(page.getByTestId('restore-unknown')).toBeVisible();
  await expect(page.getByTestId('restore-unknown')).toContainText(
    "[NAME_99], [NAME_1x], [NAME_1's], NAME1 were left as they were. The AI changed them or they aren't in this file."
  );
  // Each partial form is listed exactly once.
  const unknownText = await page.getByTestId('restore-unknown').textContent();
  for (const raw of ['[NAME_1x]', "[NAME_1's]", 'NAME1', '[NAME_99]']) {
    expect(unknownText.split(raw).length - 1).toBe(1);
  }
  await expect(page.getByTestId('restore-normalized')).toBeVisible();
  const normalizedText = await page.getByTestId('restore-normalized').textContent();
  expect(normalizedText).toContain('[name_1]');
  for (const raw of ['[NAME_1x]', "[NAME_1's]", 'NAME1', '[NAME_99]']) {
    expect(normalizedText).not.toContain(raw);
  }
  // A partial form alone is found and reported, never "no placeholders".
  await page.getByTestId('restore-input').fill('[NAME_1x]');
  await expect(page.getByTestId('restore-stats')).toHaveText(
    '0 of 1 placeholders put back. 1 not recognised.'
  );
  await expect(page.getByTestId('restore-unknown')).toBeVisible();

  problems();
  await context.close();
});

test('(3) Restore a file reports unknowns and matches the engine bytes', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'tickets');
  await decideRequired(page);

  const oracle = engineTickets();
  const cleaned = await cleanedText(page);
  expect(cleaned.text).toBe(oracle.text);

  const known = tokensOf(cleaned.text)[0];
  expect(known).toBeTruthy();
  const modified = cleaned.text.replace(known, '[NAME_99]');
  const expected = restoreDocument('csv', modified, oracle.map, R);
  expect(expected.unknown).toEqual(['[NAME_99]']);

  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();

  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.getByTestId('restore-pick').click();
      await page.getByTestId('restore-file').setInputFiles({
        name: 'support-tickets-clean.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(modified),
      });
    })(),
  ]);
  expect(dl.suggestedFilename()).toBe('support-tickets-clean-restored.csv');
  const stream = await dl.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const restored = Buffer.concat(chunks);
  expect(Buffer.compare(restored, Buffer.from(expected.text))).toBe(0);

  await expect(page.getByTestId('restore-file-status')).toHaveText(
    'Restored ' +
      expected.restored +
      " placeholders in support-tickets-clean-restored.csv. 1 wasn't recognised and was left as written: [NAME_99]."
  );

  problems();
  await context.close();
});

test('(4) wider layout, wrapping source, roomy select and key link inside the card', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'customers');
  await decideRequired(page);
  await page.evaluate(async (name) => {
    const text = 'Name,Email\nJane Doe,jane.doe@example.com\n';
    await window.__pii.loadText(name, text);
    await window.__pii.whenIdle();
  }, LONG_NAME);
  await decideRequired(page);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-source-select')).toBeVisible();
  await expect(page.getByTestId('restore-key-link')).toHaveText('Use a restore key');

  const longSource = (await page.evaluate(() => window.__pii.sources())).find(
    (s) => s.kind === 'file' && s.sourceName === LONG_NAME
  );
  expect(longSource, 'the long-named file is a restore source').toBeTruthy();
  expect(await page.evaluate((id) => window.__pii.selectSource(id), longSource.id)).toBe(true);
  await expect(page.getByTestId('restore-source')).toContainText(LONG_NAME);

  const longName = await page.getByTestId('restore-source').textContent();
  expect(longName).toContain(LONG_NAME.slice(0, 40));

  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    const metrics = await page.evaluate(() => {
      const screen = document.getElementById('screen-restore');
      const source = document.querySelector('[data-testid="restore-source"]');
      const select = document.getElementById('restore-source-select');
      const keyLink = document.getElementById('restore-key-link');
      const card = document.getElementById('restore-source-card');
      const actions = document.querySelector('.restore-actions');
      const rect = (el) => el.getBoundingClientRect();
      const sb = rect(source);
      const cb = rect(card);
      const kb = rect(keyLink);
      return {
        screenWidth: rect(screen).width,
        sourceWhiteSpace: getComputedStyle(source).whiteSpace,
        sourceHeight: sb.height,
        sourceLineHeight: parseFloat(getComputedStyle(source).lineHeight),
        selectFlexBasis: getComputedStyle(select).flexBasis,
        selectMaxWidth: getComputedStyle(select).maxWidth,
        keyText: keyLink.textContent.trim(),
        keyInsideCard:
          kb.left >= cb.left - 1 &&
          kb.right <= cb.right + 1 &&
          kb.top >= cb.top - 1 &&
          kb.bottom <= cb.bottom + 1,
        actionsMarginTop: parseFloat(getComputedStyle(actions).marginTop),
        overflowX:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(metrics.screenWidth).toBeLessThanOrEqual(1280);
    expect(metrics.sourceWhiteSpace).toBe('normal');
    expect(metrics.selectFlexBasis).toBe('240px');
    expect(metrics.selectMaxWidth).toBe('420px');
    expect(metrics.keyText).toBe('Use a restore key');
    expect(metrics.keyInsideCard).toBe(true);
    expect(metrics.actionsMarginTop).toBeGreaterThanOrEqual(16);
    expect(metrics.overflowX).toBeLessThanOrEqual(0);
    // The long source sentence wraps onto more than one line.
    expect(metrics.sourceHeight).toBeGreaterThan(metrics.sourceLineHeight * 1.5);

    fs.mkdirSync(path.join(root, '.autodev/pipeline/visual-smoke'), { recursive: true });
    await page.screenshot({
      path: `.autodev/pipeline/visual-smoke/UI-E52-restore-${width}.png`,
      fullPage: true,
    });
  }

  problems();
  await context.close();
});
