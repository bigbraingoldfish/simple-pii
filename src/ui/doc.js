// Document preview: maps engine detections onto the raw document text so that
// highlights land in the right place for text, JSON, and JSON Lines files.
import { h, fmt } from './dom.js';
import { R, state } from './store.js';
import { treatmentOf, replacementFor } from '../engine/treat.js';
import { makeMark } from './review.js';

export const MAX_DOC_CHARS = 200000;

function catalogEntry(type) {
  return R.byType.get(type) || null;
}

function typeColor(type) {
  const entry = catalogEntry(type);
  return entry && entry.color ? entry.color : '#888888';
}

// Map decoded string character index -> absolute text offset.
export function literalOffsetMap(text, lit) {
  const raw = text.slice(lit.start, lit.end);
  const len = lit.value.length;
  const map = new Array(len + 1).fill(undefined);
  let i = raw[0] === '"' ? 1 : 0;
  let k = 0;

  const isHex = (s) => /^[0-9A-Fa-f]{4}$/.test(s);

  while (i < raw.length && k < len) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'u' && isHex(raw.slice(i + 2, i + 6))) {
        const code = parseInt(raw.slice(i + 2, i + 6), 16);
        if (
          code >= 0xd800 &&
          code <= 0xdbff &&
          raw[i + 6] === '\\' &&
          raw[i + 7] === 'u' &&
          isHex(raw.slice(i + 8, i + 12))
        ) {
          const low = parseInt(raw.slice(i + 8, i + 12), 16);
          if (low >= 0xdc00 && low <= 0xdfff) {
            map[k] = lit.start + i;
            map[k + 1] = lit.start + i;
            k += 2;
            i += 12;
            continue;
          }
        }
        map[k] = lit.start + i;
        k += 1;
        i += 6;
        continue;
      }
      if (next === '"' || next === '\\' || next === '/') {
        map[k] = lit.start + i;
        k += 1;
        i += 2;
        continue;
      }
      if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        map[k] = lit.start + i;
        k += 1;
        i += 2;
        continue;
      }
      map[k] = lit.start + i;
      k += 1;
      i += 1;
      continue;
    }
    map[k] = lit.start + i;
    k += 1;
    i += 1;
  }

  // Fill any remaining tail positions, then point the end at the closing quote.
  for (let j = k; j < len; j += 1) map[j] = lit.end;
  map[len] = raw[0] === '"' ? lit.end - 1 : lit.end;
  return map;
}

export function docSpans(entry) {
  const ds = entry.ds;
  const spans = [];
  const kind = ds.kind;
  if (kind === 'json' || kind === 'jsonl') {
    for (const det of entry.detections) {
      if (det.lit == null) continue;
      const lit = (ds.literals || [])[det.lit];
      if (!lit) continue;
      const map = literalOffsetMap(ds.text, lit);
      const start = map[det.start];
      const end = map[det.end];
      if (start === undefined || end === undefined) continue;
      if (start >= end) continue;
      spans.push({ start, end, det });
    }
  } else {
    for (const det of entry.detections) {
      const start = det.start;
      const end = det.end;
      if (start == null || end == null) continue;
      if (start >= end) continue;
      spans.push({ start, end, det });
    }
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  return spans;
}

function treatmentOfDet(det) {
  return treatmentOf(det.type, state.treatments, R);
}

export function renderDocPane(entry, { clean = false, testid = 'doc', onOpen = null } = {}) {
  const full = entry.ds.text || '';
  const text = full.slice(0, MAX_DOC_CHARS);
  const pre = h('pre', { id: testid, 'data-testid': testid, class: 'doc' });

  const spans = docSpans(entry).filter((s) => s.start < MAX_DOC_CHARS);
  let cursor = 0;
  for (const span of spans) {
    const start = Math.max(cursor, span.start);
    const end = Math.min(span.end, MAX_DOC_CHARS);
    if (start >= end) continue;
    if (start > cursor) pre.appendChild(document.createTextNode(text.slice(cursor, start)));
    const det = span.det;
    const treatment = treatmentOfDet(det);
    if (clean && det.status === 'applied' && treatment !== 'keep') {
      pre.appendChild(
        h(
          'span',
          {
            class: 'out',
            'data-testid': 'out',
            'data-type': det.type,
            style: { '--hl': typeColor(det.type) },
          },
          [replacementFor(det, treatment, R)]
        )
      );
    } else {
      pre.appendChild(makeMark(det, { text: text.slice(start, end), onOpen }));
    }
    cursor = end;
  }
  if (cursor < text.length) pre.appendChild(document.createTextNode(text.slice(cursor)));
  return pre;
}

export function docTruncated(entry) {
  const length = (entry.ds.text || '').length;
  if (length <= MAX_DOC_CHARS) return null;
  return (
    'Showing the first 200,000 characters of ' +
    fmt(length) +
    '. The whole file is cleaned when you export.'
  );
}
