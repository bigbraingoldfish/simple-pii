import {
  detectKind,
  decodeBytes,
  lineEndingOf,
} from './text.js';
import { detectDelimiter, parseCsv, parseCsvAsync } from './csv.js';
import { parseJsonLiterals, fieldHeader } from './json.js';
import { detectText, looksNonEnglish } from './detect.js';
import { classifyColumn, isEmptyValue, isPlaceHeader, headerGuess } from './columns.js';
import { normalizeValue } from './treat.js';
import { knownNameSets } from './names.js';

export const CHUNK_CHARS = 262144;
export const LANGUAGE_MIN_AVG_VALUE_CHARS = 40;

export function textChunks(text) {
  const s = text == null ? '' : String(text);
  const chunks = [];
  let start = 0;
  while (start < s.length) {
    if (s.length - start <= CHUNK_CHARS) {
      chunks.push({ start, end: s.length });
      break;
    }
    const target = start + CHUNK_CHARS;
    const nl = s.indexOf('\n', target);
    const end = nl < 0 ? s.length : nl + 1;
    chunks.push({ start, end });
    start = end;
  }
  return chunks;
}

export function decisionKey(d) {
  return [d.row ?? '', d.col ?? '', d.start, d.end, d.type].join(':');
}

export function cellKey(row, col) {
  return String(row) + '\u0000' + String(col);
}

export function buildCellIndex(detections) {
  const map = new Map();
  for (const d of detections || []) {
    if (d.row == null || d.col == null) continue;
    const key = cellKey(d.row, d.col);
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(d);
  }
  return map;
}

// Append without spreading an array into a call: spreading a large item list
// throws RangeError once a chunk or a row set produces more than ~65,000 args.
function pushAll(target, items) {
  for (let i = 0; i < items.length; i += 1) target.push(items[i]);
}

let datasetCounter = 0;

export function resetDatasetIds() {
  datasetCounter = 0;
}

// Shared dataset construction. Does NOT touch the load-order counter: callers
// assign the id, so a cancelled load never consumes a number.
function buildDataset(name, data, R, forced, parsedIn, decodedIn) {
  const kindInfo = forced ? { kind: 'text' } : detectKind(name, data);
  if (kindInfo.error) {
    return { error: { code: kindInfo.error, bytes: data.length } };
  }
  const decoded = decodedIn || decodeBytes(data);
  const text = decoded.text;
  if (text.trim().length === 0) {
    return { error: { code: 'EMPTY', bytes: data.length } };
  }
  const kind = kindInfo.kind;
  const base = {
    name,
    kind,
    bytes: data.length,
    encoding: decoded.encoding,
    bom: decoded.bom,
    warnings: [...decoded.warnings],
    text,
  };
  if (kind === 'csv' || kind === 'tsv') {
    const delimiter = kind === 'tsv' ? '\t' : detectDelimiter(text);
    const parsed = parsedIn || parseCsv(text, delimiter);
    if (parsed.error) {
      return {
        error: {
          code: 'UNCLOSED_QUOTE',
          line: parsed.error.line,
          bytes: data.length,
        },
        text,
      };
    }
    return {
      dataset: {
        ...base,
        rows: parsed.rows,
        delimiter,
        header: headerGuess(parsed.rows, R),
        lineEnding: parsed.lineEnding || lineEndingOf(text),
        trailingNewline: parsed.trailingNewline,
        warnings: [...base.warnings, ...parsed.warnings],
      },
    };
  }
  if (kind === 'json' || kind === 'jsonl') {
    const parsed = parseJsonLiterals(text, kind, { keys: true });
    if (parsed.error) {
      return {
        error: {
          code: 'BAD_JSON',
          line: parsed.error.line,
          column: parsed.error.column,
          message: parsed.error.message,
          bytes: data.length,
        },
        text,
      };
    }
    return {
      dataset: {
        ...base,
        literals: parsed.literals,
        keys: parsed.keys || [],
        records: parsed.records,
        lineEnding: lineEndingOf(text),
      },
    };
  }
  return {
    dataset: {
      ...base,
      lineEnding: lineEndingOf(text),
    },
  };
}

export function loadDataset(name, bytes, R, opts = {}) {
  const data = bytes || new Uint8Array(0);
  const forced = Boolean(opts && opts.forceKind === 'text');
  const built = buildDataset(name, data, R, forced, null, null);
  if (built.error) return built;
  datasetCounter += 1;
  return { dataset: { ...built.dataset, id: 'f' + datasetCounter } };
}

// The non-blocking loader used by the page: CSV and TSV parse in slices, other
// kinds share the synchronous path (their parsers are not resumable).
export async function loadDatasetAsync(
  name,
  bytes,
  R,
  { forceKind, signal, onProgress, timeBudgetMs = 8, tick } = {}
) {
  const data = bytes || new Uint8Array(0);
  const forced = forceKind === 'text';
  if (signal && signal.aborted) throw cancelled();
  const kindInfo = forced ? { kind: 'text' } : detectKind(name, data);
  if (kindInfo.error) {
    return { error: { code: kindInfo.error, bytes: data.length } };
  }
  if (kindInfo.kind !== 'csv' && kindInfo.kind !== 'tsv') {
    const built = buildDataset(name, data, R, forced, null, null);
    if (signal && signal.aborted) throw cancelled();
    if (built.error) return built;
    datasetCounter += 1;
    return { dataset: { ...built.dataset, id: 'f' + datasetCounter } };
  }
  const decoded = decodeBytes(data);
  if (decoded.text.trim().length === 0) {
    return { error: { code: 'EMPTY', bytes: data.length } };
  }
  const delimiter = kindInfo.kind === 'tsv' ? '\t' : detectDelimiter(decoded.text);
  const abortTick = async () => {
    await (tick ? tick() : new Promise((resolve) => setTimeout(resolve, 0)));
    if (signal && signal.aborted) throw cancelled();
  };
  const parsed = await parseCsvAsync(decoded.text, delimiter, {
    timeBudgetMs,
    tick: abortTick,
  });
  if (signal && signal.aborted) throw cancelled();
  const built = buildDataset(name, data, R, forced, parsed, decoded);
  if (built.error) return built;
  datasetCounter += 1;
  return { dataset: { ...built.dataset, id: 'f' + datasetCounter } };
}

export function tableShape(ds) {
  const all = Array.isArray(ds.rows) ? ds.rows : [];
  const rows = ds.header ? all.slice(1) : all;
  let width = 0;
  for (const row of all) {
    if (Array.isArray(row) && row.length > width) width = row.length;
  }
  const names = [];
  const headerRow = ds.header ? all[0] || [] : [];
  const seen = new Map();
  for (let i = 0; i < width; i += 1) {
    const rawCell = headerRow[i];
    const cell = rawCell == null ? '' : String(rawCell).trim();
    if (cell.length === 0) {
      names.push('Column ' + (i + 1));
      continue;
    }
    const key = cell.toLowerCase();
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    names.push(n === 1 ? cell : cell + ' (' + n + ')');
  }
  return { rows, width, names };
}

function tableSpecs(ds) {
  const { rows, width, names } = tableShape(ds);
  const specs = [];
  for (let i = 0; i < width; i += 1) {
    specs.push({
      key: i,
      index: i,
      name: names[i],
      header: ds.header ? names[i] : null,
    });
  }
  return { rows, specs };
}

function jsonSpecs(ds) {
  const literals = ds.literals || [];
  const byPath = new Map();
  const specs = [];
  for (const lit of literals) {
    if (!byPath.has(lit.path)) {
      byPath.set(lit.path, []);
      specs.push({
        key: lit.path,
        path: lit.path,
        name: lit.path || '(value)',
        header: lit.path ? fieldHeader(lit.path) : null,
      });
    }
    byPath.get(lit.path).push(String(lit.value));
  }
  return { literals, specs, byPath };
}

function columnEntry(spec, values, modes, R) {
  const auto = classifyColumn(spec.header, values, R);
  const override = Object.prototype.hasOwnProperty.call(modes, spec.key)
    ? modes[spec.key]
    : undefined;
  const entry = {
    name: spec.name,
    auto: auto.mode,
    mode: override !== undefined ? override : auto.mode,
    confidence: override !== undefined ? 'high' : auto.confidence,
    place: isPlaceHeader(spec.header, R),
  };
  if (spec.index !== undefined) return { index: spec.index, ...entry };
  return { path: spec.path, ...entry };
}

export function classify(ds, opts = {}, R) {
  const modes = opts.modes || {};
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const { rows, specs } = tableSpecs(ds);
    return specs.map((spec) =>
      columnEntry(
        spec,
        rows.map((r) => (r && r[spec.index] != null ? r[spec.index] : '')),
        modes,
        R
      )
    );
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const { specs, byPath } = jsonSpecs(ds);
    return specs.map((spec) => columnEntry(spec, byPath.get(spec.path) || [], modes, R));
  }
  return [];
}

function dataRowsOf(ds) {
  const all = Array.isArray(ds.rows) ? ds.rows : [];
  return ds.header ? all.slice(1) : all;
}

function typeLabel(R, type) {
  const entry = R && R.byType && R.byType.get(type);
  return entry ? entry.label : type;
}

// Widest row, computed once with an index loop: spreading the mapped row
// lengths into Math.max throws on large tables and would be recomputed per slice.
function widthOf(rows) {
  let width = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row && row.length > width) width = row.length;
  }
  return width;
}

function makeLabelMap(columns, R) {
  const map = new Map();
  for (const col of columns) {
    if (col.mode === 'TEXT' || col.mode === 'SKIP' || col.mode === 'OMIT') continue;
    const key = col.index !== undefined ? col.index : col.path;
    map.set(
      key,
      'everything in "' + col.name + '" looks like: ' + typeLabel(R, col.mode).toLowerCase()
    );
  }
  return map;
}

const defaultNow = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

function cancelled() {
  return Object.assign(new Error('Cancelled'), { code: 'CANCELLED' });
}

// Yields only after `timeBudgetMs` of work, so a scan never holds the main
// thread longer than one budget slice.
function makeClock(tick, timeBudgetMs = 8, now = defaultNow, signal = null) {
  let last = now();
  const tickOnce = () =>
    tick ? Promise.resolve().then(tick) : new Promise((resolve) => setTimeout(resolve, 0));
  return {
    async maybeYield(force = false) {
      if (!force && now() - last < timeBudgetMs) return;
      await tickOnce();
      last = now();
      if (signal && signal.aborted) throw cancelled();
    },
  };
}

function scanCellText(col, value, rowNo, colKey, R, ctx) {
  const hits = [];
  for (const d of detectText(value, {
    R,
    knownNames: ctx.knownNames,
    knownSets: ctx.knownSets,
    terms: ctx.terms,
    names: !col.place,
  })) {
    hits.push(rowNo === undefined ? { ...d, col: colKey } : { ...d, row: rowNo, col: colKey });
  }
  return hits;
}

function scanRowsRange(ds, columns, knownNames, knownSets, terms, dataRows, from, to, R) {
  const hits = [];
  const byIndex = new Map(columns.map((c) => [c.index, c]));
  const labels = makeLabelMap(columns, R);
  const width = widthOf(dataRows);
  const ctx = { knownNames, knownSets, terms };
  for (let i = from; i < to && i < dataRows.length; i += 1) {
    scanRowInto(hits, byIndex, labels, width, dataRows[i] || [], i + 1, R, ctx);
  }
  return hits;
}

function scanRowInto(hits, byIndex, labels, width, row, rowNo, R, ctx) {
  for (let c = 0; c < width; c += 1) {
    const col = byIndex.get(c);
    if (!col) continue;
    const cell = row[c];
    if (cell == null) continue;
    if (col.mode === 'SKIP' || col.mode === 'OMIT') continue;
    if (isEmptyValue(cell, R)) continue;
    if (col.mode === 'TEXT') {
      pushAll(hits, scanCellText(col, cell, rowNo, c, R, ctx));
    } else {
      const trimmed = String(cell).trim();
      if (trimmed.length === 0) continue;
      const start = String(cell).length - String(cell).trimStart().length;
      hits.push({
        type: col.mode,
        start,
        end: start + trimmed.length,
        value: trimmed,
        confidence: col.confidence,
        method: 'column',
        label: labels.get(c),
        row: rowNo,
        col: c,
      });
    }
  }
}

function scanKeyInto(hits, keys, i, R) {
  const key = keys[i];
  if (!key || key.value == null) return;
  const text = String(key.value);
  if (text.trim().length === 0) return;
  for (const d of detectText(text, { R, names: false, terms: [] })) {
    hits.push({ ...d, row: key.record, col: i, key: true, keyIndex: i });
  }
}

function scanLiteralsRange(ds, columns, knownNames, knownSets, terms, literals, from, to, R) {
  const hits = [];
  const byPath = new Map(columns.map((c) => [c.path, c]));
  const labels = makeLabelMap(columns, R);
  const ctx = { knownNames, knownSets, terms };
  for (let i = from; i < to && i < literals.length; i += 1) {
    scanLiteralInto(hits, byPath, labels, literals[i], i, R, ctx);
  }
  return hits;
}

function scanLiteralInto(hits, byPath, labels, lit, i, R, ctx) {
  const col = byPath.get(lit.path);
  if (!col) return;
  if (col.mode === 'SKIP' || col.mode === 'OMIT') return;
  if (col.mode === 'TEXT') {
    if (lit.kind !== 'string') return;
    for (const d of detectText(String(lit.value), {
      R,
      knownNames: ctx.knownNames,
      knownSets: ctx.knownSets,
      terms: ctx.terms,
      names: !col.place,
    })) {
      hits.push({ ...d, row: lit.record, col: lit.path, lit: i });
    }
  } else {
    const str = String(lit.value);
    const trimmed = str.trim();
    if (trimmed.length === 0) return;
    const start = str.length - str.trimStart().length;
    hits.push({
      type: col.mode,
      start,
      end: start + trimmed.length,
      value: trimmed,
      confidence: col.confidence,
      method: 'column',
      label: labels.get(lit.path),
      row: lit.record,
      col: lit.path,
      lit: i,
    });
  }
}

function contextStart(text, start) {
  let p = start;
  for (let k = 0; k < 2; k += 1) {
    const idx = text.lastIndexOf('\n', p - 1);
    if (idx < 0) return 0;
    p = idx;
  }
  return p;
}

function scanTextChunk(ds, knownNames, knownSets, terms, chunk, R) {
  const hits = [];
  const text = ds.text;
  const ctxStart = contextStart(text, chunk.start);
  const ctxEnd = Math.min(text.length, chunk.end + 4096);
  const slice = text.slice(ctxStart, ctxEnd);
  for (const d of detectText(slice, { R, knownNames, knownSets, terms })) {
    const start = d.start + ctxStart;
    const end = d.end + ctxStart;
    if (start >= chunk.start && start < chunk.end) {
      hits.push({ ...d, start, end });
    }
  }
  return hits;
}

function averageValueLength(values) {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    const s = String(v).trim();
    if (s.length === 0) continue;
    sum += s.length;
    count += 1;
  }
  return count === 0 ? 0 : sum / count;
}

function collectNonEnglish(ds, columns, R) {
  if (ds.kind !== 'csv' && ds.kind !== 'tsv' && ds.kind !== 'json' && ds.kind !== 'jsonl') {
    return looksNonEnglish(ds.text, R);
  }
  const limit = (R && R.language && R.language.sampleChars) || 20000;
  const parts = [];
  let length = 0;
  const push = (v) => {
    if (length >= limit) return;
    const s = String(v).trim();
    if (s.length === 0) return;
    parts.push(s);
    length += s.length + 1;
  };
  const qualifying = [];
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    const textCols = columns
      .filter((c) => c.mode === 'TEXT')
      .sort((a, b) => a.index - b.index);
    for (const col of textCols) {
      const values = [];
      for (const row of dataRows) {
        const cell = row ? row[col.index] : null;
        if (cell == null) continue;
        const s = String(cell).trim();
        if (s.length > 0) values.push(s);
      }
      if (values.length > 0 && averageValueLength(values) > LANGUAGE_MIN_AVG_VALUE_CHARS) {
        qualifying.push(values);
      }
    }
  } else {
    const textCols = columns.filter((c) => c.mode === 'TEXT');
    for (const col of textCols) {
      const values = [];
      for (const lit of ds.literals || []) {
        if (lit.kind !== 'string' || lit.path !== col.path) continue;
        const s = String(lit.value).trim();
        if (s.length > 0) values.push(s);
      }
      if (values.length > 0 && averageValueLength(values) > LANGUAGE_MIN_AVG_VALUE_CHARS) {
        qualifying.push(values);
      }
    }
  }
  if (qualifying.length === 0) return false;
  for (const values of qualifying) {
    for (const v of values) push(v);
  }
  return looksNonEnglish(parts.join(' '), R);
}

function makeNameCollector() {
  const names = [];
  const seen = new Set();
  const add = (v) => {
    const s = String(v).trim();
    if (s.length === 0 || seen.has(s)) return;
    seen.add(s);
    names.push(s);
  };
  return { names, add };
}

export function knownNamesOf(ds, columns) {
  const { names, add } = makeNameCollector();
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    for (const col of columns) {
      if (col.mode !== 'NAME') continue;
      for (const row of dataRows) {
        if (!row) continue;
        const cell = row[col.index];
        if (cell != null) add(cell);
      }
    }
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    for (const col of columns) {
      if (col.mode !== 'NAME') continue;
      for (const lit of ds.literals || []) {
        if (lit.path === col.path) add(lit.value);
      }
    }
  }
  return names;
}

export async function knownNamesAsync(
  ds,
  columns,
  { timeBudgetMs = 8, tick, signal } = {}
) {
  const { names, add } = makeNameCollector();
  const clock = makeClock(tick, timeBudgetMs, defaultNow, signal);
  const nameColumns = columns.filter((c) => c.mode === 'NAME');
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    for (const col of nameColumns) {
      for (let i = 0; i < dataRows.length; i += 2000) {
        const end = Math.min(i + 2000, dataRows.length);
        for (let r = i; r < end; r += 1) {
          const row = dataRows[r];
          if (!row) continue;
          const cell = row[col.index];
          if (cell != null) add(cell);
        }
        await clock.maybeYield();
      }
    }
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    for (const col of nameColumns) {
      for (let i = 0; i < literals.length; i += 2000) {
        const end = Math.min(i + 2000, literals.length);
        for (let l = i; l < end; l += 1) {
          const lit = literals[l];
          if (lit.path === col.path) add(lit.value);
        }
        await clock.maybeYield();
      }
    }
  }
  await clock.maybeYield(true);
  return names;
}

// Same output as classify(), but every 2 000 rows it gives the page control.
export async function classifyAsync(
  ds,
  opts = {},
  R,
  { timeBudgetMs = 8, tick, signal } = {}
) {
  const modes = opts.modes || {};
  const clock = makeClock(tick, timeBudgetMs, defaultNow, signal);
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const { rows, specs } = tableSpecs(ds);
    const out = [];
    const sampleSize = (R && R.columns && R.columns.sampleSize) || 200;
    for (const spec of specs) {
      // Only the first `sampleSize` non-empty values are ever read by
      // classifyColumn, so a 200,000-row table must not build a full-length
      // array per column.
      const values = [];
      let kept = 0;
      for (let r = 0; r < rows.length; r += 1) {
        if (kept < sampleSize) {
          const row = rows[r];
          const value = row && row[spec.index] != null ? row[spec.index] : '';
          values.push(value);
          if (!isEmptyValue(String(value).trim())) kept += 1;
        }
        if ((r & 2047) === 2047) await clock.maybeYield();
      }
      out.push(columnEntry(spec, values, modes, R));
      await clock.maybeYield(true);
    }
    return out;
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const { specs, byPath } = jsonSpecs(ds);
    const out = [];
    for (const spec of specs) {
      const values = byPath.get(spec.path) || [];
      await clock.maybeYield(true);
      out.push(columnEntry(spec, values, modes, R));
    }
    return out;
  }
  return [];
}

function finalizeDetections(detections, opts, R) {
  const decisions = opts.decisions || {};
  const ignored = opts.ignored;
  const isIgnored = (key) => {
    if (!ignored) return false;
    if (typeof ignored.has === 'function') return ignored.has(key);
    if (Array.isArray(ignored)) return ignored.includes(key);
    return false;
  };
  for (let i = 0; i < detections.length; i += 1) {
    const d = detections[i];
    d.id = 'd' + (i + 1);
    d.norm = normalizeValue(d.type, d.value, R);
    d.status = d.confidence === 'low' ? 'pending' : 'applied';
    const dec = decisions[decisionKey(d)];
    if (dec === 'apply') d.status = 'applied';
    else if (dec === 'ignore') d.status = 'ignored';
    if (isIgnored(d.type + '\u0000' + d.norm)) d.status = 'ignored';
  }
  return detections;
}

export function scanDataset(ds, opts = {}, R) {
  const columns = classify(ds, opts, R);
  const knownNames = knownNamesOf(ds, columns);
  const knownSets = knownNameSets(knownNames, R && R.names ? R.names.minPartLength ?? 3 : 3);
  const terms = opts.terms || [];
  let detections = [];
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    detections = scanRowsRange(
      ds,
      columns,
      knownNames,
      knownSets,
      terms,
      dataRows,
      0,
      dataRows.length,
      R
    );
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    detections = scanLiteralsRange(
      ds,
      columns,
      knownNames,
      knownSets,
      terms,
      literals,
      0,
      literals.length,
      R
    );
    const keys = ds.keys || [];
    for (let i = 0; i < keys.length; i += 1) scanKeyInto(detections, keys, i, R);
  } else {
    for (const chunk of textChunks(ds.text)) {
      pushAll(detections, scanTextChunk(ds, knownNames, knownSets, terms, chunk, R));
    }
  }
  finalizeDetections(detections, opts, R);
  const byCell = buildCellIndex(detections);
  return {
    detections,
    columns,
    nonEnglish: collectNonEnglish(ds, columns, R),
    byCell,
  };
}

export async function scanAsync(
  ds,
  opts = {},
  R,
  {
    onProgress,
    signal,
    sliceRows = 500,
    sliceLiterals = 2000,
    timeBudgetMs = 8,
    tick,
  } = {}
) {
  if (signal && signal.aborted) throw cancelled();
  const clock = makeClock(tick, timeBudgetMs, defaultNow, signal);
  const emit = (fraction, force = false) => {
    if (!onProgress) return;
    if (!force && defaultNow() - lastAt < 100) return;
    lastAt = defaultNow();
    lastEmit = Math.max(lastEmit, Math.min(1, fraction));
    onProgress(lastEmit);
  };
  let lastAt = -Infinity;
  let lastEmit = 0;
  emit(0, true);

  // Classification and known names are the parts that used to grow with the
  // square of the rows; they now yield too and own 0 -> 0.15 of the bar.
  const columns = await classifyAsync(ds, opts, R, { timeBudgetMs, tick, signal });
  emit(0.10, true);
  const knownNames = await knownNamesAsync(ds, columns, { timeBudgetMs, tick, signal });
  emit(0.15, true);

  const knownSets = knownNameSets(knownNames, R && R.names ? R.names.minPartLength ?? 3 : 3);
  const terms = opts.terms || [];
  const detections = [];
  const progress = (done, total) => emit(0.15 + 0.85 * (total === 0 ? 1 : done / total));

  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    const byIndex = new Map(columns.map((c) => [c.index, c]));
    const labels = makeLabelMap(columns, R);
    const width = widthOf(dataRows);
    const ctx = { knownNames, knownSets, terms };
    const total = dataRows.length;
    for (let i = 0; i < total; i += 1) {
      scanRowInto(detections, byIndex, labels, width, dataRows[i] || [], i + 1, R, ctx);
      await clock.maybeYield(sliceRows > 0 && (i + 1) % sliceRows === 0);
      progress(i + 1, total);
    }
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    const byPath = new Map(columns.map((c) => [c.path, c]));
    const labels = makeLabelMap(columns, R);
    const ctx = { knownNames, knownSets, terms };
    const total = literals.length;
    for (let i = 0; i < total; i += 1) {
      scanLiteralInto(detections, byPath, labels, literals[i], i, R, ctx);
      await clock.maybeYield(sliceLiterals > 0 && (i + 1) % sliceLiterals === 0);
      progress(i + 1, total);
    }
    const keys = ds.keys || [];
    for (let i = 0; i < keys.length; i += 1) {
      scanKeyInto(detections, keys, i, R);
      await clock.maybeYield((i + 1) % 2000 === 0);
    }
  } else {
    const chunks = textChunks(ds.text);
    for (let i = 0; i < chunks.length; i += 1) {
      pushAll(detections, scanTextChunk(ds, knownNames, knownSets, terms, chunks[i], R));
      await clock.maybeYield(true);
      progress(i + 1, chunks.length);
    }
  }

  emit(1, true);
  finalizeDetections(detections, opts, R);
  const byCell = buildCellIndex(detections);
  return {
    detections,
    columns,
    nonEnglish: collectNonEnglish(ds, columns, R),
    byCell,
  };
}
