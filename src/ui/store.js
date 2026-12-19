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
import { restoreMapFromEntries, replyMatches } from '../engine/restore.js';
import {
  summarize,
  countsByType,
  canExport,
  cleanName,
  baseName,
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
  return mode === 'TEXT' || mode === 'SKIP' || mode === 'OMIT' || R.byType.has(mode);
}

function readStoredChoices() {
  const empty = { remember: true, treatments: {}, columns: {} };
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

  const remember = parsed.remember !== false;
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

  return { remember, treatments, columns };
}

export const state = {
  session: createSession(),
  treatments: { ...defaults },
  remember: true,
  chosenTreatments: {},
  savedColumns: {},
  savedTreatmentTypes: new Set(),
  datasets: [],
  activeId: null,
  decisions: {},
  ignored: new Set(),
  terms: [],
  modes: {},
  step: 'add',
  doneFor: null,
  view: 'clean',
  filterChanged: false,
  typeFilter: null,
  page: 1,
  scrollToType: false,
  openRailIfNarrow: false,
  headerOverride: {},
  restoreKeySaved: false,
  restoreSources: [],
  selectedSourceId: null,
  nextKeySourceSeq: 1,
  focusSwitcher: false,
};

// Re-apply the choices stored on this computer to the current state. Used at
// module init and whenever the session is reset without clearing saved data.
function applyStoredChoices() {
  const stored = readStoredChoices();
  state.remember = stored.remember;
  state.chosenTreatments = { ...stored.treatments };
  state.savedColumns = { ...stored.columns };
  state.treatments = defaultTreatments();
  for (const [type, treatment] of Object.entries(stored.treatments)) {
    state.treatments[type] = treatment;
  }
  state.savedTreatmentTypes = new Set(Object.keys(stored.treatments));
}

export function isSavedTreatment(type) {
  return state.savedTreatmentTypes.has(type);
}

// Apply the choices stored on this computer before the first render.
applyStoredChoices();

export function persistChoices() {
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
  if (!state.remember) {
    try {
      localStorage.setItem(CHOICES_KEY, JSON.stringify({ remember: false }));
    } catch {
      /* storage unavailable: choices still apply to this tab */
    }
  } else {
    persistChoices();
  }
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

// ---------- CORE-E14: restore sources ----------

export function formatSourceTime(ms) {
  const d = new Date(ms);
  return (
    String(d.getHours()).padStart(2, '0') +
    ':' +
    String(d.getMinutes()).padStart(2, '0')
  );
}

export function formatSourceDate(iso) {
  const s = String(iso == null ? '' : iso);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatSourceTime(Date.now());
  return (
    String(d.getFullYear()) +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

function distinctTokenCount(entries) {
  return new Set((entries || []).map((e) => String(e[0]))).size;
}

function fileSourceFor(entry) {
  const entries = sourceEntries(entry, state.treatments, R).map((e) => [
    String(e[0]),
    String(e[1]),
  ]);
  return {
    id: 'file:' + entry.ds.id,
    kind: 'file',
    label: entry.ds.name + ', ' + formatSourceTime(entry.ds.loadedAt),
    time: formatSourceTime(entry.ds.loadedAt),
    count: distinctTokenCount(entries),
    entries,
    sourceName: entry.ds.name,
  };
}

export function fileSourceForEntry(entry) {
  if (!entry || !entry.ds) return null;
  const id = 'file:' + entry.ds.id;
  return state.restoreSources.find((s) => s.id === id) || null;
}

export function placeholderReminder(entry) {
  const source = fileSourceForEntry(entry) || (entry && entry.ds ? fileSourceFor(entry) : null);
  if (!source || !source.count || source.count === 0) return null;
  const count = source.count;
  const token = String(source.entries[0][0]);
  return {
    token,
    count,
    sentence:
      count === 1
        ? 'This tab remembers what ' + token + ' stands for, until you close it.'
        : 'This tab remembers what ' +
          token +
          ' stands for, and ' +
          (count - 1) +
          ' more, until you close it.',
  };
}

export function cleanedFileSources() {
  return state.restoreSources.filter((s) => s.kind === 'file');
}

export function tabFileEntries() {
  const out = [];
  const seen = new Set();
  for (const source of cleanedFileSources()) {
    for (const pair of source.entries || []) {
      const token = String(pair[0]);
      const value = String(pair[1]);
      const key = token + '\u0000' + value;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([token, value]);
    }
  }
  return out;
}

function distinctFileTokenCount() {
  return new Set(tabFileEntries().map((pair) => pair[0])).size;
}

// UI-E52: a synthetic source that restores placeholders from every cleaned
// file in the tab at once. Only exists when 2 or more files are cleaned.
export function allFileSource() {
  if (cleanedFileSources().length < 2) return null;
  return {
    id: 'all',
    kind: 'all',
    label: 'All files in this tab',
    sourceName: 'All files in this tab',
    time: null,
    date: null,
    count: distinctFileTokenCount(),
    entries: tabFileEntries(),
  };
}

export const JOIN_NOTE =
  'Joining files? Clean them together in one tab. Files cleaned in another tab or on another day get different numbers.';

export function savedPanelReminder(entry) {
  const files = cleanedFileSources();
  if (files.length >= 2 && tabFileEntries().length > 0) {
    const entries = tabFileEntries();
    const count = distinctFileTokenCount();
    const token = String(entries[0][0]);
    return {
      token,
      count,
      sentence:
        count === 1
          ? 'This tab remembers what ' + token + ' stands for, until you close it.'
          : 'This tab remembers what ' +
            token +
            ' stands for, and ' +
            (count - 1) +
            ' more across ' +
            files.length +
            ' files, until you close it.',
    };
  }
  return placeholderReminder(entry);
}

export function keyCoverageText() {
  const files = cleanedFileSources();
  if (files.length < 2) return null;
  const n = distinctFileTokenCount();
  const names = files.map((s) => s.sourceName).join(', ');
  return {
    f: files.length,
    n,
    text:
      'This key holds the real values for all ' +
      files.length +
      ' files cleaned in this tab: ' +
      names +
      ' (' +
      n +
      ' ' +
      (n === 1 ? 'placeholder' : 'placeholders') +
      ').',
  };
}

export function saveKeyNameFor(name) {
  return baseName(name).base + '-restore-key-' + formatSourceDate(NOW) + '.json';
}

export function saveKeyNameForFiles(f) {
  return (
    'simple-pii-restore-key-' + f + '-files-' + formatSourceDate(NOW) + '.json'
  );
}

export function captureFileSource(entry) {
  if (!entry || !entry.ds) return null;
  const source = fileSourceFor(entry);
  const existing = state.restoreSources.findIndex((s) => s.id === source.id);
  if (existing >= 0) {
    state.restoreSources[existing] = source;
    return source;
  }
  // File sources keep load order and stay in the file-kind block.
  let insertAt = -1;
  for (let i = 0; i < state.restoreSources.length; i += 1) {
    if (state.restoreSources[i].kind === 'file') insertAt = i;
  }
  state.restoreSources.splice(insertAt + 1, 0, source);
  return source;
}

export function syncFileSource(entry) {
  if (!entry || !entry.ds) return null;
  const id = 'file:' + entry.ds.id;
  const index = state.restoreSources.findIndex((s) => s.id === id);
  if (index < 0) return null;
  const source = fileSourceFor(entry);
  state.restoreSources[index] = source;
  return source;
}

export function addKeySource(name, entries, createdAt) {
  const pairs = (entries || []).map((e) => [String(e[0]), String(e[1])]);
  const id = 'key:' + state.nextKeySourceSeq++;
  const source = {
    id,
    kind: 'key',
    label: String(name) + ', ' + formatSourceDate(createdAt),
    date: formatSourceDate(createdAt),
    count: distinctTokenCount(pairs),
    entries: pairs,
    sourceName: String(name),
  };
  state.restoreSources.push(source);
  return id;
}

export function listSources() {
  return [allFileSource(), ...state.restoreSources].filter(Boolean).map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    time: s.time,
    date: s.date,
    sourceName: s.sourceName,
    count: s.count,
    selected: s.id === state.selectedSourceId,
  }));
}

export function selectSource(id) {
  if (id === 'all') {
    if (!allFileSource()) return false;
    state.selectedSourceId = 'all';
    return true;
  }
  if (!state.restoreSources.some((s) => s.id === id)) return false;
  state.selectedSourceId = id;
  return true;
}

export function selectedSource() {
  if (state.selectedSourceId === 'all') {
    const all = allFileSource();
    if (all) return all;
  }
  return state.restoreSources.find((s) => s.id === state.selectedSourceId) || null;
}

export function selectedRestoreMap() {
  const source = selectedSource();
  return source ? restoreMapFromEntries(source.entries) : new Map();
}

function firstValueForToken(source, token) {
  for (const pair of source.entries || []) {
    if (String(pair[0]) === token) return pair;
  }
  return null;
}

export function sourceCollisions(text) {
  const s = String(text == null ? '' : text);
  if (!s.trim()) return [];
  const seen = new Set();
  const tokens = [];
  for (const m of replyMatches(s, R)) {
    if (seen.has(m.token)) continue;
    seen.add(m.token);
    tokens.push(m.token);
  }
  const out = [];
  for (const token of tokens) {
    const definers = [];
    for (const source of state.restoreSources) {
      const pair = firstValueForToken(source, token);
      if (pair) definers.push({ label: source.label, value: pair[1] });
    }
    if (definers.length < 2) continue;
    const first = definers[0];
    const other = definers.find((d) => d.value !== first.value);
    if (other) out.push({ token, labels: [first.label, other.label] });
  }
  return out;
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

export const ENCODING_LABEL = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  'windows-1252': 'Windows-1252',
};

export const SAMPLES = {
  tickets: { name: 'support-tickets.csv', text: ticketsText },
  customers: { name: 'customer-list.csv', text: customersText },
  email: { name: 'email-thread.txt', text: emailText },
  chats: { name: 'chat-transcripts.jsonl', text: chatsText },
};

function uniqueDatasetName(name) {
  const taken = new Set(state.datasets.map((entry) => entry.ds.name));
  if (!taken.has(name)) return name;
  const { base, ext } = baseName(name);
  for (let n = 2; ; n += 1) {
    const candidate = base + ' (' + n + ').' + ext;
    if (!taken.has(candidate)) return candidate;
  }
}

async function loadBytesInto(name, bytes, opts) {
  clearUndo();
  if (seededScanFailure) {
    seededScanFailure = false;
    throw Object.assign(new Error('Seeded scan failure'), { code: 'SCAN_FAILED' });
  }
  const uniqueName = uniqueDatasetName(name);
  let loaded;
  try {
    loaded = await loadDatasetAsync(uniqueName, bytes, R, {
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
  ds.loadedAt = Date.now();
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
    byCell: scanned.byCell,
    changedRows: new Set(),
    savedColumnCount: 0,
  };
  entry.changedRows = updateChangedRows(entry);
  await applySavedColumns(entry, { signal: opts.signal, onProgress: opts.onProgress });
  state.datasets.push(entry);
  captureFileSource(entry);
  state.selectedSourceId = cleanedFileSources().length >= 2 ? 'all' : 'file:' + ds.id;
  state.activeId = ds.id;
  state.step = 'review';
  state.focusSwitcher = true;
  state.view = 'clean';
  state.filterChanged = false;
  state.typeFilter = null;
  state.page = 1;
  return { entry };
}

// ---------- Review state and mutations ----------

export function setTreatment(type, treatment, opts = {}) {
  const entry = R.byType.get(type);
  if (!entry || !Array.isArray(entry.allowed) || !entry.allowed.includes(treatment)) {
    return Promise.resolve(treatmentOf(type, state.treatments, R));
  }
  return runMutation(() => {
    state.treatments[type] = treatment;
    state.chosenTreatments[type] = treatment;
    state.savedTreatmentTypes.delete(type);
    persistChoices();
    return 'all';
  }, opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : treatmentOf(type, state.treatments, R)
  );
}

export function canChooseTreatment(type, treatment) {
  const entry = R.byType.get(type);
  return Boolean(entry && Array.isArray(entry.allowed) && entry.allowed.includes(treatment));
}

export function modesFor(ds) {
  return state.modes[ds.id] || {};
}

export function updateChangedRows(entry) {
  const set = new Set();
  if (!entry) return set;
  for (const d of entry.detections || []) {
    if (
      typeof d.row === 'number' &&
      d.status === 'applied' &&
      treatmentOf(d.type, state.treatments, R) !== 'keep'
    ) {
      set.add(d.row);
    }
  }
  return set;
}

async function rescanInto(entry, { signal, onProgress } = {}) {
  if (!entry) return null;
  const scanned = await scanAsync(
    entry.ds,
    {
      modes: modesFor(entry.ds),
      terms: state.terms,
      decisions: state.decisions,
      ignored: state.ignored,
    },
    R,
    { signal, onProgress }
  );
  entry.detections = scanned.detections;
  entry.columns = scanned.columns;
  entry.nonEnglish = scanned.nonEnglish;
  entry.byCell = scanned.byCell;
  assignPlaceholders(state.session, entry.detections, R);
  entry.changedRows = updateChangedRows(entry);
  syncFileSource(entry);
  return entry;
}

// ---------- Snapshot + single-flight update queue (CORE-E16) ----------

function copyModes(modes) {
  const out = {};
  for (const [id, map] of Object.entries(modes || {})) out[id] = { ...map };
  return out;
}

function copyStorage() {
  const storage = {};
  try {
    for (const key of Object.keys(localStorage)) {
      if (String(key).startsWith('simple-pii:')) storage[key] = localStorage.getItem(key);
    }
  } catch {
    /* storage unavailable */
  }
  return storage;
}

export function captureSnapshot() {
  const session = state.session;
  return {
    treatments: { ...state.treatments },
    chosenTreatments: { ...state.chosenTreatments },
    savedColumns: { ...state.savedColumns },
    savedTreatmentTypes: new Set(state.savedTreatmentTypes),
    remember: state.remember,
    modes: copyModes(state.modes),
    decisions: { ...state.decisions },
    ignored: new Set(state.ignored),
    terms: state.terms.map((t) => ({ ...t })),
    headerOverride: { ...state.headerOverride },
    restoreKeySaved: state.restoreKeySaved,
    selectedSourceId: state.selectedSourceId,
    restoreSources: state.restoreSources.map((s) => ({
      ...s,
      entries: Array.isArray(s.entries) ? s.entries.map((e) => [e[0], e[1]]) : s.entries,
    })),
    nextKeySourceSeq: state.nextKeySourceSeq,
    session: {
      byKey: new Map(session.byKey),
      byToken: new Map(session.byToken),
      counters: { ...session.counters },
      reserved: new Set(session.reserved),
    },
    datasets: state.datasets.slice(),
    entries: state.datasets.map((entry) => ({
      entry,
      detections: entry.detections,
      columns: entry.columns,
      nonEnglish: entry.nonEnglish,
      byCell: entry.byCell,
      changedRows: entry.changedRows,
      savedColumnCount: entry.savedColumnCount,
      structural: {
        rows: entry.ds.rows,
        header: entry.ds.header,
        delimiter: entry.ds.delimiter,
        lineEnding: entry.ds.lineEnding,
        trailingNewline: entry.ds.trailingNewline,
        warnings: Array.isArray(entry.ds.warnings) ? [...entry.ds.warnings] : entry.ds.warnings,
      },
    })),
    storage: copyStorage(),
  };
}

export function restoreSnapshot(snap) {
  if (!snap) return;
  state.treatments = { ...snap.treatments };
  state.chosenTreatments = { ...snap.chosenTreatments };
  state.savedColumns = { ...snap.savedColumns };
  state.savedTreatmentTypes = new Set(snap.savedTreatmentTypes || []);
  state.remember = snap.remember;
  state.modes = copyModes(snap.modes);
  state.decisions = { ...snap.decisions };
  state.ignored = new Set(snap.ignored);
  state.terms = snap.terms.map((t) => ({ ...t }));
  state.headerOverride = { ...snap.headerOverride };
  state.restoreKeySaved = snap.restoreKeySaved;
  state.selectedSourceId = snap.selectedSourceId;
  state.restoreSources = snap.restoreSources.map((s) => ({
    ...s,
    entries: Array.isArray(s.entries) ? s.entries.map((e) => [e[0], e[1]]) : s.entries,
  }));
  state.nextKeySourceSeq = snap.nextKeySourceSeq;
  state.session = {
    byKey: new Map(snap.session.byKey),
    byToken: new Map(snap.session.byToken),
    counters: { ...snap.session.counters },
    reserved: new Set(snap.session.reserved),
  };
  if (Array.isArray(snap.datasets)) state.datasets = snap.datasets.slice();
  for (const saved of snap.entries) {
    const entry = saved.entry;
    entry.detections = saved.detections;
    entry.columns = saved.columns;
    entry.nonEnglish = saved.nonEnglish;
    entry.byCell = saved.byCell;
    entry.changedRows = saved.changedRows;
    entry.savedColumnCount = saved.savedColumnCount;
    entry.ds.rows = saved.structural.rows;
    entry.ds.header = saved.structural.header;
    entry.ds.delimiter = saved.structural.delimiter;
    entry.ds.lineEnding = saved.structural.lineEnding;
    entry.ds.trailingNewline = saved.structural.trailingNewline;
    entry.ds.warnings = saved.structural.warnings;
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (
        String(key).startsWith('simple-pii:') &&
        !Object.prototype.hasOwnProperty.call(snap.storage, key)
      ) {
        localStorage.removeItem(key);
      }
    }
    for (const [key, value] of Object.entries(snap.storage)) {
      if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
    }
  } catch {
    /* storage unavailable */
  }
}

let updateChain = Promise.resolve();
let activeController = null;
let generation = 0;
let lastUndo = null;
let undoRefresh = null;

export function setUndo(apply, kind = 'other', entryId = null) {
  lastUndo = { kind, entryId, apply };
}

export function undoInfo() {
  return lastUndo ? { kind: lastUndo.kind, entryId: lastUndo.entryId } : null;
}

export function clearUndo() {
  lastUndo = null;
}

export function setUndoRefresh(fn) {
  undoRefresh = typeof fn === 'function' ? fn : null;
}

export async function undoLastChange() {
  if (!lastUndo) return false;
  const current = lastUndo;
  lastUndo = null;
  await current.apply();
  if (typeof undoRefresh === 'function') undoRefresh();
  return true;
}

export function whenIdle() {
  // Resolve after the mutation chain AND one macrotask, so callers waiting on
  // `whenIdle` also see the decision's post-update refresh/re-render (which the
  // awaiting handlers run in microtasks after the chain settles).
  return updateChain.then(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

export function updateBusy() {
  return activeController != null;
}

export function cancelUpdate() {
  if (activeController) activeController.abort();
}

export function runMutation(apply, { signal, onProgress, undoKind, undoEntry } = {}) {
  const myGeneration = generation;
  const job = updateChain.then(async () => {
    if (myGeneration !== generation) return { cancelled: true };
    const snap = captureSnapshot();
    const controller = new AbortController();
    activeController = controller;
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const result = apply();
      let targets;
      if (result === 'all') targets = state.datasets.slice();
      else if (Array.isArray(result)) targets = result.filter(Boolean);
      else if (result) targets = [result];
      else targets = [];
      for (let i = 0; i < targets.length; i += 1) {
        if (controller.signal.aborted) {
          throw Object.assign(new Error('Cancelled'), { code: 'CANCELLED' });
        }
        await rescanInto(targets[i], {
          signal: controller.signal,
          onProgress: (fraction) => {
            if (typeof onProgress === 'function') {
              onProgress((i + fraction) / targets.length);
            }
          },
        });
      }
      setUndo(() => restoreSnapshot(snap), undoKind || 'other', undoEntry || null);
      return { cancelled: false };
    } catch (err) {
      restoreSnapshot(snap);
      clearUndo();
      persistChoices();
      if (err && err.code === 'CANCELLED') return { cancelled: true };
      throw err;
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (activeController === controller) activeController = null;
    }
  });
  updateChain = job.then(
    () => undefined,
    () => undefined
  );
  return job;
}

export function decideOn(entry, detId, action, opts = {}) {
  if (!entry) return Promise.resolve(null);
  if (action !== 'apply' && action !== 'ignore') return Promise.resolve(null);
  const d = (entry.detections || []).find((x) => x.id === detId);
  if (!d) return Promise.resolve(null);
  const key = decisionKey(d);
  return runMutation(() => {
    state.decisions[key] = action;
    return entry;
  }, { ...opts, undoKind: opts.undoKind || 'decision', undoEntry: entry.ds.id }).then((res) =>
    res && res.cancelled ? { cancelled: true } : summaryOf(entry)
  );
}

export function ignoreEverywhereOn(entry, detId, opts = {}) {
  if (!entry) return Promise.resolve(null);
  const d = (entry.detections || []).find((x) => x.id === detId);
  if (!d) return Promise.resolve(null);
  const ignoredKey = d.type + '\u0000' + d.norm;
  return runMutation(() => {
    state.ignored.add(ignoredKey);
    return 'all';
  }, opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : summaryOf(entry)
  );
}

function choiceKeyForColumn(entry, column) {
  const ds = entry.ds;
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    return normalizeHeader(fieldHeader(column.path == null ? '' : column.path));
  }
  return normalizeHeader(column.name == null ? '' : column.name);
}

export function setColumnMode(entry, key, mode, opts = {}) {
  if (!entry) return Promise.resolve(null);
  const ds = entry.ds;
  const isTable = ds.kind === 'csv' || ds.kind === 'tsv';
  if (mode === 'OMIT' && !isTable) {
    return Promise.resolve({
      ok: false,
      error: {
        code: 'OMIT_UNSUPPORTED',
        message: 'Leave out of the download is only available for CSV and TSV files.',
      },
    });
  }
  const modeKey = isTable && /^\d+$/.test(String(key)) ? Number(key) : key;
  return runMutation(() => {
    if (!state.modes[ds.id]) state.modes[ds.id] = {};
    if (mode === 'auto') delete state.modes[ds.id][modeKey];
    else state.modes[ds.id][modeKey] = mode;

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
    return entry;
  }, opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : summaryOf(entry)
  );
}

function assignSavedModes(entry) {
  if (!entry || !Array.isArray(entry.columns)) return 0;
  const matches = [];
  for (const column of entry.columns) {
    const source = entry.ds.kind === 'json' || entry.ds.kind === 'jsonl'
      ? column.path
      : column.name;
    if (columnNameIsPersonal(source, R)) continue;
    const key = choiceKeyForColumn(entry, column);
    if (Object.prototype.hasOwnProperty.call(state.savedColumns, key)) {
      const savedMode = state.savedColumns[key];
      const isJson = entry.ds.kind === 'json' || entry.ds.kind === 'jsonl';
      if (isJson && savedMode === 'OMIT') continue;
      matches.push({ column, mode: savedMode });
    }
  }
  if (!matches.length) return 0;
  if (!state.modes[entry.ds.id]) state.modes[entry.ds.id] = {};
  for (const { column, mode } of matches) {
    state.modes[entry.ds.id][column.index ?? column.path] = mode;
  }
  return matches.length;
}

export async function applySavedColumns(entry, opts = {}) {
  if (!entry || !Array.isArray(entry.columns)) {
    if (entry) entry.savedColumnCount = 0;
    return 0;
  }
  const count = assignSavedModes(entry);
  if (!count) {
    entry.savedColumnCount = 0;
    return 0;
  }
  await rescanInto(entry, opts);
  entry.savedColumnCount = count;
  return count;
}

export function rulesFilePayload({ includeTerms = false, name = 'Team rules' } = {}) {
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
    name: String(name == null ? '' : name).trim() || 'Team rules',
    treatments: { ...state.chosenTreatments },
    columns,
  };
  if (includeTerms) {
    payload.terms = state.terms.map((t) => ({ text: t.text, type: t.type }));
  }
  return payload;
}

export function importRulesText(text, opts = {}) {
  let parsed;
  try {
    parsed = JSON.parse(String(text == null ? '' : text));
  } catch {
    return Promise.resolve({ ok: false });
  }
  if (!isPlainObject(parsed)) return Promise.resolve({ ok: false });
  if (parsed.format !== 'simple-pii-team-rules' || parsed.version !== 1) {
    return Promise.resolve({ ok: false });
  }

  const rulesName = String(parsed.name == null ? '' : parsed.name).trim() || 'Rules';
  let counts = { treatments: 0, columns: 0, terms: 0, name: rulesName };
  return runMutation(() => {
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
      entry.savedColumnCount = assignSavedModes(entry);
    }
    persistChoices();
    counts = { treatments, columns, terms, name: rulesName };
    return 'all';
  }, opts).then((res) =>
    res && res.cancelled
      ? { ok: false, cancelled: true }
      : { ok: true, ...counts, name: rulesName }
  );
}

export function clearSavedData(opts = {}) {
  return runMutation(() => {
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
    state.savedTreatmentTypes = new Set();
    state.remember = false;
    state.modes = {};
    for (const entry of state.datasets) {
      entry.savedColumnCount = 0;
    }
    return 'all';
  }, opts).then((res) => (res && res.cancelled ? { cancelled: true } : undefined));
}

function applyReparse(entry, { delimiter, header } = {}) {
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
  return entry;
}

export function reparseTable(entry, { delimiter, header, opts } = {}) {
  if (!entry) return Promise.resolve(null);
  return runMutation(() => applyReparse(entry, { delimiter, header }), opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : entry
  );
}

export function setHeaderOverride(entry, header, opts = {}) {
  if (!entry) return Promise.resolve(null);
  return runMutation(() => {
    state.headerOverride[entry.ds.id] = Boolean(header);
    return applyReparse(entry, { header: Boolean(header) });
  }, opts).then((res) => (res && res.cancelled ? { cancelled: true } : entry));
}

export function setDelimiter(entry, delimiter, opts = {}) {
  if (!entry) return Promise.resolve(null);
  return runMutation(() => applyReparse(entry, { delimiter }), opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : entry
  );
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

export function addTerm(text, type = 'TERM', opts = {}) {
  const trimmed = String(text == null ? '' : text).trim();
  if (!trimmed) return Promise.resolve(termsSnapshot());
  const lower = trimmed.toLowerCase();
  return runMutation(() => {
    const existing = state.terms.find((t) => t.text.toLowerCase() === lower);
    if (existing) existing.type = type;
    else state.terms.push({ text: trimmed, type });
    return 'all';
  }, opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : termsSnapshot()
  );
}

export function removeTerm(text, opts = {}) {
  const lower = String(text == null ? '' : text).trim().toLowerCase();
  if (!lower) return Promise.resolve(termsSnapshot());
  return runMutation(() => {
    state.terms = state.terms.filter((t) => t.text.toLowerCase() !== lower);
    return 'all';
  }, opts).then((res) =>
    res && res.cancelled ? { cancelled: true } : termsSnapshot()
  );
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
  const omit = (entry.columns || [])
    .filter((c) => c.mode === 'OMIT' && typeof c.index === 'number')
    .map((c) => c.index);
  const text = renderDataset(entry.ds, entry.detections, state.treatments, R, omit);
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

export function selectType(type) {
  state.typeFilter = type;
  state.page = 1;
  state.scrollToType = true;
  state.openRailIfNarrow = true;
  return type;
}

export function resetAll() {
  generation += 1;
  clearUndo();
  resetDatasetIds();
  state.session = createSession();
  state.datasets = [];
  state.activeId = null;
  state.decisions = {};
  state.ignored = new Set();
  state.terms = [];
  state.modes = {};
  state.step = 'add';
  state.doneFor = null;
  state.view = 'clean';
  state.filterChanged = false;
  state.typeFilter = null;
  state.page = 1;
  state.scrollToType = false;
  state.openRailIfNarrow = false;
  state.headerOverride = {};
  state.restoreKeySaved = false;
  state.restoreSources = [];
  state.selectedSourceId = null;
  state.nextKeySourceSeq = 1;
  state.focusSwitcher = false;
  // Saved settings survive a reset: re-apply the stored choices and leave the
  // person's remember-off choice alone.
  applyStoredChoices();
}
