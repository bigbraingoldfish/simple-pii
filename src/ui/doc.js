// Document preview: maps engine detections onto the raw document text so that
// highlights land in the right place for text, JSON, and JSON Lines files.
import { h, fmt } from './dom.js';
import { R, state } from './store.js';
import { treatmentOf, replacementFor, renderDataset } from '../engine/treat.js';
import { parseJsonLiterals } from '../engine/json.js';
import { makeMark } from './review.js';

export const MAX_DOC_CHARS = 200000;

function catalogEntry(type) {
  return R.byType.get(type) || null;
}

// Split text into lines on \r\n, \n or \r, keeping 1-based line numbers and
// character offsets (no terminator included in `text`).
export function textLines(text) {
  const s = String(text || '');
  const lines = [];
  let start = 0;
  let line = 1;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\r' || ch === '\n') {
      const end = i;
      lines.push({ line, start, end, text: s.slice(start, end) });
      if (ch === '\r' && s[i + 1] === '\n') i += 2;
      else i += 1;
      start = i;
      line += 1;
      continue;
    }
    i += 1;
  }
  if (start < s.length) {
    lines.push({ line, start, end: s.length, text: s.slice(start, s.length) });
  }
  return lines;
}

// 1-based line numbers of a plain-text document that hold a detection of `type`.
export function typeLines(entry, type) {
  const lines = textLines((entry.ds && entry.ds.text) || '');
  const dets = (entry.detections || []).filter(
    (d) => d.type === type && Number.isFinite(d.start) && Number.isFinite(d.end)
  );
  const wanted = new Set();
  if (dets.length === 0) return wanted;
  for (const line of lines) {
    for (const d of dets) {
      if (d.start < line.end && d.end > line.start) {
        wanted.add(line.line);
        break;
      }
    }
  }
  return wanted;
}

// 1-based record numbers of a JSON Lines document that hold a detection of `type`.
export function typeRecords(entry, type) {
  const out = new Set();
  for (const d of entry.detections || []) {
    if (d.type === type && typeof d.row === 'number') out.add(d.row);
  }
  return out;
}

// Number of detections of `type` in a document (single-JSON outline count).
export function typeValueCount(entry, type) {
  let n = 0;
  for (const d of entry.detections || []) {
    if (d.type === type) n += 1;
  }
  return n;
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

// Map detections in the original literal value onto the rendered (possibly
// edited) literal value, accumulating length changes left to right.
function shiftSpans(parsedLit, rawText, dets, treatments, R, clean) {
  const out = [];
  if (!parsedLit) return out;
  const ordered = dets.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  let delta = 0;
  const map = literalOffsetMap(rawText, parsedLit);
  for (const d of ordered) {
    const treatment = treatmentOf(d.type, treatments, R);
    const chip = Boolean(clean && d.status === 'applied' && treatment !== 'keep');
    const length = chip ? replacementFor(d, treatment, R).length : Math.max(0, d.end - d.start);
    const s = d.start + delta;
    const e = s + length;
    delta += length - (d.end - d.start);
    if (map[s] !== undefined && map[e] !== undefined && map[s] < map[e]) {
      out.push({ start: map[s], end: map[e], det: d, chip });
    }
  }
  return out;
}

// JSON Cleaned-view model: rendered text plus spans that point into it.
export function jsonCleanModel(entry) {
  const omit = (entry.columns || [])
    .filter((c) => c.mode === 'OMIT' && typeof c.index === 'number')
    .map((c) => c.index);
  const text = renderDataset(entry.ds, entry.detections, state.treatments, R, omit);
  const parsed = parseJsonLiterals(text, 'json', { keys: true });
  if (parsed.error) return { text: text.slice(0, MAX_DOC_CHARS), spans: [] };

  const litGroups = new Map();
  const keyGroups = new Map();
  for (const d of entry.detections || []) {
    if (d.lit != null) {
      if (!litGroups.has(d.lit)) litGroups.set(d.lit, []);
      litGroups.get(d.lit).push(d);
    } else if (d.keyIndex != null) {
      if (!keyGroups.has(d.keyIndex)) keyGroups.set(d.keyIndex, []);
      keyGroups.get(d.keyIndex).push(d);
    }
  }

  const spans = [];
  for (const [i, group] of litGroups.entries()) {
    if (!group.length) continue;
    const lit = parsed.literals[i];
    if (!lit) continue;
    spans.push(...shiftSpans(lit, text, group, state.treatments, R, true));
  }
  for (const [k, group] of keyGroups.entries()) {
    if (!group.length) continue;
    const key = (parsed.keys || [])[k];
    if (!key) continue;
    spans.push(...shiftSpans(key, text, group, state.treatments, R, true));
  }

  const filtered = spans
    .filter((s) => s.start < MAX_DOC_CHARS && s.end <= MAX_DOC_CHARS)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  return { text: text.slice(0, MAX_DOC_CHARS), spans: filtered };
}

export function docSpans(entry) {
  const ds = entry.ds;
  const spans = [];
  const kind = ds.kind;
  if (kind === 'json' || kind === 'jsonl') {
    for (const det of entry.detections) {
      if (det.lit != null) {
        const lit = (ds.literals || [])[det.lit];
        if (!lit) continue;
        const map = literalOffsetMap(ds.text, lit);
        const start = map[det.start];
        const end = map[det.end];
        if (start !== undefined && end !== undefined && start < end) {
          spans.push({ start, end, det });
        }
      } else if (det.keyIndex != null) {
        const key = (ds.keys || [])[det.keyIndex];
        if (!key) continue;
        const map = literalOffsetMap(ds.text, key);
        const start = map[det.start];
        const end = map[det.end];
        if (start !== undefined && end !== undefined && start < end) {
          spans.push({ start, end, det });
        }
      }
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

function makeOutChip(det, text, onOpen) {
  const typeLabel = (catalogEntry(det.type) || {}).label || String(det.type);
  const chip = h(
    'span',
    {
      class:
        'out' +
        (text.length > 30 ? ' out-long' : '') +
        (state.typeFilter === det.type ? ' type-hit' : ''),
      'data-testid': 'out',
      'data-type': det.type,
      'data-id': det.id,
      'data-status': 'applied',
      title: typeLabel,
      'aria-label': typeLabel + ', changed',
      role: 'button',
      tabindex: '-1',
    },
    [text]
  );
  chip.addEventListener('click', () => {
    if (onOpen) onOpen(det, chip);
  });
  chip.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (onOpen) onOpen(det, chip);
  });
  return chip;
}

function renderSpans(parent, text, spans, { clean = false, onOpen = null } = {}) {
  const ordered = (spans || []).slice().sort((a, b) => a.start - b.start || a.end - b.end);
  let cursor = 0;
  for (const span of ordered) {
    if (span.start < cursor) continue;
    const start = Math.max(cursor, span.start);
    const end = Math.min(text.length, span.end);
    if (start >= end) continue;
    if (start > cursor) parent.appendChild(document.createTextNode(text.slice(cursor, start)));
    const shown = text.slice(start, end);
    const chip =
      span.chip !== undefined
        ? span.chip
        : Boolean(
            clean &&
              span.det.status === 'applied' &&
              treatmentOfDet(span.det) !== 'keep'
          );
    if (chip) {
      const chipText =
        span.chip !== undefined
          ? shown
          : replacementFor(span.det, treatmentOfDet(span.det), R);
      parent.appendChild(makeOutChip(span.det, chipText, onOpen));
    } else {
      const mark = makeMark(span.det, { text: shown, onOpen, tabbable: false });
      if (state.typeFilter === span.det.type) mark.classList.add('type-hit');
      if (shown.length > 30) mark.classList.add('hl-long');
      parent.appendChild(mark);
    }
    cursor = end;
  }
  if (cursor < text.length) parent.appendChild(document.createTextNode(text.slice(cursor)));
}

// JSON Lines: one block per record, pretty-printed with two spaces.
export function jsonlBlocks(entry, clean) {
  const rawLines = String(entry.ds.text || '').split('\n');
  const rawNonBlank = rawLines
    .map((line, i) => ({ line, lineIndex: i }))
    .filter((o) => o.line.replace(/[\r \t]/g, '').length > 0);

  const sourceText = clean
    ? renderDataset(
        entry.ds,
        entry.detections,
        state.treatments,
        R,
        (entry.columns || [])
          .filter((c) => c.mode === 'OMIT' && typeof c.index === 'number')
          .map((c) => c.index)
      )
    : String(entry.ds.text || '');
  const outLines = sourceText.split('\n');
  const outNonBlank = outLines
    .map((line, i) => ({ line, lineIndex: i }))
    .filter((o) => o.line.replace(/[\r \t]/g, '').length > 0);

  if (rawNonBlank.length !== outNonBlank.length) {
    return rawNonBlank.map((o) => ({ record: o.lineIndex + 1, text: o.line, spans: [] }));
  }

  const blocks = [];
  for (let k = 0; k < rawNonBlank.length; k += 1) {
    const recordNo = rawNonBlank[k].lineIndex + 1;
    const displayLine = clean ? outNonBlank[k].line : rawNonBlank[k].line;
    let pretty;
    try {
      pretty = JSON.stringify(JSON.parse(displayLine), null, 2);
    } catch (err) {
      blocks.push({ record: recordNo, text: displayLine, spans: [] });
      continue;
    }
    const parsed = parseJsonLiterals(pretty, 'json', { keys: true });

    const dsLits = entry.ds.literals || [];
    const dsKeys = entry.ds.keys || [];
    const litIdx = [];
    for (let i = 0; i < dsLits.length; i += 1) {
      if (dsLits[i].record === recordNo) litIdx.push(i);
    }
    const keyIdx = [];
    for (let i = 0; i < dsKeys.length; i += 1) {
      if (dsKeys[i].record === recordNo) keyIdx.push(i);
    }
    if (
      parsed.error ||
      parsed.literals.length !== litIdx.length ||
      (parsed.keys || []).length !== keyIdx.length
    ) {
      blocks.push({ record: recordNo, text: pretty, spans: [] });
      continue;
    }

    const litLocal = new Map(litIdx.map((global, local) => [global, local]));
    const keyLocal = new Map(keyIdx.map((global, local) => [global, local]));
    const recDets = (entry.detections || []).filter((d) => d.row === recordNo);
    const litGroups = new Map();
    const keyGroups = new Map();
    for (const d of recDets) {
      if (d.lit != null && litLocal.has(d.lit)) {
        const local = litLocal.get(d.lit);
        if (!litGroups.has(local)) litGroups.set(local, []);
        litGroups.get(local).push(d);
      } else if (d.keyIndex != null && keyLocal.has(d.keyIndex)) {
        const local = keyLocal.get(d.keyIndex);
        if (!keyGroups.has(local)) keyGroups.set(local, []);
        keyGroups.get(local).push(d);
      }
    }

    const spans = [];
    for (const [local, group] of litGroups.entries()) {
      spans.push(...shiftSpans(parsed.literals[local], pretty, group, state.treatments, R, clean));
    }
    for (const [local, group] of keyGroups.entries()) {
      spans.push(
        ...shiftSpans((parsed.keys || [])[local], pretty, group, state.treatments, R, clean)
      );
    }
    spans.sort((a, b) => a.start - b.start || a.end - b.end);
    blocks.push({ record: recordNo, text: pretty, spans });
  }
  return blocks;
}

function detForChip(entry, chip) {
  const id = chip.getAttribute('data-id');
  return (entry.detections || []).find((d) => d.id === id) || null;
}

function attachDocKeys(container, entry, onOpen) {
  container.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const active = document.activeElement;
    const chip =
      active && active.closest
        ? active.closest('[data-testid="hl"], [data-testid="out"]')
        : null;
    const onChip = Boolean(chip && container.contains(chip));
    const chips = Array.from(
      container.querySelectorAll('[data-testid="hl"], [data-testid="out"]')
    );

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (chips.length === 0) return;
      e.preventDefault();
      if (!onChip) {
        const target = e.key === 'ArrowRight' ? chips[0] : chips[chips.length - 1];
        target.focus();
        return;
      }
      const idx = chips.indexOf(chip);
      if (idx < 0) return;
      const next = e.key === 'ArrowRight' ? idx + 1 : idx - 1;
      if (next >= 0 && next < chips.length) chips[next].focus();
      return;
    }

    if (e.key === 'Enter') {
      if (onChip) return;
      e.preventDefault();
      if (chips.length > 0) {
        const first = chips[0];
        first.focus();
        if (onOpen) onOpen(detForChip(entry, first), first);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (!onChip) return;
      e.preventDefault();
      container.focus();
    }
  });
}

export function renderDocPane(entry, { clean = false, testid = 'doc', onOpen = null } = {}) {
  const kind = entry.ds.kind;
  const ariaLabel =
    testid === 'doc'
      ? 'Document preview'
      : testid === 'doc-original'
        ? 'Original document'
        : 'Cleaned document';

  if (kind === 'json') {
    const pre = h('pre', {
      id: testid,
      'data-testid': testid,
      class: 'doc doc--json',
      tabindex: '0',
      role: 'region',
      'aria-label': ariaLabel,
    });
    if (clean) {
      const model = jsonCleanModel(entry);
      renderSpans(pre, model.text, model.spans, { clean: true, onOpen });
    } else {
      const text = String(entry.ds.text || '').slice(0, MAX_DOC_CHARS);
      const spans = docSpans(entry).filter((s) => s.end <= MAX_DOC_CHARS);
      renderSpans(pre, text, spans, { clean: false, onOpen });
    }
    attachDocKeys(pre, entry, onOpen);
    return pre;
  }

  if (kind === 'jsonl') {
    const box = h('div', {
      id: testid,
      'data-testid': testid,
      class: 'doc doc--jsonl',
      tabindex: '0',
      role: 'region',
      'aria-label': ariaLabel,
    });
    const blocks = jsonlBlocks(entry, clean);
    const wanted = state.typeFilter ? typeRecords(entry, state.typeFilter) : null;
    let total = 0;
    for (const block of blocks) {
      if (total > MAX_DOC_CHARS) break;
      if (wanted && !wanted.has(block.record)) continue;
      const blockEl = h('pre', {
        class: 'doc-block',
        'data-testid': 'doc-block',
        'data-record': String(block.record),
      });
      renderSpans(blockEl, block.text, block.spans, { clean, onOpen });
      box.appendChild(blockEl);
      total += block.text.length;
    }
    attachDocKeys(box, entry, onOpen);
    return box;
  }

  // Plain text with a type selected: only the lines holding that type.
  if (kind === 'text' && state.typeFilter) {
    const full = entry.ds.text || '';
    const lines = textLines(full);
    const wanted = typeLines(entry, state.typeFilter);
    const spans = docSpans(entry);
    const box = h('div', {
      id: testid,
      'data-testid': testid,
      class: 'doc doc--filtered',
      tabindex: '0',
      role: 'region',
      'aria-label': ariaLabel,
    });
    for (const line of lines) {
      if (!wanted.has(line.line)) continue;
      const lineEl = h('div', {
        class: 'doc-line',
        'data-testid': 'doc-line',
        'data-line': String(line.line),
      });
      const clipped = [];
      for (const s of spans) {
        if (!(s.start < line.end && s.end > line.start)) continue;
        clipped.push({
          start: Math.max(s.start, line.start) - line.start,
          end: Math.min(s.end, line.end) - line.start,
          det: s.det,
        });
      }
      renderSpans(lineEl, line.text, clipped, { clean, onOpen });
      box.appendChild(lineEl);
    }
    attachDocKeys(box, entry, onOpen);
    return box;
  }

  // Plain text: raw offset walk.
  const full = entry.ds.text || '';
  const text = full.slice(0, MAX_DOC_CHARS);
  const pre = h('pre', {
    id: testid,
    'data-testid': testid,
    class: 'doc',
    tabindex: '0',
    role: 'region',
    'aria-label': ariaLabel,
  });
  const spans = docSpans(entry).filter((s) => s.start < MAX_DOC_CHARS);
  renderSpans(pre, text, spans, { clean, onOpen });
  attachDocKeys(pre, entry, onOpen);
  return pre;
}

export function docTruncated(entry) {
  if (entry.ds.kind === 'text' && state.typeFilter) return null;
  const length = (entry.ds.text || '').length;
  if (length <= MAX_DOC_CHARS) return null;
  return (
    'Showing the first 200,000 characters of ' +
    fmt(length) +
    '. The whole file is cleaned when you export.'
  );
}
