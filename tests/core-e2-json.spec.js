import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseJsonLiterals, writeJson, fieldHeader } from '../src/engine/json.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const referenceValues = JSON.parse(
  fs.readFileSync(path.join(projectRoot, 'fixtures', 'reference-values.json'), 'utf8'),
);
const chatSample = fs.readFileSync(
  path.join(projectRoot, 'fixtures', 'samples', 'chat-transcripts.jsonl'),
  'utf8',
);

test('exit criteria: parseJsonLiterals reports nested object paths', () => {
  const result = parseJsonLiterals('[{"a":{"b":"x"}}]', 'json');
  expect(result.literals[0].path).toBe('a.b');
});

test('every json reference case matches its expect', () => {
  for (const entry of referenceValues.json) {
    expect(parseJsonLiterals(entry.text, entry.kind), entry.id).toEqual(entry.expect);
  }
});

test('writeJson replaces only the requested literals', () => {
  const entry = referenceValues.jsonWrite;
  const { literals } = parseJsonLiterals(entry.text, 'json');
  const replacements = new Map(entry.replacements);
  expect(writeJson(entry.text, literals, replacements)).toBe(entry.expect);
});

test('writeJson with an empty map is byte identical', () => {
  const { literals } = parseJsonLiterals(chatSample, 'jsonl');
  expect(writeJson(chatSample, literals, new Map())).toBe(chatSample);
});

test('the chat sample parses as five records with stable paths', () => {
  const { literals, records } = parseJsonLiterals(chatSample, 'jsonl');
  expect(records).toBe(5);
  expect([...new Set(literals.map((lit) => lit.record))]).toEqual([1, 2, 3, 4, 5]);
  const paths = [];
  for (const lit of literals) {
    if (!paths.includes(lit.path)) paths.push(lit.path);
  }
  expect(paths).toEqual([
    'chat_id',
    'started',
    'customer.name',
    'customer.email',
    'customer.ip',
    'agent',
    'messages[].from',
    'messages[].text',
  ]);
});

test('a twenty digit integer keeps every digit', () => {
  const literal = parseJsonLiterals(referenceValues.json.find((e) => e.id === 'J1').text, 'json')
    .literals[0];
  expect(literal.value).toBe('12345678901234567890');
  expect(literal.start).toBe(8);
  expect(literal.end).toBe(28);
});

test('fieldHeader turns paths into field names', () => {
  expect(fieldHeader('customer.email')).toBe('customer email');
  expect(fieldHeader('messages[].text')).toBe('messages text');
  expect(fieldHeader('tags[]')).toBe('tags');
  expect(fieldHeader('')).toBe('');
  expect(fieldHeader('a[].b[]')).toBe('a b');
});

test('errors point at the right line and column', () => {
  const errorOf = (text, kind = 'json') => parseJsonLiterals(text, kind).error;
  expect(errorOf('{"a" 1}')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 6,
    message: 'Expected ":"',
  });
  expect(errorOf('[1,2')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 5,
    message: 'Unexpected end of file',
  });
  expect(errorOf('"abc')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 5,
    message: 'Unterminated string',
  });
  expect(errorOf('"a\nb"')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 3,
    message: 'Line break inside a string',
  });
  // A line break after seven characters on the first line lands at column 8.
  const atEight = errorOf('"abcdef\nghi"');
  expect(atEight.message).toBe('Line break inside a string');
  expect(atEight.line).toBe(1);
  expect(atEight.column).toBe(8);
  expect(errorOf('{"a":01}')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 6,
    message: 'Invalid number',
  });
});

test('blank files report an empty-file error at line 1 column 1', () => {
  const errorOf = (text, kind) => parseJsonLiterals(text, kind).error;
  expect(errorOf('\n', 'json')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 1,
    message: 'Empty file',
  });
  expect(errorOf('\n\n', 'jsonl')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 1,
    message: 'Empty file',
  });
  expect(errorOf('', 'json')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 1,
    message: 'Empty file',
  });
  expect(errorOf(' \n', 'json')).toEqual({
    code: 'BAD_JSON',
    line: 1,
    column: 1,
    message: 'Empty file',
  });
});

test('trailing text after a value is rejected', () => {
  const doc = parseJsonLiterals('{}{}', 'json').error;
  expect(doc.message).toBe('Unexpected text after the JSON value');
  expect(doc.line).toBe(1);
  expect(doc.column).toBe(3);
  const line = parseJsonLiterals('{"a":1}x', 'jsonl').error;
  expect(line.message).toBe('Unexpected text after the record');
  expect(line.line).toBe(1);
  expect(line.column).toBe(8);
});

test('a large array parses quickly', () => {
  const items = [];
  for (let i = 0; i < 5000; i += 1) {
    items.push({ id: i, name: `name ${i}`, flag: i % 2 === 0 });
  }
  const text = JSON.stringify(items);
  const started = Date.now();
  const { records } = parseJsonLiterals(text, 'json');
  const elapsed = Date.now() - started;
  expect(records).toBe(5000);
  expect(elapsed).toBeLessThan(2000);
});
