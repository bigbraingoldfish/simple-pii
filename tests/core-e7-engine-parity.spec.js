// CORE-E7 engine parity: the time-sliced code paths must produce exactly the
// same bytes and findings as the synchronous reference implementations.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { parseCsv, parseCsvAsync } from '../src/engine/csv.js';
import {
  loadDataset,
  classify,
  knownNamesOf,
  scanDataset,
  scanAsync,
} from '../src/engine/scan.js';
import { detectText } from '../src/engine/detect.js';
import {
  knownNameSets,
  __knownSetsBuilds,
  __resetKnownSetsBuilds,
} from '../src/engine/names.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');

const encode = (s) => new TextEncoder().encode(s);
const sampleBytes = (name) => fs.readFileSync(path.join(root, 'fixtures', 'samples', name));

// A seeded, deterministic 8-column CSV of at least 6 MB.
function bigCsv(targetBytes) {
  const rows = ['name,email,phone,city,order_id,date,amount,note'];
  const planted = [];
  let i = 0;
  let size = rows[0].length + 1;
  while (size < targetBytes) {
    const email = `user${i}@example.com`;
    planted.push(email);
    const row = [
      `Person${i} Example`,
      email,
      '+1 312 555 0148',
      'Springfield',
      `ORD-${100000 + i}`,
      '2026-03-02',
      `${i}.50`,
      `Ticket ${i} mentions a refund and a shipping delay`,
    ].join(',');
    rows.push(row);
    size += row.length + 1;
    i += 1;
  }
  return { text: rows.join('\n') + '\n', planted, rowCount: i };
}

function smallCsv(rowCount) {
  const rows = ['name,email,phone,city,order_id,date,amount,note'];
  for (let i = 0; i < rowCount; i += 1) {
    rows.push(
      [
        `Person${i} Example`,
        `user${i}@example.com`,
        '+1 312 555 0148',
        'Springfield',
        `ORD-${100000 + i}`,
        '2026-03-02',
        `${i}.50`,
        `Ticket ${i} mentions a refund and a shipping delay`,
      ].join(',')
    );
  }
  return rows.join('\n') + '\n';
}

const projectDetection = (d) => ({
  id: d.id,
  type: d.type,
  start: d.start,
  end: d.end,
  value: d.value,
  confidence: d.confidence,
  method: d.method,
  label: d.label,
  status: d.status,
  norm: d.norm,
  placeholder: d.placeholder,
  row: d.row,
  col: d.col,
  lit: d.lit,
});

test('parseCsvAsync returns exactly what parseCsv returns', async () => {
  const cases = [
    ['tickets', fs.readFileSync(path.join(root, 'fixtures/samples/support-tickets.csv'), 'utf8'), ','],
    ['customers', fs.readFileSync(path.join(root, 'fixtures/samples/customer-list.csv'), 'utf8'), ','],
    ['cr-only', 'a,b\rc,d\r', ','],
    ['no-trailing-newline', 'a,b\r\n"x, y",2', ','],
    ['unclosed-quote', 'a,b\r\n"open,2\r\n3,4\r\n', ','],
    ['text-after-quote', 'a,b\r\n"x"y,2\r\n', ','],
    ['ragged-row', 'a,b\r\n1,2\r\n3\r\n', ','],
    ['quoted-newline', 'a,b\r\n"x\ny",2\r\n', ','],
  ];
  for (const [name, text, delimiter] of cases) {
    const sync = parseCsv(text, delimiter);
    const async = await parseCsvAsync(text, delimiter);
    expect(async, name).toEqual(sync);
  }

  const big = bigCsv(6 * 1024 * 1024).text;
  let yields = 0;
  const asyncParsed = await parseCsvAsync(big, ',', {
    timeBudgetMs: 8,
    tick: async () => {
      yields += 1;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  });
  expect(asyncParsed.rows.length).toBeGreaterThan(30000);
  expect(yields).toBeGreaterThanOrEqual(4);
  expect(asyncParsed).toEqual(parseCsv(big, ','));
});

test('scanAsync returns exactly what scanDataset returns for every sample', async () => {
  for (const key of Object.keys(reference.samples)) {
    const entry = reference.samples[key];
    const ds = loadDataset(entry.file, sampleBytes(entry.file), R).dataset;
    const sync = scanDataset(ds, {}, R);
    const async = await scanAsync(ds, {}, R, {
      sliceRows: 5,
      sliceLiterals: 7,
      onProgress: () => {},
    });
    expect(async.detections.map(projectDetection), key).toEqual(
      sync.detections.map(projectDetection)
    );
    expect(async.columns, key).toEqual(sync.columns);
    expect(async.nonEnglish, key).toBe(sync.nonEnglish);
  }
});

test('a 2000-row CSV scan yields often, with no gap of 16 ms or more', async () => {
  const ds = loadDataset('generated.csv', encode(smallCsv(2000)), R).dataset;
  const gaps = [];
  let previous = null;
  await scanAsync(ds, {}, R, {
    timeBudgetMs: 4,
    tick: async () => {
      const now = performance.now();
      if (previous !== null) gaps.push(now - previous);
      previous = now;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  });
  expect(gaps.length).toBeGreaterThanOrEqual(20);
  for (const gap of gaps) expect(gap).toBeLessThan(16);
});

test('an abort before or during a scan rejects with code CANCELLED', async () => {
  const ds = loadDataset('generated.csv', encode(smallCsv(500)), R).dataset;

  const before = new AbortController();
  before.abort();
  let firstError = null;
  try {
    await scanAsync(ds, {}, R, { signal: before.signal, onProgress: () => {} });
  } catch (err) {
    firstError = err;
  }
  expect(firstError).not.toBeNull();
  expect(firstError.code).toBe('CANCELLED');

  const during = new AbortController();
  let secondError = null;
  try {
    await scanAsync(ds, {}, R, {
      signal: during.signal,
      sliceRows: 10,
      onProgress: (f) => {
        if (f > 0 && f < 1) during.abort();
      },
    });
  } catch (err) {
    secondError = err;
  }
  expect(secondError).not.toBeNull();
  expect(secondError.code).toBe('CANCELLED');
});

test('200 detectText calls sharing one knownNames array build the sets once', () => {
  const known = ['Jane Doe', 'Priya Tremblay', 'Tomas Nowak'];
  const text =
    'Hi Jane Doe, thanks for the note. Priya Tremblay called about Tomas Nowak yesterday.';
  const shared = known.slice();
  __resetKnownSetsBuilds();
  const first = detectText(text, { R, knownNames: shared });
  for (let i = 0; i < 199; i += 1) detectText(text, { R, knownNames: shared });
  expect(__knownSetsBuilds()).toBe(1);

  let fresh = null;
  for (let i = 0; i < 200; i += 1) {
    fresh = detectText(text, { R, knownNames: known.slice() });
  }
  const projected = (list) =>
    list.map((d) => [d.type, d.value, d.start, d.end, d.confidence, d.method]);
  expect(projected(fresh)).toEqual(projected(first));

  const sets = knownNameSets(['Jane Doe']);
  expect(sets.full.has('jane doe')).toBe(true);
  expect(sets.parts.has('jane')).toBe(true);
  expect(knownNameSets([]).full.size).toBe(0);
});

test('classifyAsync, knownNamesOf and scanAsync agree with the synchronous pipeline', async () => {
  const text = smallCsv(200);
  const ds = loadDataset('generated.csv', encode(text), R).dataset;
  const columns = classify(ds, {}, R);
  const names = knownNamesOf(ds, columns);
  expect(names.length).toBeGreaterThan(0);
  const sync = scanDataset(ds, {}, R);
  const async = await scanAsync(ds, {}, R, { onProgress: () => {} });
  expect(async.columns).toEqual(columns);
  expect(async.detections.map(projectDetection)).toEqual(sync.detections.map(projectDetection));
});
