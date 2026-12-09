import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_BYTES,
  WARN_BYTES,
  extensionOf,
  detectKind,
  decodeBytes,
  encodeText,
  lineEndingOf,
} from '../src/engine/text.js';
import { detectDelimiter, parseCsv, needsQuotes, serializeCsv } from '../src/engine/csv.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const referenceValues = JSON.parse(
  fs.readFileSync(path.join(projectRoot, 'fixtures', 'reference-values.json'), 'utf8'),
);

const bytesOf = (...values) => new Uint8Array(values);

test('exit criteria: parseCsv keeps quoted commas and spaces', () => {
  expect(parseCsv('a,b\r\n"x, y",2\r\n', ',').rows).toEqual([
    ['a', 'b'],
    ['x, y', '2'],
  ]);
});

test('detectKind refuses by extension, size, and emptiness', () => {
  const three = new Uint8Array([0x61, 0x62, 0x63]);
  expect(detectKind('budget.xlsx', three)).toEqual({ error: 'SPREADSHEET' });
  expect(detectKind('scan.pdf', three)).toEqual({ error: 'DOCUMENT' });
  expect(detectKind('photo.png', three)).toEqual({ error: 'IMAGE' });
  expect(detectKind('clip.mp4', three)).toEqual({ error: 'MEDIA' });
  expect(detectKind('files.zip', three)).toEqual({ error: 'ARCHIVE' });
  expect(detectKind('a.csv', new Uint8Array(0))).toEqual({ error: 'EMPTY' });
  expect(detectKind('a.csv', new Uint8Array(26214401).fill(0x61))).toEqual({
    error: 'TOO_LARGE',
  });
  expect(detectKind('A.CSV', three)).toEqual({ kind: 'csv' });
  expect(detectKind('x.tab', three)).toEqual({ kind: 'tsv' });
  expect(detectKind('x.ndjson', three)).toEqual({ kind: 'jsonl' });
  expect(detectKind('x.json', three)).toEqual({ kind: 'json' });
  expect(detectKind('notes', three)).toEqual({ kind: 'text' });
  expect(detectKind('blob.bin', bytesOf(0x61, 0x00, 0x62))).toEqual({ error: 'BINARY' });
});

test('decodeBytes handles byte order marks and the windows-1252 fallback', () => {
  expect(decodeBytes(bytesOf(0xef, 0xbb, 0xbf, 0x61, 0x2c, 0x62))).toEqual({
    text: 'a,b',
    encoding: 'utf-8',
    bom: true,
    warnings: [],
  });
  const le = decodeBytes(bytesOf(0xff, 0xfe, 0x68, 0x00, 0x69, 0x00));
  expect(le.text).toBe('hi');
  expect(le.encoding).toBe('utf-16le');
  expect(le.bom).toBe(true);
  const cp = decodeBytes(bytesOf(0x63, 0x61, 0x66, 0xe9));
  expect(cp).toEqual({
    text: 'caf\u00e9',
    encoding: 'windows-1252',
    bom: false,
    warnings: ['NOT_UTF8'],
  });
});

test('encodeText writes a UTF-8 byte order mark and lineEndingOf picks the first break', () => {
  expect(Array.from(encodeText('\u00e9', true))).toEqual([239, 187, 191, 195, 169]);
  expect(lineEndingOf('a\r\nb')).toBe('\r\n');
  expect(lineEndingOf('a\nb')).toBe('\n');
  expect(lineEndingOf('a\rb')).toBe('\r');
  expect(lineEndingOf('ab')).toBe('\n');
});

test('detectDelimiter matches every reference case', () => {
  for (const entry of referenceValues.csv) {
    const text = entry.text.replace(/^\uFEFF/, '');
    expect(detectDelimiter(text), entry.id).toBe(entry.delimiter);
  }
});

test('parseCsv matches every reference case', () => {
  for (const entry of referenceValues.csv) {
    const parsed = parseCsv(entry.text.replace(/^\uFEFF/, ''), entry.delimiter);
    expect(
      {
        rows: parsed.rows,
        lineEnding: parsed.lineEnding,
        trailingNewline: parsed.trailingNewline,
        warnings: parsed.warnings,
        error: parsed.error ?? null,
      },
      entry.id,
    ).toEqual({
      rows: entry.rows,
      lineEnding: entry.lineEnding,
      trailingNewline: entry.trailingNewline,
      warnings: entry.warnings,
      error: entry.error,
    });
  }
});

test('serializeCsv reproduces every reference case', () => {
  for (const entry of referenceValues.csv) {
    if (entry.error) continue;
    const parsed = parseCsv(entry.text.replace(/^\uFEFF/, ''), entry.delimiter);
    expect(
      serializeCsv(parsed.rows, {
        delimiter: entry.delimiter,
        lineEnding: entry.lineEnding,
        trailingNewline: entry.trailingNewline,
      }),
      entry.id,
    ).toBe(entry.serialized);
  }
});

test('sample CSVs round trip exactly', () => {
  for (const file of ['support-tickets.csv', 'customer-list.csv']) {
    const buffer = fs.readFileSync(path.join(projectRoot, 'fixtures', 'samples', file));
    const { text } = decodeBytes(new Uint8Array(buffer));
    const delimiter = detectDelimiter(text);
    expect(delimiter, file).toBe(',');
    const parsed = parseCsv(text, delimiter);
    expect(parsed.error, file).toBeNull();
    const serialized = serializeCsv(parsed.rows, {
      delimiter,
      lineEnding: parsed.lineEnding,
      trailingNewline: parsed.trailingNewline,
    });
    expect(serialized, file).toBe(text);
  }
});

test('a generated 2,000-row CSV round trips exactly', () => {
  const rows = [['id', 'value', 'note']];
  for (let i = 0; i < 2000; i += 1) {
    rows.push([
      'r' + i,
      'value, ' + i,
      i % 3 === 0 ? 'said ""hi""' : i % 3 === 1 ? 'line one\nline two' : 'plain ' + i,
    ]);
  }
  const options = { delimiter: ',', lineEnding: '\n', trailingNewline: true };
  const text = serializeCsv(rows, options);
  const parsed = parseCsv(text, ',');
  expect(parsed.error).toBeNull();
  expect(parsed.rows).toEqual(rows);
  expect(
    serializeCsv(parsed.rows, {
      delimiter: ',',
      lineEnding: parsed.lineEnding,
      trailingNewline: parsed.trailingNewline,
    }),
  ).toBe(text);
});

test('engine modules export the required surface', () => {
  expect(MAX_BYTES).toBe(26214400);
  expect(WARN_BYTES).toBe(5242880);
  for (const fn of [extensionOf, detectKind, decodeBytes, encodeText, lineEndingOf, detectDelimiter, parseCsv, needsQuotes, serializeCsv]) {
    expect(typeof fn).toBe('function');
  }
});

test('engine modules stay pure', () => {
  const dir = path.join(projectRoot, 'src', 'engine');
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const forbidden of ['document.', 'window.', 'localStorage', 'fetch(', 'fixtures/']) {
      expect(source.includes(forbidden), `${file} must not contain ${forbidden}`).toBe(false);
    }
  }
});
