import { detectDelimiter, parseCsv, serializeCsv } from './csv.js';
import { parseJsonLiterals, writeJson } from './json.js';

const PLACEHOLDER_SOURCE = '\\[([A-Z]+)_(\\d+)\\]';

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

export function restoreText(text, map, R) {
  const m = toMap(map);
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
    if (m.has(token)) {
      out += String(m.get(token));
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

export function restoreDocument(kind, text, map, R) {
  if (kind === 'csv' || kind === 'tsv') {
    const s = text == null ? '' : String(text);
    const delimiter = kind === 'tsv' ? '\t' : detectDelimiter(s);
    const parsed = parseCsv(s, delimiter);
    if (parsed.error) return restoreText(s, map, R);
    let restored = 0;
    const unknown = [];
    const seen = new Set();
    const rows = parsed.rows.map((row) =>
      row.map((cell) => {
        const r = restoreText(cell, map, R);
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
    const parsed = parseJsonLiterals(s, kind);
    if (parsed.error) return restoreText(s, map, R);
    let restored = 0;
    const unknown = [];
    const seen = new Set();
    const replacements = new Map();
    for (let i = 0; i < parsed.literals.length; i += 1) {
      const lit = parsed.literals[i];
      if (lit.kind !== 'string') continue;
      const original = String(lit.value);
      const r = restoreText(original, map, R);
      restored += r.restored;
      for (const u of r.unknown) {
        if (!seen.has(u)) {
          seen.add(u);
          unknown.push(u);
        }
      }
      if (r.text !== original) replacements.set(i, r.text);
    }
    return {
      text: writeJson(s, parsed.literals, replacements),
      restored,
      unknown,
    };
  }
  return restoreText(text, map, R);
}
