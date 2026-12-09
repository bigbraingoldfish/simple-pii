import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, decisionKey } from '../src/engine/scan.js';
import { parseCsv } from '../src/engine/csv.js';
import { detectText } from '../src/engine/detect.js';
import {
  normalizeValue,
  createSession,
  reserveFrom,
  placeholderFor,
  assignPlaceholders,
  keepLast4,
  maskValue,
  removeText,
  replacementFor,
  treatmentOf,
  renderString,
  renderDataset,
} from '../src/engine/treat.js';
import { restoreText, restoreDocument } from '../src/engine/restore.js';
import {
  sha256Hex,
  baseName,
  cleanName,
  reportName,
  summarize,
  canExport,
  countsByType,
  buildReport,
  reportMarkdown,
} from '../src/engine/report.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const reference = readJson('reference-values.json');

const sampleBytes = (name) => fs.readFileSync(path.join(root, 'fixtures', 'samples', name));

function cleanSample(key) {
  const ref = reference.samples[key];
  const { dataset: ds } = loadDataset(ref.file, sampleBytes(ref.file), R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  const { detections, columns } = scanDataset(ds, {}, R);
  assignPlaceholders(session, detections, R);
  const out = renderDataset(ds, detections, {}, R);
  return { ref, ds, session, detections, columns, out };
}

test('normalizeValue matches every normalize entry', () => {
  for (const e of reference.normalize) {
    expect(normalizeValue(e.type, e.value, R), e.id).toBe(e.expect);
  }
});

test('maskValue matches every masks entry', () => {
  for (const e of reference.masks) {
    expect(maskValue(e.type, e.value), e.id).toBe(e.expect);
  }
});

test('placeholders skip reserved tokens and reuse one token per value', () => {
  const session = createSession();
  reserveFrom(session, reference.placeholders.reserved.join(' '), R);
  for (const e of reference.placeholders.values) {
    expect(placeholderFor(session, e.type, e.value, R), e.value).toBe(e.expect);
  }
  expect(session.byToken.get('[NAME_1]')).toBe('Jane Doe');
});

test('renderString applies treatments per detection status', () => {
  for (const e of reference.render) {
    const dets = detectText(e.text, { R });
    expect(dets.map((d) => d.type), e.id).toEqual(e.detections);
    dets.forEach((d, i) => {
      d.status = e.statuses[i];
    });
    const session = createSession();
    reserveFrom(session, e.text, R);
    assignPlaceholders(session, dets, R);
    expect(renderString(e.text, dets, e.treatments, R), e.id).toBe(e.expect);
  }
});

test('every sample cleans to the published rows and text', () => {
  for (const key of ['tickets', 'customers', 'email', 'chats']) {
    const { ref, ds, session, detections, out } = cleanSample(key);
    if (ref.cleanedRows) {
      const parsed = parseCsv(out, ds.delimiter);
      for (const index of Object.keys(ref.cleanedRows)) {
        const i = Number(index);
        expect(parsed.rows[i], `${key} row ${i}`).toEqual(ref.cleanedRows[index]);
      }
    } else {
      expect(out, `${key} text`).toBe(ref.cleanedText);
    }
    expect([...session.byToken.entries()].slice(0, 12), `${key} placeholders`).toEqual(
      ref.placeholders
    );
    expect(session.byToken.size, `${key} issued`).toBe(ref.placeholdersIssued);
    expect((out.match(/\[[A-Z]+_\d+\]/g) || []).length, `${key} in output`).toBe(
      ref.placeholdersInOutput
    );
    expect(summarize(detections, {}, R), `${key} summary`).toEqual(ref.summary);
  }
});

test('placeholders restore with none unknown', () => {
  for (const key of ['tickets', 'customers', 'email', 'chats']) {
    const { ref, ds, session, out } = cleanSample(key);
    const restored = restoreDocument(ds.kind, out, session.byToken, R);
    expect(restored.restored, `${key} restored`).toBe(ref.placeholdersInOutput);
    expect(restored.unknown, `${key} unknown`).toEqual([]);
    expect((restored.text.match(/\[[A-Z]+_\d+\]/g) || []).length, `${key} leftovers`).toBe(0);
  }
});

test('restore reference cases', () => {
  for (const e of reference.restore) {
    expect(restoreText(e.text, new Map(e.map), R), e.id).toEqual(e.expect);
  }
  for (const e of reference.restoreDocument) {
    expect(restoreDocument(e.kind, e.text, new Map(e.map), R), e.id).toEqual(e.expect);
  }
});

test('treatmentOf enforces allowed treatments', () => {
  expect(treatmentOf('CARD_NUMBER', { CARD_NUMBER: 'placeholder' }, R)).toBe('mask');
  expect(treatmentOf('EMAIL', {}, R)).toBe('placeholder');
  expect(treatmentOf('SECRET', { SECRET: 'keep' }, R)).toBe('remove');
  expect(treatmentOf('SSN', { SSN: 'mask' }, R)).toBe('mask');

  const ref = reference.samples.tickets;
  const { dataset: ds } = loadDataset(ref.file, sampleBytes(ref.file), R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  const { detections } = scanDataset(ds, {}, R);
  assignPlaceholders(session, detections, R);
  const kept = renderDataset(ds, detections, { NAME: 'keep' }, R);
  expect(kept).toContain('Maria Gonzalez');
  expect(kept.match(/\[NAME_\d+\]/)).toBeNull();
  expect(removeText('CARD_NUMBER', R)).toBe('[CARD NUMBER REMOVED]');
  expect(keepLast4('4111 1111 1111 1111')).toBe('**** **** **** 1111');
  expect(replacementFor({ type: 'CARD_NUMBER', value: '4111 1111 1111 1111' }, 'mask', R)).toBe(
    '**** **** **** 1111'
  );
});

test('canExport blocks on an undecided restricted finding', () => {
  const ref = reference.samples.tickets;
  const { dataset: ds } = loadDataset(ref.file, sampleBytes(ref.file), R);
  const first = scanDataset(ds, {}, R);
  expect(canExport(first.detections, R)).toEqual({ ok: false, mustDecide: 1 });

  const pending = first.detections.find(
    (d) => d.status === 'pending' && d.type === 'CARD_NUMBER' && d.value === '4111 1111 1111 1112'
  );
  expect(pending).toBeTruthy();
  const rescanned = scanDataset(ds, { decisions: { [decisionKey(pending)]: 'apply' } }, R);
  expect(canExport(rescanned.detections, R)).toEqual({ ok: true, mustDecide: 0 });
});

test('buildReport has every PRD field and no personal value', async () => {
  const ref = reference.samples.tickets;
  const { dataset: ds } = loadDataset(ref.file, sampleBytes(ref.file), R);
  const { detections, columns } = scanDataset(ds, {}, R);
  const session = createSession();
  reserveFrom(session, ds.text, R);
  assignPlaceholders(session, detections, R);
  const out = renderDataset(ds, detections, {}, R);

  const bytes = new TextEncoder().encode(out);
  const inputSha = await sha256Hex(sampleBytes(ref.file));
  const outputSha = await sha256Hex(bytes);
  const now = '2026-03-02T09:00:00.000Z';
  const report = buildReport({
    ds,
    detections,
    columns,
    treatments: {},
    nonEnglish: ref.nonEnglish,
    now,
    inputSha256: inputSha,
    output: { name: 'support-tickets-clean.csv', bytes: bytes.length, sha256: outputSha },
    restoreKeySaved: false,
    termsCount: 0,
    version: '1.0.0',
    R,
  });

  expect(Object.keys(report)).toEqual([
    'tool',
    'version',
    'rulesVersion',
    'generatedAt',
    'input',
    'output',
    'summary',
    'types',
    'columns',
    'customTerms',
    'restoreKeySaved',
    'warnings',
    'notChecked',
    'notice',
  ]);
  expect(report.tool).toBe('Simple PII');
  expect(report.version).toBe('1.0.0');
  expect(report.rulesVersion).toBe(R.version);
  expect(report.generatedAt).toBe(now);
  expect(report.input).toEqual({
    name: 'support-tickets.csv',
    kind: 'csv',
    bytes: 5062,
    sha256: inputSha,
    encoding: 'utf-8',
    rows: 24,
    columns: 11,
    delimiter: ',',
    header: true,
  });
  expect(report.output).toEqual({
    name: 'support-tickets-clean.csv',
    bytes: bytes.length,
    sha256: outputSha,
  });
  expect(report.summary).toEqual(ref.summary);
  expect(report.types).toEqual(countsByType(detections, {}, R));
  expect(report.types.map((t) => t.type)).toEqual(
    R.catalog.map((c) => c.type).filter((t) => report.types.some((x) => x.type === t))
  );
  expect(report.columns.length).toBe(11);
  expect(report.customTerms).toBe(0);
  expect(report.restoreKeySaved).toBe(false);
  expect(report.warnings).toEqual([]);
  expect(report.notChecked).toEqual(R.notices.notChecked);
  expect(report.notice).toEqual(R.notices.notice.paragraphs);

  const json = JSON.stringify(report);
  for (const d of detections) {
    if (d.value && d.value.length >= 4) {
      expect(json.includes(d.value), `leaked ${d.type}`).toBe(false);
    }
  }
});

test('reportMarkdown renders the review document', () => {
  const ref = reference.samples.tickets;
  const { dataset: ds } = loadDataset(ref.file, sampleBytes(ref.file), R);
  const { detections, columns } = scanDataset(ds, {}, R);
  const report = buildReport({
    ds,
    detections,
    columns,
    treatments: {},
    nonEnglish: ref.nonEnglish,
    now: '2026-03-02T09:00:00.000Z',
    inputSha256: 'a'.repeat(64),
    output: { name: 'support-tickets-clean.csv', bytes: 1234, sha256: 'b'.repeat(64) },
    restoreKeySaved: false,
    termsCount: 0,
    version: '1.0.0',
    R,
  });
  const md = reportMarkdown(report);
  expect(md.startsWith('# Simple PII report: support-tickets.csv')).toBe(true);
  expect(md).toContain(
    `Generated 2026-03-02T09:00:00.000Z by Simple PII 1.0.0 (rules ${R.version}).`
  );
  expect(md).toContain('## Files');
  expect(md).toContain('- Original: support-tickets.csv, 5062 bytes, SHA-256 ');
  expect(md).toContain('## Summary');
  expect(md).toContain('- Found: 119');
  expect(md).toContain('- Changed: 116');
  expect(md).toContain('- Not sure, left as they were: 2');
  expect(md).toContain('## By type');
  expect(md).toContain('| Type | Found | Changed | Treatment |');
  expect(md).toContain('## Columns');
  expect(md).toContain('| Column | Handling |');
  expect(md).toContain('## Not checked');
  expect(md).toContain('## Before you share');
  for (const p of R.notices.notice.paragraphs) expect(md).toContain(p);
});

test('hashing and file naming', async () => {
  expect(await sha256Hex('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  expect(baseName('a.b.csv')).toEqual({ base: 'a.b', ext: 'csv' });
  expect(baseName('notes')).toEqual({ base: 'notes', ext: 'txt' });
  expect(cleanName('a.b.csv')).toBe('a.b-clean.csv');
  expect(cleanName('notes')).toBe('notes-clean.txt');
  expect(reportName('support-tickets.csv', 'md')).toBe('support-tickets-report.md');
  expect(reportName('x.jsonl', 'json')).toBe('x-report.json');
});

test('application code never reads the reference values', () => {
  const walk = (dir) => {
    let files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files = files.concat(walk(full));
      else if (entry.isFile()) files.push(full);
    }
    return files;
  };
  const files = walk(path.join(root, 'src'));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    expect(text.includes('reference-values'), path.relative(root, file)).toBe(false);
  }
});
