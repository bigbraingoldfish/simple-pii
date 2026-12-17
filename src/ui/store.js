// The tab's single state owner: rules, session, datasets, and the load pipeline.
import rulesJson from '../../fixtures/rules-v1.json';
import lexiconJson from '../../fixtures/lexicon-en.json';
import ticketsText from '../../fixtures/samples/support-tickets.csv';
import customersText from '../../fixtures/samples/customer-list.csv';
import emailText from '../../fixtures/samples/email-thread.txt';
import chatsText from '../../fixtures/samples/chat-transcripts.jsonl';

import { compileRules } from '../engine/rules.js';
import {
  loadDatasetAsync,
  resetDatasetIds,
  scanAsync,
  scanDataset,
  tableShape,
  decisionKey,
} from '../engine/scan.js';
import { parseCsv } from '../engine/csv.js';
import { headerGuess, normalizeHeader } from '../engine/columns.js';
import { fieldHeader } from '../engine/json.js';
import { lineEndingOf, encodeText } from '../engine/text.js';
import {
  createSession,
  assignPlaceholders,
  treatmentOf,
  reserveFrom,
  sourceEntries,
} from '../engine/treat.js';
import { restoreMapFromEntries } from '../engine/restore.js';
import {
  summarize,
  countsByType,
  canExport,
  cleanName,
  sha256Hex,
  buildReport,
  columnNameIsPersonal,
} from '../engine/report.js';
import { renderDataset } from '../engine/treat.js';
import { fmt } from './dom.js';

export const R = compileRules(rulesJson, lexiconJson);

const params = () => new URLSearchParams(location.search);
export const TEST_MODE = params().get('test') === '1';
export const NOW = params().get('now') || new Date().toISOString();
export const UNLOAD_GUARD = TEST_MODE ? params().get('unload') === '1' : true;

// Test-only: the next load throws inside loadBytesInto so the page's failure
// path can be exercised without a real corrupt file.
let seededScanFailure = false;

export function failNextScanOnce() {
  seededScanFailure = true;
}

const defaults = Object.fromEntries(R.catalog.map((c) => [c.type, c.default]));

const CHOICES_KEY = 'simple-pii:choices:v1';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validColumnMode(mode) {
  return mode === 'TEXT' || mode === 'SKIP' || R.byType.has(mode);
}

function readStoredChoices() {
  const empty = { treatments: {}, columns: {} };
  let raw;
  try {
    raw = localStorage.getItem(CHOICES_KEY);
  } catch {
    return empty;
  }
  if (!raw) return empty;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!isPlainObject(parsed)) return empty;

  const treatments = {};
  if (isPlainObject(parsed.treatments)) {
    for (const [type, value] of Object.entries(parsed.treatments)) {
      const cat = R.byType.get(type);
      if (cat && Array.isArray(cat.allowed) && cat.allowed.includes(value)) {
        treatments[type] = value;
      }
    }
  }

  const columns = {};
  if (isPlainObject(parsed.columns)) {
    for (const [key, value] of Object.entries(parsed.columns)) {
      if (typeof value === 'string' && validColumnMode(value)) columns[key] = value;
    }
  }

  return { treatments, columns };
}

export const state = {
  session: createSession(),
  treatments: { ...defaults },
  remember: true,
  chosenTreatments: {},
  savedColumns: {},
  datasets: [],
  activeId: null,
  decisions: {},
  ignored: new Set(),
  terms: [],
  modes: {},
  step: 'add',
  view: 'original',
  filterChanged: false,
  page: 1,
  headerOverride: {},
  restoreKeySaved: false,
};

// Re-apply the choices stored on this computer to the current state. Used at
// module init and whenever the session is reset without clearing saved data.
function applyStoredChoices() {
  const stored = readStoredChoices();
  state.chosenTreatments = { ...stored.treatments };
  state.savedColumns = { ...stored.columns };
  state.treatments = defaultTreatments();
  for (const [type, treatment] of Object.entries(stored.treatments)) {
    state.treatments[type] = treatment;
  }
}

// Apply the choices stored on this computer before the first render.
applyStoredChoices();

function persistChoices() {
  if (!state.remember) return;
  try {
    localStorage.setItem(
      CHOICES_KEY,
      JSON.stringify({
        treatments: { ...state.chosenTreatments },
        columns: { ...state.savedColumns },
      })
    );
  } catch {
    /* storage unavailable: choices still apply to this tab */
  }
}

export function setRemember(on) {
  state.remember = Boolean(on);
  return state.remember;
}

export function choicesSnapshot() {
  return {
    treatments: { ...state.chosenTreatments },
    columns: { ...state.savedColumns },
  };
}

export function markRestoreKeySaved() {
  state.restoreKeySaved = true;
}

export function defaultTreatments() {
  return { ...defaults };
}

export function datasetEntry(id) {
  return state.datasets.find((entry) => entry.ds.id === id) || null;
}

export function activeEntry() {
  return datasetEntry(state.activeId);
}

export function sourceEntriesForTab() {
  const raw = state.datasets.flatMap((entry) => sourceEntries(entry, state.treatments, R));
  const seen = new Set();
  const out = [];
  for (const [token, value] of raw) {
    const key = String(token) + '\u0000' + String(value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([token, value]);
  }
  return out;
}

export function sessionRestoreMap() {
  return restoreMapFromEntries(sourceEntriesForTab());
}

const KIND_BADGE = {
  csv: 'CSV',
  tsv: 'TSV',
  json: 'JSON',
  jsonl: 'JSON Lines',
  text: 'Text',
};

export function kindLabel(kind) {
  return KIND_BADGE[kind] || 'Text';
}

export const SAMPLES = {
  tickets: { name: 'support-tickets.csv', text: ticketsText },
  customers: { name: 'customer-list.csv', text: customersText },
  email: { name: 'email-thread.txt', text: emailText },
  chats: { name: 'chat-transcripts.jsonl', text: chatsText },
};

async function loadBytesInto(name, bytes, opts) {
  if (seededScanFailure) {
    seededScanFailure = false;
    throw Object.assign(new Error('Seeded scan failure'), { code: 'SCAN_FAILED' });
  }
  let loaded;
  try {
    loaded = await loadDatasetAsync(name, bytes, R, {
      forceKind: opts.forceKind,
      signal: opts.signal,
      tick: opts.tick,
    });
  } catch (err) {
    if (err && err.code === 'CANCELLED') return { cancelled: true };
    throw err;
  }
  if (loaded.error) return { error: loaded.error, text: loaded.text };
  const ds = loaded.dataset;
  // CORE-E9: literals already in the input must never be issued as placeholders.
  reserveFrom(state.session, ds.text, R);
  ds.sha256 = await sha256Hex(bytes);
  let scanned;
  try {
    scanned = await scanAsync(
      ds,
      {
        modes: state.modes[ds.id] || {},
        terms: state.terms,
        decisions: state.decisions,
        ignored: state.ignored,
      },
      R,
      { onProgress: opts.onProgress, signal: opts.signal }
    );
  } catch (err) {
    if (err && err.code === 'CANCELLED') return { cancelled: true };
    throw err;
  }
  assignPlaceholders(state.session, scanned.detections, R);
  const entry = {
    ds,
    detections: scanned.detections,
    columns: scanned.columns,
    nonEnglish: scanned.nonEnglish,
    savedColumnCount: 0,
  };
  applySavedColumns(entry);
  state.datasets.push(entry);
  state.activeId = ds.id;
  state.step = 'review';
  state.view = 'original';
  state.filterChanged = false;
  state.page = 1;
  return { entry };
}

// ---------- Review state and mutations ----------

export function setTreatment(type, treatment) {
  const entry = R.byType.get(type);
  if (!entry || !Array.isArray(entry.allowed) || !entry.allowed.includes(treatment)) {
    return treatmentOf(type, state.treatments, R);
  }
  state.treatments[type] = treatment;
  state.chosenTreatments[type] = treatment;
  persistChoices();
  return treatment;
}

export function canChooseTreatment(type, treatment) {
  const entry = R.byType.get(type);
  return Boolean(entry && Array.isArray(entry.allowed) && entry.allowed.includes(treatment));
}

export function modesFor(ds) {
  return state.modes[ds.id] || {};
}

export function rescanEntry(entry) {
  if (!entry) return null;
  const scanned = scanDataset(
    entry.ds,
    {
      modes: modesFor(entry.ds),
      terms: state.terms,
      decisions: state.decisions,
      ignored: state.ignored,
    },
    R
  );
  entry.detections = scanned.detections;
  entry.columns = scanned.columns;
  entry.nonEnglish = scanned.nonEnglish;
  assignPlaceholders(state.session, entry.detections, R);
  return entry;
}

export function decideOn(entry, detId, action) {
  if (!entry) return null;
  if (action !== 'apply' && action !== 'ignore') return null;
  const d = (entry.detections || []).find((x) => x.id === detId);
  if (!d) return null;
  state.decisions[decisionKey(d)] = action;
  rescanEntry(entry);
  return summaryOf(entry);
}

export function ignoreEverywhereOn(entry, detId) {
  if (!entry) return null;
  const d = (entry.detections || []).find((x) => x.id === detId);
  if (!d) return null;
  state.ignored.add(d.type + '\u0000' + d.norm);
  for (const e of state.datasets) rescanEntry(e);
  return summaryOf(entry);
}

function choiceKeyForColumn(entry, column) {
  const ds = entry.ds;
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    return normalizeHeader(fieldHeader(column.path == null ? '' : column.path));
  }
  return normalizeHeader(column.name == null ? '' : column.name);
}

export function setColumnMode(entry, key, mode) {
  if (!entry) return null;
  const ds = entry.ds;
  const isTable = ds.kind === 'csv' || ds.kind === 'tsv';
  const modeKey = isTable && /^\d+$/.test(String(key)) ? Number(key) : key;
  if (!state.modes[ds.id]) state.modes[ds.id] = {};
  if (mode === 'auto') delete state.modes[ds.id][modeKey];
  else state.modes[ds.id][modeKey] = mode;
  rescanEntry(entry);

  const column = (entry.columns || []).find((c) =>
    isTable ? c.index === modeKey : c.path === modeKey
  );
  if (column) {
    const k = choiceKeyForColumn(entry, column);
    const source = isTable ? column.name : column.path;
    if (columnNameIsPersonal(source, R)) {
      // A personal field name is never remembered or shared with a team file.
      if (Object.prototype.hasOwnProperty.call(state.savedColumns, k)) {
        delete state.savedColumns[k];
        persistChoices();
      }
    } else {
      if (mode === 'auto') delete state.savedColumns[k];
      else state.savedColumns[k] = mode;
      persistChoices();
    }
  }
  return summaryOf(entry);
}

export function applySavedColumns(entry) {
  if (!entry || !Array.isArray(entry.columns)) {
    if (entry) entry.savedColumnCount = 0;
    return 0;
  }
  const matches = [];
  for (const column of entry.columns) {
    const source = entry.ds.kind === 'json' || entry.ds.kind === 'jsonl'
      ? column.path
      : column.name;
    if (columnNameIsPersonal(source, R)) continue;
    const key = choiceKeyForColumn(entry, column);
    if (Object.prototype.hasOwnProperty.call(state.savedColumns, key)) {
      matches.push({ column, mode: state.savedColumns[key] });
    }
  }
  if (!matches.length) {
    entry.savedColumnCount = 0;
    return 0;
  }
  if (!state.modes[entry.ds.id]) state.modes[entry.ds.id] = {};
  for (const { column, mode } of matches) {
    state.modes[entry.ds.id][column.index ?? column.path] = mode;
  }
  rescanEntry(entry);
  entry.savedColumnCount = matches.length;
  return matches.length;
}

export function rulesFilePayload({ includeTerms = false } = {}) {
  const columns = {};
  for (const [key, value] of Object.entries(state.savedColumns)) {
    // Safety net: a normalized key can never carry a personal value, but drop
    // any entry that would (for example an email-shaped token).
    if (columnNameIsPersonal(key, R)) continue;
    columns[key] = value;
  }
  const payload = {
    format: 'simple-pii-team-rules',
    version: 1,
    treatments: { ...state.chosenTreatments },
    columns,
  };
  if (includeTerms) {
    payload.terms = state.terms.map((t) => ({ text: t.text, type: t.type }));
  }
  return payload;
}

export async function importRulesText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text == null ? '' : text));
  } catch {
    return { ok: false };
  }
  if (!isPlainObject(parsed)) return { ok: false };
  if (parsed.format !== 'simple-pii-team-rules' || parsed.version !== 1) {
    return { ok: false };
  }

  let treatments = 0;
  let columns = 0;
  let terms = 0;

  if (isPlainObject(parsed.treatments)) {
    for (const [type, value] of Object.entries(parsed.treatments)) {
      const cat = R.byType.get(type);
      if (!cat || !Array.isArray(cat.allowed) || !cat.allowed.includes(value)) continue;
      state.treatments[type] = value;
      state.chosenTreatments[type] = value;
      treatments += 1;
    }
  }

  if (isPlainObject(parsed.columns)) {
    for (const [key, value] of Object.entries(parsed.columns)) {
      if (typeof value !== 'string' || !validColumnMode(value)) continue;
      state.savedColumns[key] = value;
      columns += 1;
    }
  }

  if (Array.isArray(parsed.terms)) {
    for (const item of parsed.terms) {
      if (!item || typeof item !== 'object') continue;
      const trimmed = String(item.text == null ? '' : item.text).trim();
      if (!trimmed) continue;
      const type = R.byType.has(item.type) ? item.type : 'TERM';
      const lower = trimmed.toLowerCase();
      const existing = state.terms.find((t) => t.text.toLowerCase() === lower);
      if (existing) existing.type = type;
      else state.terms.push({ text: trimmed, type });
      terms += 1;
    }
  }

  for (const entry of state.datasets) {
    applySavedColumns(entry);
    rescanEntry(entry);
  }
  persistChoices();

  return { ok: true, treatments, columns, terms };
}

export function clearSavedData() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (String(key).startsWith('simple-pii:')) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable: nothing to clear */
  }
  state.treatments = defaultTreatments();
  state.chosenTreatments = {};
  state.savedColumns = {};
  state.remember = false;
  state.modes = {};
  for (const entry of state.datasets) {
    entry.savedColumnCount = 0;
    rescanEntry(entry);
  }
}

export function reparseTable(entry, { delimiter, header } = {}) {
  if (!entry) return null;
  const ds = entry.ds;
  const parsed = parseCsv(ds.text, delimiter || ds.delimiter || ',');
  if (parsed.error) return null;
  ds.rows = parsed.rows;
  if (delimiter) ds.delimiter = delimiter;
  ds.lineEnding = parsed.lineEnding || lineEndingOf(ds.text);
  ds.trailingNewline = parsed.trailingNewline;
  const kept = (ds.warnings || []).filter((w) => typeof w === 'string');
  ds.warnings = [...kept, ...parsed.warnings];
  if (header !== undefined) {
    ds.header = Boolean(header);
  } else if (state.headerOverride[ds.id] !== undefined) {
    ds.header = state.headerOverride[ds.id];
  } else {
    ds.header = headerGuess(parsed.rows, R);
  }
  rescanEntry(entry);
  return entry;
}

export function setHeaderOverride(entry, header) {
  if (!entry) return null;
  state.headerOverride[entry.ds.id] = Boolean(header);
  return reparseTable(entry, { header: Boolean(header) });
}

export function setDelimiter(entry, delimiter) {
  if (!entry) return null;
  return reparseTable(entry, { delimiter });
}

export async function loadBytes(name, bytes, opts = {}) {
  return loadBytesInto(name, bytes, opts);
}

export async function loadTextSource(name, text, opts = {}) {
  const bytes = new TextEncoder().encode(text == null ? '' : String(text));
  return loadBytesInto(name, bytes, opts);
}

export async function loadSample(key, opts = {}) {
  const sample = SAMPLES[key];
  if (!sample) throw new Error('Unknown sample: ' + key);
  return loadBytesInto(sample.name, new TextEncoder().encode(sample.text), opts);
}

export function describeDataset(entry) {
  if (!entry) return null;
  const ds = entry.ds;
  const out = { id: ds.id, name: ds.name, kind: ds.kind, rows: null, columns: null };
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const shape = tableShape(ds);
    out.rows = shape.rows.length;
    out.columns = shape.width;
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    out.rows = ds.records;
    out.columns = entry.columns.length;
  }
  return out;
}

export function shapeText(ds, entry) {
  if (!ds) return '';
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const shape = tableShape(ds);
    return fmt(shape.rows.length) + ' rows \u00b7 ' + fmt(shape.width) + ' columns';
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    return fmt(ds.records) + ' records \u00b7 ' + fmt(entry.columns.length) + ' fields';
  }
  return fmt(ds.text.length) + ' characters';
}

export function fileSizeText(ds) {
  if (!ds) return '';
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    return fmt(tableShape(ds).rows.length) + ' rows';
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    return fmt(ds.records) + ' records';
  }
  return fmt(ds.text.length) + ' characters';
}

export function formatSize(bytes) {
  return (Number(bytes) / 1048576).toFixed(1) + ' MB';
}

const LOAD_MESSAGES = {
  SPREADSHEET:
    "Simple PII can't read spreadsheet files yet. In Excel or Google Sheets, save the sheet as CSV (UTF-8), then add the CSV here.",
  DOCUMENT:
    "Simple PII can't read PDFs or documents yet. Copy the text and use Paste text instead.",
  IMAGE: "Simple PII only reads text. Images aren't checked for personal information.",
  MEDIA: "Simple PII only reads text. Audio and video files aren't checked.",
  ARCHIVE: "Simple PII can't open compressed files. Unzip it and add the files inside.",
  BINARY: "This file doesn't look like text, so Simple PII can't check it.",
  EMPTY: 'This file is empty.',
};

export function loadErrorMessage(error) {
  if (!error || !error.code) return "Simple PII couldn't read that file.";
  const code = error.code;
  if (code === 'TOO_LARGE') {
    return (
      'This file is ' +
      formatSize(error.bytes) +
      '. Simple PII handles files up to 25 MB. Split it into smaller files and add them one at a time.'
    );
  }
  if (code === 'UNCLOSED_QUOTE') {
    return (
      'This CSV has a quote mark that never closes (it starts on line ' +
      (error.line == null ? '?' : error.line) +
      '). Fix the file, or open it as plain text instead.'
    );
  }
  if (code === 'BAD_JSON') {
    return (
      'This file has a mistake on line ' +
      (error.line == null ? '?' : error.line) +
      ", so we can't read it as JSON. Open it as plain text instead?"
    );
  }
  return LOAD_MESSAGES[code] || "Simple PII couldn't read that file.";
}

export function warningMessages(warnings) {
  const out = [];
  for (const w of warnings || []) {
    const code = typeof w === 'string' ? w : w && w.code;
    if (code === 'NOT_UTF8') {
      out.push(
        "This file isn't UTF-8, so a few characters may look wrong. The cleaned file is saved as UTF-8."
      );
    } else if (code === 'RAGGED_ROW') {
      out.push(
        'Some rows have a different number of columns than the first row (first at row ' +
          w.row +
          '). They are kept as they are.'
      );
    } else if (code === 'TEXT_AFTER_QUOTE') {
      out.push(
        'Row ' +
          w.row +
          ' has text after a closing quote mark. It was read as part of the same value.'
      );
    }
  }
  return out;
}

export function summaryOf(entry) {
  if (!entry) return null;
  const counts = countsByType(entry.detections, state.treatments, R);
  const byType = {};
  for (const c of counts) byType[c.type] = c.detected;
  return {
    ...summarize(entry.detections, state.treatments, R),
    byType,
    nonEnglish: entry.nonEnglish,
  };
}

export function pendingCount(entry) {
  if (!entry) return 0;
  return entry.detections.filter((d) => d.status === 'pending').length;
}

export function mustDecideCount(entry) {
  if (!entry) return 0;
  return canExport(entry.detections, R).mustDecide;
}

// ---------- Terms, export gate, and cleaned output ----------

export function termsSnapshot() {
  return state.terms.map((t) => ({ text: t.text, type: t.type }));
}

export function addTerm(text, type = 'TERM') {
  const trimmed = String(text == null ? '' : text).trim();
  if (!trimmed) return termsSnapshot();
  const lower = trimmed.toLowerCase();
  const existing = state.terms.find((t) => t.text.toLowerCase() === lower);
  if (existing) existing.type = type;
  else state.terms.push({ text: trimmed, type });
  for (const e of state.datasets) rescanEntry(e);
  return termsSnapshot();
}

export function removeTerm(text) {
  const lower = String(text == null ? '' : text).trim().toLowerCase();
  if (!lower) return termsSnapshot();
  state.terms = state.terms.filter((t) => t.text.toLowerCase() !== lower);
  for (const e of state.datasets) rescanEntry(e);
  return termsSnapshot();
}

export function canExportActive() {
  return canExportFor(state.activeId);
}

export function canExportFor(id = state.activeId) {
  const e = datasetEntry(id);
  return e ? canExport(e.detections, R) : { ok: false, mustDecide: 0 };
}

async function exportEntry(entry) {
  const gate = entry ? canExport(entry.detections, R) : { ok: false, mustDecide: 0 };
  if (!gate.ok) {
    const n = gate.mustDecide || 0;
    const err = new Error(
      'Decide on ' + n + ' item' + (n === 1 ? '' : 's') + ' before exporting.'
    );
    err.code = 'EXPORT_BLOCKED';
    throw err;
  }
  const text = renderDataset(entry.ds, entry.detections, state.treatments, R);
  return {
    name: cleanName(entry.ds.name),
    text,
    bytes: encodeText(text, entry.ds.bom),
  };
}

export async function exportCleaned(target = state.activeId) {
  const entry = typeof target === 'string' ? datasetEntry(target) : target;
  return exportEntry(entry || null);
}

export async function buildReportFor(entry) {
  if (!entry) return null;
  const out = await exportEntry(entry);
  const outputSha = await sha256Hex(out.bytes);
  const inputSha = entry.ds.sha256 || (await sha256Hex(entry.ds.text));
  const report = buildReport({
    ds: entry.ds,
    detections: entry.detections,
    columns: entry.columns,
    treatments: state.treatments,
    nonEnglish: entry.nonEnglish,
    now: NOW,
    inputSha256: inputSha,
    output: { name: out.name, bytes: out.bytes.length, sha256: outputSha },
    restoreKeySaved: state.restoreKeySaved,
    termsCount: state.terms.length,
    version: '1.0.0',
    R,
  });
  return { report, text: out.text, bytes: out.bytes };
}

export function resetAll() {
  resetDatasetIds();
  state.session = createSession();
  state.datasets = [];
  state.activeId = null;
  state.decisions = {};
  state.ignored = new Set();
  state.terms = [];
  state.modes = {};
  state.step = 'add';
  state.view = 'original';
  state.filterChanged = false;
  state.page = 1;
  state.headerOverride = {};
  state.restoreKeySaved = false;
  // Saved settings survive a reset: re-apply the stored choices and leave the
  // person's remember-off choice alone.
  applyStoredChoices();
}
