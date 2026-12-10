import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules, CONF_RANK } from '../src/engine/rules.js';
import {
  luhnValid,
  cardBrand,
  ibanMod97,
  abaValid,
  detectPatterns,
  detectTerms,
  resolveOverlaps,
  detectText,
  looksNonEnglish,
} from '../src/engine/detect.js';
import { detectNames } from '../src/engine/names.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function readFixture(name) {
  return JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
}

const rules = readFixture('rules-v1.json');
const lexicon = readFixture('lexicon-en.json');
const reference = readFixture('reference-values.json');

const R = compileRules(rules, lexicon);

const pick = (list) =>
  list.map((d) => ({
    type: d.type,
    value: d.value,
    start: d.start,
    end: d.end,
    confidence: d.confidence,
  }));

test('compileRules compiles the shipped fixtures', () => {
  expect(R.version).toBe('2026.12.2');
  expect(R.catalog.length).toBe(21);
  expect(R.catalog.map((c) => c.type)).toEqual([
    'SECRET',
    'GIFT_CARD',
    'CARD_NUMBER',
    'CARD_CVV',
    'PIN',
    'IBAN',
    'BANK_ACCOUNT',
    'SSN',
    'NINO',
    'CARD_EXPIRY',
    'BANK_CODE',
    'EMAIL',
    'PHONE',
    'ADDRESS',
    'POSTCODE',
    'DOB',
    'IP',
    'URL',
    'NAME',
    'ID',
    'TERM',
  ]);
  expect(R.catalog.map((c) => c.priority)).toEqual([...Array(21).keys()]);
  expect(R.patterns.length).toBe(39);
  expect(R.patterns.every((p) => p.re instanceof RegExp)).toBe(true);
  expect(R.lex.first.size).toBe(3033);
  expect(R.lex.last.size).toBe(5003);
  expect(R.lex.ambiguous.size).toBe(129);
  expect(R.lex.common.size).toBe(10713);
});

test('compileRules rejects a non-rules file', () => {
  expect(() => compileRules({}, lexicon)).toThrow('Not a Simple PII rules file');
});

test('CONF_RANK ranks confidences', () => {
  expect(CONF_RANK).toEqual({ low: 1, medium: 2, high: 3, manual: 4 });
});

test('checksum helpers behave as the PRD states', () => {
  expect(luhnValid('4111111111111111')).toBe(true);
  expect(luhnValid('4111111111111112')).toBe(false);
  expect(cardBrand('4111111111111111', R.cardBrands)).toBe('Visa');
  expect(cardBrand('378282246310005', R.cardBrands)).toBe('American Express');
  expect(cardBrand('2221000000000009', R.cardBrands)).toBe('Mastercard');
  expect(cardBrand('1234567890123452', R.cardBrands)).toBe(null);
  expect(ibanMod97('GB82WEST12345698765432')).toBe(true);
  expect(ibanMod97('GB00WEST12345698765432')).toBe(false);
  expect(abaValid('021000021')).toBe(true);
  expect(abaValid('123456789')).toBe(false);
});

test('every detect reference case matches its expect', () => {
  for (const entry of reference.detect) {
    expect(pick(detectText(entry.text, { R })), entry.id).toEqual(entry.expect);
  }
});

test('every terms reference case matches its expect', () => {
  for (const entry of reference.terms) {
    expect(pick(detectText(entry.text, { R, terms: entry.terms })), entry.id).toEqual(entry.expect);
  }
});

test('resolveOverlaps keeps higher confidence, then longer, then earlier type', () => {
  const byConfidence = resolveOverlaps(
    [
      { type: 'EMAIL', value: 'x', start: 0, end: 10, confidence: 'medium' },
      { type: 'SSN', value: 'y', start: 0, end: 10, confidence: 'high' },
    ],
    R
  );
  expect(byConfidence.map((d) => d.type)).toEqual(['SSN']);

  const byLength = resolveOverlaps(
    [
      { type: 'EMAIL', value: 'x', start: 0, end: 8, confidence: 'medium' },
      { type: 'EMAIL', value: 'y', start: 0, end: 12, confidence: 'medium' },
    ],
    R
  );
  expect(byLength.map((d) => d.end)).toEqual([12]);

  const byPriority = resolveOverlaps(
    [
      { type: 'CARD_NUMBER', value: 'x', start: 0, end: 16, confidence: 'high' },
      { type: 'GIFT_CARD', value: 'y', start: 0, end: 16, confidence: 'high' },
    ],
    R
  );
  expect(byPriority.map((d) => d.type)).toEqual(['GIFT_CARD']);

  const mixed = resolveOverlaps(
    [
      { type: 'EMAIL', value: 'c', start: 20, end: 30, confidence: 'high' },
      { type: 'SSN', value: 'a', start: 0, end: 9, confidence: 'high' },
      { type: 'IP', value: 'b', start: 10, end: 18, confidence: 'medium' },
    ],
    R
  );
  expect(mixed.map((d) => d.start)).toEqual([0, 10, 20]);
});

test('detectPatterns handles one megabyte in under five seconds', () => {
  const big = '4111 1111 1111 1111 '.repeat(47000);
  const started = Date.now();
  const found = detectPatterns(big, R);
  const elapsed = Date.now() - started;
  expect(elapsed).toBeLessThan(5000);
  expect(found.length).toBeGreaterThan(0);
  expect(found.every((d) => typeof d.start === 'number' && typeof d.end === 'number')).toBe(true);
  expect(found.every((d) => d.end > d.start)).toBe(true);
});

test('looksNonEnglish returns false for an empty string', () => {
  expect(looksNonEnglish('', R)).toBe(false);
  expect(looksNonEnglish('Hello there, thanks for the order.', R)).toBe(false);
});

test('detectNames finds the name after a greeting', () => {
  expect(
    pick(detectNames('Hi Jane, thanks.', R, [])).filter(
      (d) => d.confidence === 'high'
    )
  ).toEqual([{ type: 'NAME', value: 'Jane', start: 3, end: 7, confidence: 'high' }]);
  expect(pick(detectText('Card 4111 1111 1111 1111', { R }))).toEqual([
    {
      type: 'CARD_NUMBER',
      value: '4111 1111 1111 1111',
      start: 5,
      end: 24,
      confidence: 'high',
    },
  ]);
});

test('engine modules are pure', () => {
  const dir = path.join(root, 'src', 'engine');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  expect(files.length).toBeGreaterThan(0);
  const banned = ['fixtures/', 'reference-values', 'document.', 'window.', 'localStorage', 'fetch('];
  for (const file of files) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const needle of banned) {
      expect(source.includes(needle), `${file} contains ${needle}`).toBe(false);
    }
  }
});
