import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import {
  normalizeHeader,
  isEmptyValue,
  matchHeader,
  nameShape,
  coveredBy,
  sampleValues,
  classifyColumn,
  guessHeader,
} from '../src/engine/columns.js';
import {
  loadDataset,
  tableShape,
  classify,
  decisionKey,
  textChunks,
  scanDataset,
  scanAsync,
} from '../src/engine/scan.js';
import { detectPatterns, looksNonEnglish } from '../src/engine/detect.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');

const encode = (s) => new TextEncoder().encode(s);
const sampleBytes = (name) => fs.readFileSync(path.join(root, 'fixtures', 'samples', name));

const countsOf = (detections) => {
  const counts = {};
  for (const d of detections) counts[d.type] = (counts[d.type] || 0) + 1;
  return counts;
};

const pendingOf = (detections) =>
  detections
    .filter((d) => d.status === 'pending')
    .map((d) => ({ id: d.id, type: d.type, value: d.value, row: d.row, col: d.col }));

test('normalizeHeader and isEmptyValue basics', () => {
  expect(normalizeHeader('  Card_last4  ')).toBe('card last4');
  expect(normalizeHeader('Requester Email')).toBe('requester email');
  expect(normalizeHeader('---')).toBe('');
  expect(isEmptyValue('n/a', R)).toBe(true);
  expect(isEmptyValue('  TBD ', R)).toBe(true);
  expect(isEmptyValue('Jane', R)).toBe(false);
  expect(sampleValues(['', 'a', 'N/A', ' b '], R)).toEqual(['a', 'b']);
});

test('matchHeader finds strong and weak phrases and honours excludes', () => {
  expect(matchHeader('Billing Address', R)).toEqual({
    type: 'ADDRESS',
    strength: 'strong',
    phrase: 'billing address',
  });
  expect(matchHeader('Company Name', R)).toBeNull();
  expect(matchHeader('Requester', R)).toEqual({
    type: 'NAME',
    strength: 'weak',
    phrase: 'requester',
  });
  expect(matchHeader(null, R)).toBeNull();
});

test('nameShape and coveredBy behave', () => {
  expect(nameShape('Dev Ops Bot', R)).toBe(true);
  expect(nameShape('T-1', R)).toBe(false);
  expect(coveredBy('EMAIL', 'a@example.com', R)).toBe(true);
  expect(coveredBy('EMAIL', 'not an email', R)).toBe(false);
});

test('every header reference case matches guessHeader', () => {
  for (const entry of reference.header) {
    expect(guessHeader(entry.rows, R), entry.id).toBe(entry.expect);
  }
});

test('every column reference case matches classifyColumn', () => {
  for (const entry of reference.columns) {
    const result = classifyColumn(entry.header, entry.values, R);
    expect(result.mode, entry.id).toBe(entry.mode);
    expect(result.confidence, entry.id).toBe(entry.confidence);
  }
});

test('every language reference case matches looksNonEnglish', () => {
  for (const entry of reference.language) {
    expect(looksNonEnglish(entry.text, R), entry.id).toBe(entry.expect);
  }
});

const sampleKeys = ['tickets', 'customers', 'email', 'chats'];

for (const key of sampleKeys) {
  test(`sample ${key} loads and scans as published`, () => {
    const entry = reference.samples[key];
    const loaded = loadDataset(entry.file, sampleBytes(entry.file), R);
    expect(loaded.error, key).toBeUndefined();
    const ds = loaded.dataset;
    expect(ds.kind, key).toBe(entry.kind);
    if (entry.rows != null) {
      const actualRows = ds.kind === 'csv' ? ds.rows.length - 1 : ds.records;
      expect(actualRows, key).toBe(entry.rows);
    }

    const result = scanDataset(ds, {}, R);
    expect(result.columns.map((c) => ({ name: c.name, mode: c.mode })), key).toEqual(entry.columns);
    expect(countsOf(result.detections), key).toEqual(entry.counts);
    expect(pendingOf(result.detections), key).toEqual(entry.pending);
    expect(result.nonEnglish, key).toBe(entry.nonEnglish);
    expect(result.detections.length, key).toBe(entry.summary.detected);
    result.detections.forEach((d, i) => expect(d.id, key).toBe('d' + (i + 1)));
  });
}

test('tickets: skipping the Agent column removes its name findings', () => {
  const ds = loadDataset('support-tickets.csv', sampleBytes('support-tickets.csv'), R).dataset;
  const result = scanDataset(ds, { modes: { 8: 'SKIP' } }, R);
  expect(result.detections.length).toBe(95);
  expect(countsOf(result.detections).NAME).toBe(38);
});

test('tickets: custom terms are found with manual confidence', () => {
  const ds = loadDataset('support-tickets.csv', sampleBytes('support-tickets.csv'), R).dataset;
  const terms = [
    { text: 'SPRING25', type: 'TERM' },
    { text: 'jdoe84', type: 'ID' },
  ];
  const result = scanDataset(ds, { terms }, R);
  const id = result.detections.find((d) => d.type === 'ID' && d.value === 'jdoe84');
  const term = result.detections.find((d) => d.type === 'TERM' && d.value === 'SPRING25');
  expect(id).toBeTruthy();
  expect(id.row).toBe(4);
  expect(id.col).toBe(7);
  expect(id.confidence).toBe('manual');
  expect(id.status).toBe('applied');
  expect(term).toBeTruthy();
  expect(term.row).toBe(22);
  expect(term.col).toBe(7);
  expect(term.confidence).toBe('manual');
  expect(term.status).toBe('applied');
});

test('tickets: decisions and the ignored set set statuses', () => {
  const ds = loadDataset('support-tickets.csv', sampleBytes('support-tickets.csv'), R).dataset;
  const base = scanDataset(ds, {}, R);
  const nearMiss = base.detections.find((d) => d.id === 'd68');
  const dallas = base.detections.find((d) => d.id === 'd14');
  const decisions = {
    [decisionKey(nearMiss)]: 'apply',
    [decisionKey(dallas)]: 'ignore',
  };
  const ignored = new Set(['NAME\u0000austin']);
  const result = scanDataset(ds, { decisions, ignored }, R);
  expect(result.detections.find((d) => d.id === 'd68').status).toBe('applied');
  expect(result.detections.find((d) => d.id === 'd14').status).toBe('ignored');
  expect(result.detections.find((d) => d.id === 'd73').status).toBe('ignored');
});

test('big text is split into chunks and scanned without loss', () => {
  const emailText = fs.readFileSync(path.join(root, 'fixtures', 'samples', 'email-thread.txt'), 'utf8');
  const big = emailText.repeat(600);
  const chunks = textChunks(big);
  expect(chunks.length).toBe(3);
  const ds = loadDataset('big.txt', encode(big), R).dataset;
  const result = scanDataset(ds, {}, R);
  expect(result.detections.length).toBe(11400);
});

test('loadDataset reports UNCLOSED_QUOTE with line and text', () => {
  const out = loadDataset('x.csv', encode('a,b\n"open,1\n'), R);
  expect(out.error.code).toBe('UNCLOSED_QUOTE');
  expect(out.error.line).toBe(2);
  expect(out.text).toContain('"open,1');
});

test('loadDataset reports BAD_JSON with line and column and text', () => {
  const out = loadDataset('x.json', encode('{"a": }'), R);
  expect(out.error.code).toBe('BAD_JSON');
  expect(out.error.line).toBe(1);
  expect(out.error.column).toBe(7);
  expect(out.text).toBe('{"a": }');
});

test('tableShape drops the header row and names columns', () => {
  const ds = loadDataset('support-tickets.csv', sampleBytes('support-tickets.csv'), R).dataset;
  const shape = tableShape(ds);
  expect(shape.rows.length).toBe(24);
  expect(shape.width).toBe(11);
  expect(shape.names[0]).toBe('Ticket ID');
});

test('classify honours mode overrides', () => {
  const ds = loadDataset('support-tickets.csv', sampleBytes('support-tickets.csv'), R).dataset;
  const cols = classify(ds, { modes: { 3: 'TEXT' } }, R);
  expect(cols[3].auto).toBe('NAME');
  expect(cols[3].mode).toBe('TEXT');
  expect(cols[3].confidence).toBe('high');
});

for (const key of sampleKeys) {
  test(`scanAsync matches scanDataset for ${key}`, async () => {
    const entry = reference.samples[key];
    const ds = loadDataset(entry.file, sampleBytes(entry.file), R).dataset;
    const sync = scanDataset(ds, {}, R);
    const progress = [];
    const result = await scanAsync(ds, {}, R, {
      sliceRows: 5,
      sliceLiterals: 7,
      onProgress: (f) => progress.push(f),
    });
    const project = (list) =>
      list.map((d) => ({
        id: d.id,
        type: d.type,
        value: d.value,
        start: d.start,
        end: d.end,
        row: d.row,
        col: d.col,
        status: d.status,
      }));
    expect(project(result.detections)).toEqual(project(sync.detections));
    expect(progress.length).toBeGreaterThan(0);
    for (let i = 1; i < progress.length; i += 1) {
      expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1]);
    }
    expect(progress[progress.length - 1]).toBe(1);
  });
}

test('scanAsync cancels with CANCELLED after the first progress call', async () => {
  const ds = loadDataset('support-tickets.csv', sampleBytes('support-tickets.csv'), R).dataset;
  const controller = new AbortController();
  let caught = null;
  try {
    await scanAsync(ds, {}, R, {
      sliceRows: 5,
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeTruthy();
  expect(caught.code).toBe('CANCELLED');
});

test('no application source mentions reference-values', () => {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const text = fs.readFileSync(full, 'utf8');
        expect(text.includes('reference-values'), full).toBe(false);
      }
    }
  };
  walk(path.join(root, 'src'));
});
