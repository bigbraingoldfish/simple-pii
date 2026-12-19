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
  firstOriginal,
  partialForms,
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

test('one spelling per code in pasted answers, per-occurrence in files and restoreText', () => {
  const map = makeMap([
    ['[NAME_1]', 'Jane'],
    ['[NAME_1]', 'Jane Doe'],
    ['[PHONE_17]', '+1 646 555 0132'],
    ['[PHONE_17]', '646 555 0132'],
  ]);
  expect(firstOriginal(map, '[NAME_1]')).toBe('Jane');
  expect(firstOriginal(map, '[PHONE_17]')).toBe('+1 646 555 0132');
  expect(firstOriginal(map, '[NAME_9]')).toBe(null);

  const reply = restoreReply('[NAME_1] and [NAME_1] and [PHONE_17]/[PHONE_17]', map, R);
  expect(reply.filled).toBe(4);
  expect(reply.text).toBe('Jane and Jane and +1 646 555 0132/+1 646 555 0132');
  expect(reply.normalized).toEqual([]);
  expect(reply.unknown).toEqual([]);

  // restoreText keeps each occurrence's own original in document order.
  const exact = restoreText('[NAME_1] and [NAME_1]', map, R);
  expect(exact.text).toBe('Jane and Jane Doe');
  expect(exact.restored).toBe(2);

  // An unrecognised code never also appears in normalized.
  const withUnknown = restoreReply('[Name_1] and [NAME_99] and [name_2]', map, R);
  expect(withUnknown.filled).toBe(1);
  expect(withUnknown.text).toBe('Jane and [NAME_99] and [name_2]');
  expect(withUnknown.unknown).toEqual(['[NAME_99]', '[name_2]']);
  expect(withUnknown.normalized).toEqual(['[Name_1]']);
  expect(withUnknown.normalized).not.toContain('[NAME_99]');
  expect(withUnknown.normalized).not.toContain('[name_2]');
});

test('partialForms finds odd forms of a known code and never a valid placeholder', () => {
  const text = "[NAME_1] [NAME_1x] [NAME_1's] [name_1] NAME1 xNAME1 NAME_1";
  const found = partialForms(text, R);
  expect(found.map((p) => p.raw)).toEqual(["[NAME_1x]", "[NAME_1's]", 'NAME1']);
  for (const p of found) {
    expect(p.token).toBe('[NAME_1]');
    expect(p.prefix).toBe('NAME');
    expect(p.digits).toBe('1');
    expect(text.slice(p.start, p.end)).toBe(p.raw);
  }
  // sorted by start
  expect(found.map((p) => p.start)).toEqual(
    found.map((p) => p.start).slice().sort((a, b) => a - b)
  );
  // valid placeholders, the case variants and the word prefix are not partial
  expect(found.some((p) => p.raw === '[NAME_1]')).toBe(false);
  expect(found.some((p) => p.raw === '[name_1]')).toBe(false);
  expect(found.some((p) => p.raw === 'NAME_1')).toBe(false);
  expect(found.some((p) => p.raw === 'xNAME1')).toBe(false);

  // every known prefix and other types work too, case-insensitively
  const more = partialForms('email1 and [EMAIL_2abc] and [EMAIL_3\'s]', R);
  expect(more.map((p) => p.raw)).toEqual(['email1', '[EMAIL_2abc]', "[EMAIL_3's]"]);
  expect(more.map((p) => p.token)).toEqual(['[EMAIL_1]', '[EMAIL_2]', '[EMAIL_3]']);

  // a plain clean answer has no partial forms
  expect(partialForms('No placeholders here at all.', R)).toEqual([]);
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
