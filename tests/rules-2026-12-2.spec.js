// Rules 2026.12.2: place columns, value-only phone and card columns, links and folded name keys.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset } from '../src/engine/scan.js';
import { classifyColumn, isPlaceHeader } from '../src/engine/columns.js';
import { detectText } from '../src/engine/detect.js';
import { tokenize } from '../src/engine/names.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', name), 'utf8'));
const R = compileRules(readJson('rules-v1.json'), readJson('lexicon-en.json'));
const bytes = (s) => new TextEncoder().encode(s);
const scan = (name, text) => {
  const loaded = loadDataset(name, bytes(text), R);
  expect(loaded.error, name).toBeUndefined();
  return scanDataset(loaded.dataset, { modes: {}, terms: [], decisions: {} }, R);
};

test('rules and lexicon are at 2026.12.2', () => {
  expect(R.version).toBe('2026.12.2');
  expect(readJson('lexicon-en.json').version).toBe('lexicon-2026.12.2');
});

test('place headers are recognised and nothing else', () => {
  for (const h of ['City', 'Billing city', 'Country', 'State / Province', 'Location', 'address.city'])
    expect(isPlaceHeader(h, R), h).toBe(true);
  for (const h of ['Customer', 'Notes', 'Requester', 'Capacity', null]) expect(isPlaceHeader(h, R), String(h)).toBe(false);
});

test('a city column gets no person-name findings while other columns keep theirs', () => {
  const csv = 'id,City,Notes\r\n1,London,Thanks Hope! Your DOB on file is 1/18/1960\r\n2,Florence,"Kind regards, Austin"\r\n3,Austin,"Call 312-555-\n0148"\r\n';
  const result = scan('places.csv', csv);
  const cityCol = result.columns.find((c) => c.name === 'City');
  expect(cityCol.place).toBe(true);
  const byCol = (c) => result.detections.filter((d) => d.col === c);
  expect(byCol(cityCol.index).filter((d) => d.type === 'NAME')).toEqual([]);
  expect(byCol(2).map((d) => [d.type, d.value])).toEqual([
    ['NAME', 'Hope'],
    ['DOB', '1/18/1960'],
    ['NAME', 'Austin'],
    ['PHONE', '312-555-\n0148'],
  ]);
});

test('a JSON city field gets no person-name findings', () => {
  const json = '[{"name": "Dallas Abernathy", "city": "Florence", "address": {"city": "London"}, "note": "Thanks Hope!"}, {"name": "Hope Lindqvist", "city": "Austin", "address": {"city": "Paris"}, "note": "ok"}]';
  const result = scan('people.json', json);
  expect(result.columns.find((c) => c.path === 'city').place).toBe(true);
  for (const col of ['city', 'address.city'])
    expect(result.detections.filter((d) => d.col === col && d.type === 'NAME'), col).toEqual([]);
  expect(result.detections.some((d) => d.col === 'note' && d.type === 'NAME' && d.value === 'Hope')).toBe(true);
});
test('long reference numbers are neither phone numbers nor card numbers', () => {
  const refs = ['424817025082365', '480062823687951', '468284806245999', '481381604143892'];
  expect(classifyColumn(null, refs, R).mode).toBe('TEXT');
  expect(classifyColumn('Ref', refs, R).mode).toBe('TEXT');
  expect(classifyColumn(null, ['3125550148', '4155550199', '6175550123'], R).mode).toBe('PHONE');
  expect(classifyColumn(null, ['4111111111111111', '5555555555554444', '4000056655665556'], R).mode).toBe('CARD_NUMBER');
});

test('profile links in a homepage column and in free text are personal web links', () => {
  const json = '{"contact_name": "Ren\\u00e9e Haversham", "homepage": "https:\\/\\/social.example.com\\/u\\/reneeh", "bio": "Writes at https://blog.example.com/renee-haversham/about"}';
  const result = scan('contact.json', json);
  const urls = result.detections.filter((d) => d.type === 'URL').map((d) => d.value);
  expect(urls).toEqual(['https://social.example.com/u/reneeh', 'https://blog.example.com/renee-haversham/about']);
  expect(result.detections.find((d) => d.col === 'contact_name').type).toBe('NAME');
});

test('accented names tokenize whole and fold to lexicon keys', () => {
  expect(tokenize('Zo\u00eb Bj\u00f6rn \u00c5kesson Jos\u00e9').map((t) => [t.t, t.key])).toEqual([
    ['Zo\u00eb', 'zoe'],
    ['Bj\u00f6rn', 'bjorn'],
    ['\u00c5kesson', 'akesson'],
    ['Jos\u00e9', 'jose'],
  ]);
  expect(detectText('Hi Jos\u00e9, thanks.', { R }).map((d) => [d.type, d.value])).toEqual([['NAME', 'Jos\u00e9']]);
});

test('detection stays fast with the new link and email patterns', () => {
  const line = 'Ticket from jane.doe@example.com about order 12345, see https://example.com/docs/a-b and call 312-555-0148. ';
  const text = line.repeat(Math.ceil(1_000_000 / line.length));
  const t0 = Date.now();
  detectText(text, { R });
  expect(Date.now() - t0).toBeLessThan(8000);
});
