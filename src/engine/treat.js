import { serializeCsv } from './csv.js';
import { writeJson } from './json.js';

const PLACEHOLDER_SOURCE = '\\[([A-Z]+)_(\\d+)\\]';

function placeholderRegex(R) {
  if (R && R.placeholderRe) {
    const re = new RegExp(R.placeholderRe.source, R.placeholderRe.flags);
    if (!re.global) return new RegExp(re.source, re.flags + 'g');
    return re;
  }
  return new RegExp(PLACEHOLDER_SOURCE, 'g');
}

// ---------- Normalization ----------

export function normalizeValue(type, value, R) {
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
      return v.toUpperCase().replace(/[^A-Z0-9]/g, '');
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

// ---------- Placeholder session ----------

export function createSession() {
  return {
    byKey: new Map(),
    byToken: new Map(),
    counters: {},
    reserved: new Set(),
  };
}

export function reserveFrom(session, text, R) {
  if (text == null || text === '') return session;
  const re = placeholderRegex(R);
  re.lastIndex = 0;
  const s = String(text);
  let m;
  while ((m = re.exec(s)) !== null) {
    session.reserved.add(m[0]);
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return session;
}

export function placeholderFor(session, type, value, R) {
  const entry = R && R.byType && R.byType.get(type);
  if (!entry || entry.prefix == null) return null;
  const key = type + '\u0000' + normalizeValue(type, value, R);
  if (session.byKey.has(key)) return session.byKey.get(key);
  let n = (session.counters[entry.prefix] || 0) + 1;
  while (session.reserved.has('[' + entry.prefix + '_' + n + ']')) n += 1;
  session.counters[entry.prefix] = n;
  const token = '[' + entry.prefix + '_' + n + ']';
  session.byKey.set(key, token);
  session.byToken.set(token, value);
  return token;
}

export function assignPlaceholders(session, detections, R) {
  for (const d of detections) {
    d.placeholder = placeholderFor(session, d.type, d.value, R);
  }
  return detections;
}

// Per-occurrence originals for restore, in document order. Pure: the session is
// untouched. A token keeps every distinct original value in first-seen order, so
// formatting variants (e.g. "+44 7700 900123" vs "07700 900123") each come back
// with their exact spelling. Only exact duplicates are collapsed.
export function restoreEntries(detectionLists) {
  const lists = Array.isArray(detectionLists) ? detectionLists : [];
  const seenByToken = new Map();
  const tokenOrder = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const d of list) {
      if (!d || d.placeholder == null) continue;
      const token = d.placeholder;
      let values = seenByToken.get(token);
      if (!values) {
        values = [];
        seenByToken.set(token, values);
        tokenOrder.push(token);
      }
      const value = d.value == null ? '' : String(d.value);
      if (values.includes(value)) continue;
      values.push(value);
    }
  }
  const entries = [];
  for (const token of tokenOrder) {
    for (const value of seenByToken.get(token)) entries.push([token, value]);
  }
  return entries;
}

// CORE-E13: only placeholders that actually appear in a dataset's cleaned
// output enter a restore source. Masked, removed, kept, and pending values are
// left out, so a masked date of birth can never be restored.
export function sourceEntries(dataset, treatments = {}, R) {
  if (!dataset || !Array.isArray(dataset.detections)) return [];
  const kept = dataset.detections.filter(
    (d) =>
      d &&
      d.placeholder != null &&
      d.status === 'applied' &&
      treatmentOf(d.type, treatments, R) === 'placeholder'
  );
  return restoreEntries([kept]);
}

// ---------- Masking ----------

export function keepLast4(value) {
  const s = value == null ? '' : String(value);
  const positions = [];
  for (let i = 0; i < s.length; i += 1) {
    if (/[A-Za-z0-9]/.test(s[i])) positions.push(i);
  }
  const chars = s.split('');
  if (positions.length <= 4) {
    for (const p of positions) chars[p] = '*';
  } else {
    const keepFrom = positions.length - 4;
    for (let i = 0; i < keepFrom; i += 1) chars[positions[i]] = '*';
  }
  return chars.join('');
}

function maskName(value) {
  const s = value == null ? '' : String(value);
  const words = s.split(/\s+/).filter((w) => w.length > 0);
  const initials = [];
  for (const w of words) {
    const m = w.match(/[A-Za-z][A-Za-z'’-]*/);
    if (m) initials.push(m[0].charAt(0).toUpperCase() + '.');
  }
  if (initials.length === 0) return '*';
  return initials.join(' ');
}

function maskEmail(value) {
  const s = value == null ? '' : String(value);
  const at = s.lastIndexOf('@');
  if (at < 0) return keepLast4(s);
  return s.charAt(0) + '***@' + s.slice(at + 1);
}

function maskPostcode(value) {
  const s = value == null ? '' : String(value);
  const us = s.match(/^(\d{5})(-(\d{4}))?$/);
  if (us) return us[1].slice(0, 3) + '**' + (us[3] ? '-****' : '');
  const lastSpace = s.lastIndexOf(' ');
  if (lastSpace >= 0) return s.slice(0, lastSpace) + ' ***';
  if (s.length <= 3) return '***';
  return s.slice(0, s.length - 3) + '***';
}

const MONTHS =
  '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';

function maskDob(value) {
  let s = (value == null ? '' : String(value)).replace(
    new RegExp('\\b' + MONTHS + '\\b', 'gi'),
    '***'
  );
  const run = s.match(/\d{4,}/);
  const chars = s.split('');
  if (run) {
    const start = run.index;
    const end = start + run[0].length;
    for (let i = 0; i < chars.length; i += 1) {
      if (i >= start && i < end) continue;
      if (/\d/.test(chars[i])) chars[i] = '*';
    }
    return chars.join('');
  }
  const digitIdx = [];
  for (let i = 0; i < chars.length; i += 1) if (/\d/.test(chars[i])) digitIdx.push(i);
  const keep = 2;
  const maskCount = Math.max(0, digitIdx.length - keep);
  for (let i = 0; i < maskCount; i += 1) chars[digitIdx[i]] = '*';
  return chars.join('');
}

function maskIp(value) {
  const s = value == null ? '' : String(value);
  if (!s.includes(':')) {
    const parts = s.split('.');
    if (parts.length === 4) {
      return parts.slice(0, 2).join('.') + '.*.*';
    }
    return keepLast4(s);
  }
  const first = s.indexOf(':');
  const second = s.indexOf(':', first + 1);
  if (second < 0) return keepLast4(s);
  const head = s.slice(0, second + 1);
  const rest = s.slice(second + 1).replace(/[0-9A-Fa-f]/g, '*');
  return head + rest;
}

function maskUrl(value) {
  const m = String(value).match(/^((?:https?:\/\/)?[^/?#]+)/);
  return (m ? m[1] : '') + '/***';
}

export function maskValue(type, value) {
  switch (type) {
    case 'NAME':
      return maskName(value);
    case 'EMAIL':
      return maskEmail(value);
    case 'POSTCODE':
      return maskPostcode(value);
    case 'DOB':
      return maskDob(value);
    case 'IP':
      return maskIp(value);
    case 'URL':
      return maskUrl(value);
    default:
      return keepLast4(value);
  }
}

export function removeText(type, R) {
  const entry = R && R.byType && R.byType.get(type);
  const label = entry && entry.removeLabel ? entry.removeLabel : String(type);
  return '[' + label + ' REMOVED]';
}

// ---------- Treatments and rendering ----------

export function treatmentOf(type, treatments, R) {
  const entry = R && R.byType && R.byType.get(type);
  if (!entry) return (treatments && treatments[type]) || 'keep';
  const chosen = treatments ? treatments[type] : undefined;
  if (chosen && Array.isArray(entry.allowed) && entry.allowed.includes(chosen)) return chosen;
  return entry.default;
}

export function replacementFor(d, treatment, R) {
  if (treatment === 'placeholder') {
    if (d.placeholder != null) return d.placeholder;
    return maskValue(d.type, d.value);
  }
  if (treatment === 'mask') return maskValue(d.type, d.value);
  if (treatment === 'remove') return removeText(d.type, R);
  return d.value;
}

export function renderString(original, dets, treatments, R) {
  const text = original == null ? '' : String(original);
  const chosen = (dets || []).filter(
    (d) => d.status === 'applied' && treatmentOf(d.type, treatments, R) !== 'keep'
  );
  const ordered = chosen
    .map((d, i) => ({ d, i }))
    .sort((a, b) => a.d.start - b.d.start || a.i - b.i)
    .map((x) => x.d);
  let out = '';
  let cursor = 0;
  for (const d of ordered) {
    if (d.start < cursor) continue;
    out += text.slice(cursor, d.start);
    out += replacementFor(d, treatmentOf(d.type, treatments, R), R);
    cursor = d.end;
  }
  out += text.slice(cursor);
  return out;
}

export function renderDataset(ds, detections, treatments, R, omit) {
  if (ds.kind === 'csv' || ds.kind === 'tsv') {
    const omitSet = new Set(
      Array.isArray(omit) ? omit : omit instanceof Set ? Array.from(omit) : []
    );
    let rows = (ds.rows || []).map((r) => r.slice());
    const offset = ds.header ? 1 : 0;
    const groups = new Map();
    for (const d of detections) {
      if (omitSet.size > 0 && omitSet.has(d.col)) continue;
      if (!Number.isInteger(d.row)) continue;
      const key = d.row + ':' + d.col;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d);
    }
    for (const groupDets of groups.values()) {
      const d0 = groupDets[0];
      if (!Number.isInteger(d0.col)) continue;
      const rowIndex = offset + d0.row - 1;
      if (rowIndex < 0 || rowIndex >= rows.length) continue;
      const row = rows[rowIndex];
      if (!row || d0.col < 0 || d0.col >= row.length) continue;
      const cell = row[d0.col];
      if (cell == null) continue;
      row[d0.col] = renderString(String(cell), groupDets, treatments, R);
    }
    // Omitted columns are filtered only after detections are applied, so
    // detection column indices stay aligned with the unfiltered row positions.
    if (omitSet.size > 0) {
      rows = rows.map((row) => row.filter((_, i) => !omitSet.has(i)));
    }
    return serializeCsv(rows, {
      delimiter: ds.delimiter,
      lineEnding: ds.lineEnding,
      trailingNewline: ds.trailingNewline,
    });
  }
  if (ds.kind === 'json' || ds.kind === 'jsonl') {
    const literals = ds.literals || [];
    const groups = new Map();
    for (const d of detections) {
      if (d.lit == null) continue;
      if (!groups.has(d.lit)) groups.set(d.lit, []);
      groups.get(d.lit).push(d);
    }
    const replacements = new Map();
    for (const [litIndex, groupDets] of groups.entries()) {
      const lit = literals[litIndex];
      if (!lit) continue;
      const original = String(lit.value);
      const rendered = renderString(original, groupDets, treatments, R);
      if (rendered !== original) replacements.set(litIndex, rendered);
    }
    // Field names are rendered against their own key span, never a literal.
    const keys = ds.keys || [];
    const keyGroups = new Map();
    for (const d of detections) {
      if (d.keyIndex == null) continue;
      if (!keyGroups.has(d.keyIndex)) keyGroups.set(d.keyIndex, []);
      keyGroups.get(d.keyIndex).push(d);
    }
    const keyReplacements = new Map();
    for (const [keyIndex, groupDets] of keyGroups.entries()) {
      const key = keys[keyIndex];
      if (!key) continue;
      const original = String(key.value);
      const rendered = renderString(original, groupDets, treatments, R);
      if (rendered !== original) keyReplacements.set(keyIndex, rendered);
    }
    return writeJson(ds.text, literals, replacements, keys, keyReplacements);
  }
  return renderString(ds.text, detections, treatments, R);
}
