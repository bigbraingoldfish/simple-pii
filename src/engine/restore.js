import { detectDelimiter, parseCsv, serializeCsv } from './csv.js';
import { parseJsonLiterals, writeJson } from './json.js';

const PLACEHOLDER_SOURCE = '\\[([A-Z]+)_(\\d+)\\]';
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function wholePlaceholder(value, R) {
  const source = R && R.placeholderRe ? R.placeholderRe.source : PLACEHOLDER_SOURCE;
  const re = new RegExp('^(?:' + source + ')$');
  const match = re.exec(String(value == null ? '' : value));
  return match ? match[0] : null;
}

function placeholderRegex(R) {
  if (R && R.placeholderRe) {
    const re = new RegExp(R.placeholderRe.source, R.placeholderRe.flags);
    if (!re.global) return new RegExp(re.source, re.flags + 'g');
    return re;
  }
  return new RegExp(PLACEHOLDER_SOURCE, 'g');
}

function toMap(map) {
  if (!map) return new Map();
  if (typeof map.get === 'function' && typeof map.has === 'function') return map;
  return new Map(map);
}

export function restoreMapFromEntries(entries) {
  const map = new Map();
  const list = Array.isArray(entries) ? entries : [];
  for (const entry of list) {
    if (!entry) continue;
    const token = String(entry[0]);
    const value = String(entry[1] == null ? '' : entry[1]);
    let values = map.get(token);
    if (!values) {
      values = [];
      map.set(token, values);
    }
    values.push(value);
  }
  return map;
}

// One original per occurrence, in document order. An exhausted queue repeats
// its last element.
export function nextOriginal(cursors, map, token) {
  if (!map || !map.has(token)) return null;
  const stored = map.get(token);
  if (!Array.isArray(stored)) return stored;
  if (stored.length === 0) return null;
  const i = cursors.get(token) || 0;
  cursors.set(token, i + 1);
  return stored[Math.min(i, stored.length - 1)];
}

// One spelling per code: the first original recorded for a token. Used by
// pasted answers so the same code always renders the same way.
export function firstOriginal(map, token) {
  const m = toMap(map);
  if (!m.has(token)) return null;
  const stored = m.get(token);
  if (Array.isArray(stored)) return stored.length === 0 ? null : stored[0];
  return stored;
}

export function restoreText(text, map, R, options = {}) {
  const m = toMap(map);
  const skip = options && options.skip ? options.skip : null;
  const skipSet =
    skip instanceof Set ? skip : Array.isArray(skip) ? new Set(skip) : null;
  const cursors = options && options.cursors ? options.cursors : new Map();
  const s = text == null ? '' : String(text);
  const re = placeholderRegex(R);
  re.lastIndex = 0;
  const unknown = [];
  const seen = new Set();
  let restored = 0;
  let out = '';
  let cursor = 0;
  let match;
  while ((match = re.exec(s)) !== null) {
    out += s.slice(cursor, match.index);
    const token = match[0];
    if (skipSet && skipSet.has(token)) {
      out += token;
      cursor = match.index + token.length;
      if (token.length === 0) re.lastIndex += 1;
      continue;
    }
    const original = nextOriginal(cursors, m, token);
    if (original !== null) {
      out += String(original);
      restored += 1;
    } else {
      out += token;
      if (!seen.has(token)) {
        seen.add(token);
        unknown.push(token);
      }
    }
    cursor = match.index + token.length;
    if (token.length === 0) re.lastIndex += 1;
  }
  out += s.slice(cursor);
  return { text: out, restored, unknown };
}

export function restoreDocument(kind, text, map, R, options = {}) {
  const opts =
    options && options.cursors ? options : Object.assign({}, options, { cursors: new Map() });
  if (kind === 'csv' || kind === 'tsv') {
    const s = text == null ? '' : String(text);
    const delimiter = kind === 'tsv' ? '\t' : detectDelimiter(s);
    const parsed = parseCsv(s, delimiter);
    if (parsed.error) return restoreText(s, map, R, opts);
    let restored = 0;
    const unknown = [];
    const seen = new Set();
    const rows = parsed.rows.map((row) =>
      row.map((cell) => {
        const r = restoreText(cell, map, R, opts);
        restored += r.restored;
        for (const u of r.unknown) {
          if (!seen.has(u)) {
            seen.add(u);
            unknown.push(u);
          }
        }
        return r.text;
      })
    );
    return {
      text: serializeCsv(rows, {
        delimiter,
        lineEnding: parsed.lineEnding,
        trailingNewline: parsed.trailingNewline,
      }),
      restored,
      unknown,
    };
  }
  if (kind === 'json' || kind === 'jsonl') {
    const s = text == null ? '' : String(text);
    const parsed = parseJsonLiterals(s, kind, { keys: true });
    if (parsed.error) return restoreText(s, map, R, opts);
    let restored = 0;
    const unknown = [];
    const seen = new Set();
    const replacements = new Map();
    const rawReplacements = new Map();
    for (let i = 0; i < parsed.literals.length; i += 1) {
      const lit = parsed.literals[i];
      if (lit.kind !== 'string') continue;
      const original = String(lit.value);
      const r = restoreText(original, map, R, opts);
      restored += r.restored;
      for (const u of r.unknown) {
        if (!seen.has(u)) {
          seen.add(u);
          unknown.push(u);
        }
      }
      if (r.text !== original) {
        const isWhole =
          wholePlaceholder(lit.value, R) !== null &&
          r.restored === 1 &&
          r.unknown.length === 0 &&
          JSON_NUMBER.test(r.text);
        if (isWhole) rawReplacements.set(i, r.text);
        else replacements.set(i, r.text);
      }
    }
    const keys = parsed.keys || [];
    const keyReplacements = new Map();
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k];
      const original = String(key.value);
      const r = restoreText(original, map, R, opts);
      restored += r.restored;
      for (const u of r.unknown) {
        if (!seen.has(u)) {
          seen.add(u);
          unknown.push(u);
        }
      }
      if (r.text !== original) keyReplacements.set(k, r.text);
    }
    return {
      text: writeJson(
        s,
        parsed.literals,
        replacements,
        keys,
        keyReplacements,
        rawReplacements
      ),
      restored,
      unknown,
    };
  }
  return restoreText(text, map, R, opts);
}

// ---------- CORE-E13: tolerant matching for AI replies ----------

const FALLBACK_PREFIXES = [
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
];

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function placeholderPrefixes(R) {
  if (R && Array.isArray(R.catalog)) {
    const out = [];
    for (const entry of R.catalog) {
      if (entry && entry.prefix != null) out.push(String(entry.prefix).toUpperCase());
    }
    if (out.length > 0) return out;
  }
  return FALLBACK_PREFIXES.slice();
}

function replyRegex(R) {
  const prefixes = placeholderPrefixes(R).slice().sort((a, b) => b.length - a.length);
  const alt = prefixes.map(escapeRegExp).join('|');
  const source =
    '\\[((?:' +
    alt +
    '))[ _-](\\d+)\\]' +
    '|(?<![A-Za-z0-9_\\[])((?:' +
    alt +
    '))_(\\d+)(?![A-Za-z0-9_\\]])';
  return new RegExp(source, 'gi');
}

export function replyMatches(text, R, options = {}) {
  const s = text == null ? '' : String(text);
  const skip = options && options.skip ? options.skip : null;
  const skipSet =
    skip instanceof Set ? skip : Array.isArray(skip) ? new Set(skip) : null;
  const re = replyRegex(R);
  const out = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    const bracketed = m[1] !== undefined;
    const prefix = bracketed ? m[1] : m[3];
    const digits = bracketed ? m[2] : m[4];
    const type = String(prefix).toUpperCase();
    const token = '[' + type + '_' + digits + ']';
    if (skipSet && skipSet.has(token)) continue;
    const raw = m[0];
    out.push({
      start: m.index,
      end: m.index + raw.length,
      raw,
      token,
      type,
      digits,
      number: parseInt(digits, 10),
      normalized: raw !== token,
    });
  }
  return out;
}

// Partial forms: a known prefix plus digits either bracketed with extra
// characters before the closing bracket (`[NAME_1's]`, `[NAME_1x]`) or bare
// with no separator (`NAME1`). Whole word, case-insensitive. Valid placeholders
// are never reported.
export function partialForms(text, R) {
  const s = text == null ? '' : String(text);
  const prefixes = placeholderPrefixes(R)
    .slice()
    .sort((a, b) => b.length - a.length);
  const alt = prefixes.map(escapeRegExp).join('|');
  const bracketed = new RegExp('\\[((?:' + alt + '))[ _-]?(\\d+)[^\\]\\n]+\\]', 'gi');
  const bare = new RegExp('(?<![A-Za-z0-9_\\[])((?:' + alt + '))(\\d+)(?![A-Za-z0-9_\\]])', 'gi');
  const valid = replyMatches(s, R);
  const out = [];
  const add = (re) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s)) !== null) {
      const raw = m[0];
      const prefix = String(m[1]).toUpperCase();
      const digits = m[2];
      const start = m.index;
      const end = start + raw.length;
      if (raw.length === 0) re.lastIndex += 1;
      if (valid.some((v) => v.start < end && start < v.end)) continue;
      out.push({
        start,
        end,
        raw,
        token: '[' + prefix + '_' + digits + ']',
        prefix,
        digits,
      });
    }
  };
  add(bracketed);
  add(bare);
  out.sort((a, b) => a.start - b.start);
  return out;
}

export function restoreReply(text, map, R, options = {}) {
  const m = toMap(map);
  const s = text == null ? '' : String(text);
  const matches = replyMatches(s, R, options);
  const highest = new Map();
  for (const key of m.keys()) {
    const km = /^\[([A-Z]+)_(\d+)\]$/.exec(String(key));
    if (!km) continue;
    const type = km[1];
    const num = parseInt(km[2], 10);
    if (!highest.has(type) || num > highest.get(type)) highest.set(type, num);
  }
  const normalized = [];
  const normalizedSeen = new Set();
  const unknown = [];
  const unknownSeen = new Set();
  let filled = 0;
  let unknownOccurrences = 0;
  let mismatch = false;
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    out += s.slice(cursor, match.start);
    cursor = match.end;
    if (m.has(match.token)) {
      const original = firstOriginal(m, match.token);
      if (original !== null) {
        out += String(original);
        filled += 1;
      } else {
        out += match.raw;
      }
    } else {
      out += match.raw;
      unknownOccurrences += 1;
      if (!unknownSeen.has(match.raw)) {
        unknownSeen.add(match.raw);
        unknown.push(match.raw);
      }
    }
    if (match.normalized && m.has(match.token) && !normalizedSeen.has(match.raw)) {
      normalizedSeen.add(match.raw);
      normalized.push(match.raw);
    }
    if (highest.has(match.type) && match.number > highest.get(match.type)) {
      mismatch = true;
    }
  }
  out += s.slice(cursor);
  if (unknownOccurrences * 2 > matches.length) mismatch = true;
  return { text: out, filled, normalized, unknown, mismatch };
}
