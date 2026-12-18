// CORE-E13: restore sources come only from placeholders in the cleaned output,
// and pasted replies match placeholders the way an AI rewrites them.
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
  sourceEntries,
  restoreEntries,
} from '../src/engine/treat.js';
import {
  restoreMapFromEntries,
  restoreText,
  restoreReply,
} from '../src/engine/restore.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

function cleanSample(key) {
  const ref = reference.samples[key];
  const bytes = fs.readFileSync(path.join(root, 'fixtures', 'samples', ref.file));
  const { dataset: ds } = loadDataset(ref.file, bytes, R);
  const { detections } = scanDataset(ds, {}, R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  assignPlaceholders(session, detections, R);
  return { ds, detections, session, ref };
}

function makeMap(pairs) {
  return restoreMapFromEntries(pairs);
}

test('restoreReply tolerates AI rewrites and reports normalized, unknown, and mismatch', () => {
  // (1) mixed forms, all known
  const map4 = makeMap([
    ['[NAME_1]', 'Maria Gonzalez'],
    ['[NAME_2]', 'Jane Doe'],
    ['[NAME_3]', 'Priya Tremblay'],
    ['[NAME_4]', 'Tomas Novak'],
    ['[EMAIL_1]', 'jane.doe@example.com'],
  ]);
  const r1 = restoreReply(
    '[Name_1], NAME_2, [name 3], [NAME-4] and [EMAIL_1]',
    map4,
    R
  );
  expect(r1.filled).toBe(5);
  expect(r1.text).toBe(
    'Maria Gonzalez, Jane Doe, Priya Tremblay, Tomas Novak and jane.doe@example.com'
  );
  expect(r1.normalized).toEqual(['[Name_1]', 'NAME_2', '[name 3]', '[NAME-4]']);
  expect(r1.unknown).toEqual([]);

  // (2) whole-word rule: NAMES_1 and [NAME_1x] are not placeholders
  const r2 = restoreReply('NAMES_1 and [NAME_1x]', map4, R);
  expect(r2.filled).toBe(0);
  expect(r2.text).toBe('NAMES_1 and [NAME_1x]');
  expect(r2.normalized).toEqual([]);
  expect(r2.unknown).toEqual([]);

  // (3) exit criteria: out-of-range number and unknown token
  const map17 = makeMap(
    Array.from({ length: 17 }, (_, i) => ['[NAME_' + (i + 1) + ']', 'Name ' + (i + 1)])
  );
  const r3 = restoreReply('Call [Name_1] about [NAME_40]', map17, R);
  expect(r3.filled).toBe(1);
  expect(r3.text).toBe('Call Name 1 about [NAME_40]');
  expect(r3.normalized).toEqual(['[Name_1]']);
  expect(r3.unknown).toEqual(['[NAME_40]']);
  expect(r3.mismatch).toBe(true);

  // (4) more than half unknown
  const map1 = makeMap([['[NAME_1]', 'Maria Gonzalez']]);
  const r4 = restoreReply('[NAME_1] and [EMAIL_1] and [EMAIL_2]', map1, R);
  expect(r4.filled).toBe(1);
  expect(r4.text).toBe('Maria Gonzalez and [EMAIL_1] and [EMAIL_2]');
  expect(r4.unknown).toEqual(['[EMAIL_1]', '[EMAIL_2]']);
  expect(r4.mismatch).toBe(true);

  // (5) canonical clean reply; and no placeholder-shaped token at all
  const r5 = restoreReply('[NAME_1] and [EMAIL_1]', map4, R);
  expect(r5.filled).toBe(2);
  expect(r5.normalized).toEqual([]);
  expect(r5.unknown).toEqual([]);
  expect(r5.mismatch).toBe(false);

  const r5b = restoreReply('No placeholders here.', map4, R);
  expect(r5b.filled).toBe(0);
  expect(r5b.normalized).toEqual([]);
  expect(r5b.unknown).toEqual([]);
  expect(r5b.mismatch).toBe(false);

  // (6) skip respected
  const mapBoth = makeMap([
    ['[EMAIL_1]', 'jane.doe@example.com'],
    ['[NAME_1]', 'Maria Gonzalez'],
  ]);
  const r6 = restoreReply('[EMAIL_1] [NAME_1]', mapBoth, R, {
    skip: new Set(['[EMAIL_1]']),
  });
  expect(r6.filled).toBe(1);
  expect(r6.text).toBe('[EMAIL_1] Maria Gonzalez');

  // (7) exact restoreText stays strict
  const mapName = makeMap([['[NAME_1]', 'Maria Gonzalez']]);
  const exact = restoreText('[name_1] NAME_1 [NAME_1]', mapName, R);
  expect(exact.restored).toBe(1);
  expect(exact.text).toBe('[name_1] NAME_1 Maria Gonzalez');
  expect(exact.unknown).toEqual([]);
});

test('sourceEntries includes only placeholders in the cleaned output', () => {
  const expected = { tickets: 70, customers: 75, email: 10, chats: 27 };
  for (const key of ['tickets', 'customers', 'email', 'chats']) {
    const { ds, detections, session, ref } = cleanSample(key);
    expect(ref.placeholdersIssued).toBeGreaterThanOrEqual(expected[key]);
    const src = restoreMapFromEntries(sourceEntries({ detections }, {}, R));
    expect(src.size).toBe(expected[key]);
    expect(session.byToken.size).toBe(ref.placeholdersIssued);
    expect(restoreEntries([detections]).length).toBeGreaterThan(expected[key]);

    const out = renderDataset(ds, detections, {}, R);
    const outTokens = [...new Set(out.match(/\[[A-Z]+_\d+\]/g) || [])];
    expect(outTokens.slice().sort()).toEqual([...src.keys()].sort());
  }

  // Customers: Date of birth and ZIP are masked by default, never in the source.
  {
    const { detections } = cleanSample('customers');
    const src = restoreMapFromEntries(sourceEntries({ detections }, {}, R));
    const tokens = [...src.keys()];
    expect(tokens.some((t) => t.startsWith('[DOB_'))).toBe(false);
    expect(tokens.some((t) => t.startsWith('[POSTCODE_'))).toBe(false);
    const maskedValues = new Set(
      detections
        .filter((d) => d.type === 'DOB' || d.type === 'POSTCODE')
        .map((d) => d.value)
    );
    for (const values of src.values()) {
      for (const v of values) expect(maskedValues.has(v)).toBe(false);
    }
  }
});

test('the page counts only cleaned-output placeholders and restores renamed ones', async ({
  browser,
}) => {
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

  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
  });
  const decided = await page.evaluate(async () => {
    const d = window.__pii
      .detections()
      .find((x) => x.status === 'pending' && x.type === 'CARD_NUMBER');
    if (!d) return false;
    await window.__pii.decide(d.id, 'apply');
    return true;
  });
  expect(decided).toBe(true);

  expect(await page.evaluate(async () => window.__pii.placeholders().length)).toBe(73);

  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');
  await expect(page.getByTestId('restore-source')).toContainText('70');

  await page.getByTestId('restore-input').fill('Hi [Name_1]');
  await expect(page.getByTestId('restore-output')).toHaveText('Hi Maria Gonzalez');
  await expect(page.getByTestId('restore-stats')).toHaveText('1 of 1 placeholders put back.');
  await expect(page.getByTestId('restore-unknown')).toBeHidden();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  await context.close();
});
