import {
  detectKind,
  decodeBytes,
  lineEndingOf,
} from './text.js';
import { detectDelimiter, parseCsv } from './csv.js';
import { parseJsonLiterals, fieldHeader } from './json.js';
import { detectText, looksNonEnglish } from './detect.js';
import { classifyColumn, isEmptyValue, guessHeader as guessHeaderImpl } from './columns.js';

export const CHUNK_CHARS = 262144;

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

function normalizeScanValue(type, value, R) {
  const entry = R && R.byType && R.byType.get(type);
  const method = entry ? entry.normalize : 'exact';
  const v = value == null ? '' : String(value);
  switch (method) {
    case 'exact':
      return v.trim();
    case 'lower':
      return v.trim().toLowerCase();
    case 'digits':
      return (v.match(/\d/g) || []).join('');
    case 'alnum':
      return v
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
    case 'phone': {
      let d = (v.match(/\d/g) || []).join('');
      if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
      else if (d.length === 12 && d.startsWith('44')) d = '0' + d.slice(2);
      return d;
    }
    case 'name':
      return v
        .toLowerCase()
        .replace(/\u2019/g, "'")
        .replace(/\./g, '')
        .replace(/\s+/g, ' ')
        .trim();
    case 'address':
      return v
        .toLowerCase()
        .replace(/[.,]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    case 'postcode':
      return v.toUpperCase().replace(/\s+/g, '');
    default:
      return v.trim();
  }
}

let datasetCounter = 0;

export function loadDataset(name, bytes, R) {
  const data = bytes || new Uint8Array(0);
  const kindInfo = detectKind(name, data);
  if (kindInfo.error) {
    return { error: { code: kindInfo.error, bytes: data.length } };
  }
  const decoded = decodeBytes(data);
  const text = decoded.text;
  if (text.trim().length === 0) {
    return { error: { code: 'EMPTY', bytes: data.length } };
  }
  const kind = kindInfo.kind;
  const base = {
    id: 'f' + (datasetCounter + 1),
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
    const parsed = parseCsv(text, delimiter);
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
    datasetCounter += 1;
    return {
      dataset: {
        ...base,
        id: 'f' + datasetCounter,
        rows: parsed.rows,
        delimiter,
        header: guessHeaderImpl(parsed.rows, R),
        lineEnding: parsed.lineEnding || lineEndingOf(text),
        trailingNewline: parsed.trailingNewline,
        warnings: [...base.warnings, ...parsed.warnings],
      },
    };
  }
  if (kind === 'json' || kind === 'jsonl') {
    const parsed = parseJsonLiterals(text, kind);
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
    datasetCounter += 1;
    return {
      dataset: {
        ...base,
        id: 'f' + datasetCounter,
        literals: parsed.literals,
        records: parsed.records,
        lineEnding: lineEndingOf(text),
      },
    };
  }
  datasetCounter += 1;
  return {
    dataset: {
      ...base,
      id: 'f' + datasetCounter,
      lineEnding: lineEndingOf(text),
    },
  };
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
  for (let i = 0; i < width; i += 1) {
    const cell = headerRow[i] == null ? '' : String(headerRow[i]).trim();
    names.push(cell.length > 0 ? cell : 'Column ' + (i + 1));
  }
  return { rows, width, names };
}

export function classify(ds, opts = {}, R) {
  const modes = opts.modes || {};
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const { rows, width, names } = tableShape(ds);
    const out = [];
    for (let i = 0; i < width; i += 1) {
      const values = rows.map((r) => (r && r[i] != null ? r[i] : ''));
      const header = ds.header ? names[i] : null;
      const auto = classifyColumn(header, values, R);
      const override =
        Object.prototype.hasOwnProperty.call(modes, i) ? modes[i] : undefined;
      out.push({
        index: i,
        name: names[i],
        auto: auto.mode,
        mode: override !== undefined ? override : auto.mode,
        confidence: override !== undefined ? 'high' : auto.confidence,
      });
    }
    return out;
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    const paths = [];
    const byPath = new Map();
    for (const lit of literals) {
      if (!byPath.has(lit.path)) {
        byPath.set(lit.path, []);
        paths.push(lit.path);
      }
      byPath.get(lit.path).push(String(lit.value));
    }
    const out = [];
    for (const path of paths) {
      const values = byPath.get(path);
      const header = path ? fieldHeader(path) : null;
      const auto = classifyColumn(header, values, R);
      const override = Object.prototype.hasOwnProperty.call(modes, path)
        ? modes[path]
        : undefined;
      out.push({
        path,
        name: path || '(value)',
        auto: auto.mode,
        mode: override !== undefined ? override : auto.mode,
        confidence: override !== undefined ? 'high' : auto.confidence,
      });
    }
    return out;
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

function scanRowsRange(ds, columns, knownNames, terms, dataRows, from, to, R) {
  const hits = [];
  const byIndex = new Map(columns.map((c) => [c.index, c]));
  const width = Math.max(...dataRows.map((r) => (r ? r.length : 0)), 0);
  for (let i = from; i < to && i < dataRows.length; i += 1) {
    const row = dataRows[i] || [];
    const rowNo = i + 1;
    for (let c = 0; c < width; c += 1) {
      const col = byIndex.get(c);
      if (!col) continue;
      const cell = row[c];
      if (cell == null) continue;
      if (col.mode === 'SKIP') continue;
      if (isEmptyValue(cell, R)) continue;
      if (col.mode === 'TEXT') {
        for (const d of detectText(cell, { R, knownNames, terms })) {
          hits.push({ ...d, row: rowNo, col: c });
        }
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
          label: 'everything in "' + col.name + '" looks like: ' + typeLabel(R, col.mode).toLowerCase(),
          row: rowNo,
          col: c,
        });
      }
    }
  }
  return hits;
}

function scanLiteralsRange(ds, columns, knownNames, terms, literals, from, to, R) {
  const hits = [];
  const byPath = new Map(columns.map((c) => [c.path, c]));
  for (let i = from; i < to && i < literals.length; i += 1) {
    const lit = literals[i];
    const col = byPath.get(lit.path);
    if (!col) continue;
    if (col.mode === 'SKIP') continue;
    if (col.mode === 'TEXT') {
      if (lit.kind !== 'string') continue;
      for (const d of detectText(String(lit.value), { R, knownNames, terms })) {
        hits.push({ ...d, row: lit.record, col: lit.path, lit: i });
      }
    } else {
      const str = String(lit.value);
      const trimmed = str.trim();
      if (trimmed.length === 0) continue;
      const start = str.length - str.trimStart().length;
      hits.push({
        type: col.mode,
        start,
        end: start + trimmed.length,
        value: trimmed,
        confidence: col.confidence,
        method: 'column',
        label: 'everything in "' + col.name + '" looks like: ' + typeLabel(R, col.mode).toLowerCase(),
        row: lit.record,
        col: lit.path,
        lit: i,
      });
    }
  }
  return hits;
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

function scanTextChunk(ds, knownNames, terms, chunk, R) {
  const hits = [];
  const text = ds.text;
  const ctxStart = contextStart(text, chunk.start);
  const ctxEnd = Math.min(text.length, chunk.end + 4096);
  const slice = text.slice(ctxStart, ctxEnd);
  for (const d of detectText(slice, { R, knownNames, terms })) {
    const start = d.start + ctxStart;
    const end = d.end + ctxStart;
    if (start >= chunk.start && start < chunk.end) {
      hits.push({ ...d, start, end });
    }
  }
  return hits;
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
    const s = String(v);
    parts.push(s);
    length += s.length + 1;
  };
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    const byIndex = new Map(columns.map((c) => [c.index, c]));
    const width = Math.max(...dataRows.map((r) => (r ? r.length : 0)), 0);
    for (const row of dataRows) {
      for (let c = 0; c < width; c += 1) {
        const col = byIndex.get(c);
        if (!col || col.mode !== 'TEXT') continue;
        const cell = row ? row[c] : null;
        if (cell == null) continue;
        push(cell);
      }
    }
  } else {
    const byPath = new Map(columns.map((c) => [c.path, c]));
    for (const lit of ds.literals || []) {
      const col = byPath.get(lit.path);
      if (!col || col.mode !== 'TEXT' || lit.kind !== 'string') continue;
      push(lit.value);
    }
  }
  return looksNonEnglish(parts.join('\n'), R);
}

function knownNamesOf(ds, columns) {
  const names = [];
  const seen = new Set();
  const add = (v) => {
    const s = String(v).trim();
    if (s.length === 0 || seen.has(s)) return;
    seen.add(s);
    names.push(s);
  };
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
    d.norm = normalizeScanValue(d.type, d.value, R);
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
  const terms = opts.terms || [];
  let detections = [];
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    detections = scanRowsRange(ds, columns, knownNames, terms, dataRows, 0, dataRows.length, R);
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    detections = scanLiteralsRange(ds, columns, knownNames, terms, literals, 0, literals.length, R);
  } else {
    for (const chunk of textChunks(ds.text)) {
      detections.push(...scanTextChunk(ds, knownNames, terms, chunk, R));
    }
  }
  finalizeDetections(detections, opts, R);
  return {
    detections,
    columns,
    nonEnglish: collectNonEnglish(ds, columns, R),
  };
}

export async function scanAsync(
  ds,
  opts = {},
  R,
  { onProgress, signal, sliceRows = 500, sliceLiterals = 2000 } = {}
) {
  const columns = classify(ds, opts, R);
  const knownNames = knownNamesOf(ds, columns);
  const terms = opts.terms || [];
  const detections = [];

  const ranges = [];
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const dataRows = dataRowsOf(ds);
    for (let i = 0; i < dataRows.length; i += sliceRows) {
      ranges.push({ kind: 'rows', from: i, to: Math.min(i + sliceRows, dataRows.length) });
    }
  } else if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    for (let i = 0; i < literals.length; i += sliceLiterals) {
      ranges.push({ kind: 'lits', from: i, to: Math.min(i + sliceLiterals, literals.length) });
    }
  } else {
    for (const chunk of textChunks(ds.text)) {
      ranges.push({ kind: 'chunk', chunk });
    }
  }

  const total = ranges.length;
  const report = async (done) => {
    if (onProgress) onProgress(total === 0 ? 1 : Math.min(1, done / total));
    await new Promise((r) => setTimeout(r, 0));
    if (signal && signal.aborted) {
      throw Object.assign(new Error('Cancelled'), { code: 'CANCELLED' });
    }
  };

  if (total === 0) {
    if (onProgress) onProgress(1);
    finalizeDetections(detections, opts, R);
    return {
      detections,
      columns,
      nonEnglish: collectNonEnglish(ds, columns, R),
    };
  }

  const dataRows = dataRowsOf(ds);
  const literals = ds.literals || [];
  for (let u = 0; u < ranges.length; u += 1) {
    const range = ranges[u];
    if (range.kind === 'rows') {
      detections.push(
        ...scanRowsRange(ds, columns, knownNames, terms, dataRows, range.from, range.to, R)
      );
    } else if (range.kind === 'lits') {
      detections.push(
        ...scanLiteralsRange(ds, columns, knownNames, terms, literals, range.from, range.to, R)
      );
    } else {
      detections.push(...scanTextChunk(ds, knownNames, terms, range.chunk, R));
    }
    await report(u + 1);
  }
  if (onProgress) onProgress(1);
  finalizeDetections(detections, opts, R);
  return {
    detections,
    columns,
    nonEnglish: collectNonEnglish(ds, columns, R),
  };
}
