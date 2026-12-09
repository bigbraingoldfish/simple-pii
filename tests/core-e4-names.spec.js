import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { detectText } from '../src/engine/detect.js';
import { tokenize, isTitle, knownNameSets, detectNames } from '../src/engine/names.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function readFixture(name) {
  return JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
}

const rules = readFixture('rules-v1.json');
const lexicon = readFixture('lexicon-en.json');
const reference = readFixture('reference-values.json');

const R = compileRules(rules, lexicon);

const pickNames = (list) =>
  list
    .filter((d) => d.type === 'NAME')
    .map((d) => ({
      type: d.type,
      value: d.value,
      start: d.start,
      end: d.end,
      confidence: d.confidence,
    }));

const pickAll = (list) =>
  list.map((d) => ({
    type: d.type,
    value: d.value,
    start: d.start,
    end: d.end,
    confidence: d.confidence,
  }));

test('tokenize returns tokens with offsets and keys, dropping possessives', () => {
  expect(tokenize("Jane's O'Brien McDonald Jean-Luc")).toEqual([
    { t: 'Jane', s: 0, e: 4, key: 'jane' },
    { t: "O'Brien", s: 7, e: 14, key: 'obrien' },
    { t: 'McDonald', s: 15, e: 23, key: 'mcdonald' },
    { t: 'Jean-Luc', s: 24, e: 32, key: 'jeanluc' },
  ]);
});

test('isTitle is true only for title-cased names', () => {
  expect(isTitle("O'Brien")).toBe(true);
  expect(isTitle('McDonald')).toBe(true);
  expect(isTitle('Jean-Luc')).toBe(true);
  expect(isTitle('Jane')).toBe(true);
  expect(isTitle('JANE')).toBe(false);
  expect(isTitle('J')).toBe(false);
  expect(isTitle('jane')).toBe(false);
  expect(isTitle('')).toBe(false);
});

test('knownNameSets builds full names and part keys', () => {
  const { full, parts } = knownNameSets(['Jane Doe', 'Will Hunter']);
  expect(full.has('jane doe')).toBe(true);
  expect(full.has('will hunter')).toBe(true);
  for (const key of ['jane', 'doe', 'will', 'hunter']) {
    expect(parts.has(key), key).toBe(true);
  }
  const empty = knownNameSets([], 3);
  expect(empty.full.size).toBe(0);
  expect(empty.parts.size).toBe(0);
});

test('every names reference case matches its expect', () => {
  for (const entry of reference.names) {
    expect(pickNames(detectText(entry.text, { R })), entry.id).toEqual(entry.expect);
  }
});

test('every known-name reference case matches its expect', () => {
  for (const entry of reference.known) {
    expect(
      pickNames(detectText(entry.text, { R, knownNames: entry.known })),
      entry.id
    ).toEqual(entry.expect);
  }
});

test('every detect reference case still matches its expect (no false names)', () => {
  for (const entry of reference.detect) {
    const opts = { R, terms: entry.terms || [] };
    expect(pickAll(detectText(entry.text, opts)), entry.id).toEqual(entry.expect);
  }
});

test('each name rule reports its documented method and label', () => {
  const methodAt = (text, start, knownNames = []) => {
    const found = detectText(text, { R, knownNames }).find(
      (d) => d.type === 'NAME' && d.start === start
    );
    expect(found, `${text} @${start}`).toBeTruthy();
    return { method: found.method, label: found.label };
  };

  expect(methodAt('Hi Jane, thanks.', 3)).toEqual({
    method: 'names:greeting',
    label: 'name after a greeting such as "Hi"',
  });
  expect(methodAt('Thanks, Maria', 8)).toEqual({
    method: 'names:signoff',
    label: 'name after a sign-off such as "Thanks,"',
  });
  expect(methodAt('My name is Priyanka Venkataraman.', 11)).toEqual({
    method: 'names:intro',
    label: 'name after "my name is" or "this is"',
  });
  expect(methodAt('Name: Jane Doe', 6)).toEqual({
    method: 'names:label',
    label: 'name after a label such as "Name:"',
  });
  expect(methodAt('I spoke with Mark yesterday.', 13)).toEqual({
    method: 'names:relation',
    label: 'name after words such as "spoke to"',
  });
  expect(methodAt('Dear Mr. Smith and Dr Okafor,', 9)).toEqual({
    method: 'names:title',
    label: 'name after a title such as "Mr"',
  });
  expect(methodAt('Dear Mr. Smith and Dr Okafor,', 22)).toEqual({
    method: 'names:title',
    label: 'name after a title such as "Mr"',
  });
  expect(methodAt('Best regards,\nDaniel Brooks\nAcme Corp', 14)).toEqual({
    method: 'names:signoff-line',
    label: 'name on the line after a sign-off',
  });
  expect(methodAt('Jane Doe called.', 0, ['Jane Doe'])).toEqual({
    method: 'names:known',
    label: 'name that also appears in a name column',
  });
  expect(methodAt('Oliver Bennett called twice.', 0)).toEqual({
    method: 'names:pair',
    label: 'first name followed by a surname',
  });
  expect(methodAt("Jane's order is late", 0)).toEqual({
    method: 'names:single',
    label: 'common first name',
  });
});

test('scanning the support-tickets sample 100 times stays under 3 seconds', () => {
  const text = fs.readFileSync(
    path.join(root, 'fixtures', 'samples', 'support-tickets.csv'),
    'utf8'
  );
  expect(Array.isArray(detectText(text, { R }))).toBe(true);
  const started = Date.now();
  for (let i = 0; i < 100; i += 1) detectText(text, { R });
  const elapsed = Date.now() - started;
  expect(elapsed).toBeLessThan(3000);
});
