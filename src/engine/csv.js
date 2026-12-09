// RFC 4180 CSV reading and writing. Pure; depends only on text.js line endings.

import { lineEndingOf } from './text.js';

const DELIMITER_CANDIDATES = [',', ';', '\t', '|'];

export function detectDelimiter(text) {
  const s = String(text == null ? '' : text);
  const perCandidate = DELIMITER_CANDIDATES.map(() => []);
  let current = DELIMITER_CANDIDATES.map(() => 0);
  let inQuotes = false;
  let fieldStart = true;
  let records = 0;
  let consumed = false;
  let i = 0;

  const finishRecord = () => {
    if (records >= 20) return;
    for (let c = 0; c < perCandidate.length; c += 1) perCandidate[c].push(current[c]);
    records += 1;
    current = DELIMITER_CANDIDATES.map(() => 0);
    consumed = false;
    fieldStart = true;
  };

  while (i < s.length && records < 20) {
    const ch = s[i];
    if (inQuotes) {
      consumed = true;
      if (ch === '"') {
        if (s[i + 1] === '"') {
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === '"' && fieldStart) {
      inQuotes = true;
      fieldStart = false;
      consumed = true;
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i += 2;
      else i += 1;
      finishRecord();
      continue;
    }
    const idx = DELIMITER_CANDIDATES.indexOf(ch);
    if (idx >= 0) {
      current[idx] += 1;
      fieldStart = true;
      consumed = true;
      i += 1;
      continue;
    }
    fieldStart = false;
    consumed = true;
    i += 1;
  }
  if (records < 20 && consumed) finishRecord();

  let best = { index: 0, recordCount: 0, count: 0 };
  for (let c = 0; c < DELIMITER_CANDIDATES.length; c += 1) {
    const counts = perCandidate[c];
    const freq = new Map();
    for (const n of counts) {
      if (n > 0) freq.set(n, (freq.get(n) || 0) + 1);
    }
    let chosenCount = 0;
    let recordCount = 0;
    for (const [n, f] of freq) {
      if (f > recordCount || (f === recordCount && n > chosenCount)) {
        chosenCount = n;
        recordCount = f;
      }
    }
    if (
      recordCount > best.recordCount ||
      (recordCount === best.recordCount && recordCount > 0 && chosenCount > best.count)
    ) {
      best = { index: c, recordCount, count: chosenCount };
    }
  }
  if (best.recordCount === 0) return ',';
  return DELIMITER_CANDIDATES[best.index];
}

export function parseCsv(text, delimiter = ',') {
  const s = String(text == null ? '' : text);
  const rows = [];
  const warnings = [];
  let row = [];
  let field = '';
  let fieldStart = true;
  let afterQuote = false;
  let warnedAfterQuote = false;
  let inQuotes = false;
  let quotedFieldStartLine = 1;
  let line = 1;
  let firstTerminator = null;
  let endedWithTerminator = false;
  let i = 0;

  const pushField = () => {
    row.push(field);
    field = '';
    fieldStart = true;
    afterQuote = false;
    warnedAfterQuote = false;
  };
  const pushRecord = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (i < s.length) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        afterQuote = true;
        fieldStart = false;
        i += 1;
        continue;
      }
      if (ch === '\n') {
        field += '\n';
        line += 1;
        i += 1;
        continue;
      }
      if (ch === '\r') {
        if (s[i + 1] === '\n') {
          field += '\r\n';
          i += 2;
        } else {
          field += '\r';
          i += 1;
        }
        line += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && fieldStart) {
      inQuotes = true;
      quotedFieldStartLine = line;
      fieldStart = false;
      endedWithTerminator = false;
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      const isCrLf = ch === '\r' && s[i + 1] === '\n';
      if (firstTerminator === null) {
        if (isCrLf) firstTerminator = '\r\n';
        else if (ch === '\r') firstTerminator = '\r';
        else firstTerminator = '\n';
      }
      pushRecord();
      endedWithTerminator = true;
      line += 1;
      i += isCrLf ? 2 : 1;
      continue;
    }

    if (ch === delimiter) {
      pushField();
      endedWithTerminator = false;
      i += 1;
      continue;
    }

    if (afterQuote && !warnedAfterQuote) {
      warnings.push({ code: 'TEXT_AFTER_QUOTE', row: rows.length + 1 });
      warnedAfterQuote = true;
    }
    field += ch;
    fieldStart = false;
    endedWithTerminator = false;
    i += 1;
  }

  let error = null;
  if (inQuotes) {
    error = { code: 'UNCLOSED_QUOTE', line: quotedFieldStartLine };
  } else if (field !== '' || row.length > 0) {
    pushRecord();
  }

  if (!error) {
    const width = rows.length > 0 ? rows[0].length : 0;
    for (let r = 1; r < rows.length; r += 1) {
      if (rows[r].length !== width) warnings.push({ code: 'RAGGED_ROW', row: r + 1 });
    }
  }

  return {
    rows,
    lineEnding: firstTerminator || lineEndingOf(s),
    trailingNewline: error ? false : endedWithTerminator,
    warnings,
    error,
  };
}

export function needsQuotes(value, delimiter = ',') {
  const s = String(value == null ? '' : value);
  return s.includes(delimiter) || s.includes('"') || s.includes('\r') || s.includes('\n');
}

export function serializeCsv(rows, options) {
  const { delimiter = ',', lineEnding = '\n', trailingNewline = false } = options || {};
  if (!rows || rows.length === 0) return '';
  const text = rows
    .map((r) =>
      r
        .map((value) => {
          const s = String(value == null ? '' : value);
          return needsQuotes(s, delimiter) ? '"' + s.replaceAll('"', '""') + '"' : s;
        })
        .join(delimiter),
    )
    .join(lineEnding);
  return trailingNewline ? text + lineEnding : text;
}
