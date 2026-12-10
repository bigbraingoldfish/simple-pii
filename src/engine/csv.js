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

// A resumable RFC 4180 parser. `run` may return early at a deadline and be
// called again with the same text: every byte is consumed at most once and the
// output is identical to a single uninterrupted pass.
export function createCsvParser(delimiter = ',') {
  const state = {
    delimiter,
    text: '',
    i: 0,
    rows: [],
    warnings: [],
    row: [],
    field: '',
    fieldStart: true,
    afterQuote: false,
    warnedAfterQuote: false,
    inQuotes: false,
    quotedFieldStartLine: 1,
    line: 1,
    firstTerminator: null,
    endedWithTerminator: false,
    done: false,
    checks: 0,
  };

  const pushField = () => {
    state.row.push(state.field);
    state.field = '';
    state.fieldStart = true;
    state.afterQuote = false;
    state.warnedAfterQuote = false;
  };
  const pushRecord = () => {
    pushField();
    state.rows.push(state.row);
    state.row = [];
  };

  function run(s, deadlineMs = Infinity, now = () => Date.now()) {
    const text = String(s == null ? '' : s);
    state.text = text;
    const stopAt = deadlineMs === Infinity ? Infinity : deadlineMs;
    while (state.i < text.length) {
      // Deadline is checked only here, at the top of a token, so resumption
      // never splits "" or \r\n.
      if (stopAt !== Infinity) {
        state.checks += 1;
        if ((state.checks & 1023) === 0 && now() >= stopAt) {
          return { done: false, index: state.i };
        }
      }
      const i = state.i;
      const ch = text[i];
      if (state.inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            state.field += '"';
            state.i += 2;
            continue;
          }
          state.inQuotes = false;
          state.afterQuote = true;
          state.fieldStart = false;
          state.i += 1;
          continue;
        }
        if (ch === '\n') {
          state.field += '\n';
          state.line += 1;
          state.i += 1;
          continue;
        }
        if (ch === '\r') {
          if (text[i + 1] === '\n') {
            state.field += '\r\n';
            state.i += 2;
          } else {
            state.field += '\r';
            state.i += 1;
          }
          state.line += 1;
          continue;
        }
        state.field += ch;
        state.i += 1;
        continue;
      }

      if (ch === '"' && state.fieldStart) {
        state.inQuotes = true;
        state.quotedFieldStartLine = state.line;
        state.fieldStart = false;
        state.endedWithTerminator = false;
        state.i += 1;
        continue;
      }

      if (ch === '\r' || ch === '\n') {
        const isCrLf = ch === '\r' && text[i + 1] === '\n';
        if (state.firstTerminator === null) {
          if (isCrLf) state.firstTerminator = '\r\n';
          else if (ch === '\r') state.firstTerminator = '\r';
          else state.firstTerminator = '\n';
        }
        pushRecord();
        state.endedWithTerminator = true;
        state.line += 1;
        state.i += isCrLf ? 2 : 1;
        continue;
      }

      if (ch === state.delimiter) {
        pushField();
        state.endedWithTerminator = false;
        state.i += 1;
        continue;
      }

      if (state.afterQuote && !state.warnedAfterQuote) {
        state.warnings.push({ code: 'TEXT_AFTER_QUOTE', row: state.rows.length + 1 });
        state.warnedAfterQuote = true;
      }
      state.field += ch;
      state.fieldStart = false;
      state.endedWithTerminator = false;
      state.i += 1;
    }
    state.done = true;
    return { done: true, index: state.i };
  }

  function finish() {
    const { rows, warnings } = state;
    let error = null;
    if (state.inQuotes) {
      error = { code: 'UNCLOSED_QUOTE', line: state.quotedFieldStartLine };
    } else if (state.field !== '' || state.row.length > 0) {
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
      lineEnding: state.firstTerminator || lineEndingOf(state.text),
      trailingNewline: error ? false : state.endedWithTerminator,
      warnings,
      error,
    };
  }

  return { state, run, finish };
}

export function parseCsv(text, delimiter = ',') {
  const parser = createCsvParser(delimiter);
  parser.run(text, Infinity);
  return parser.finish();
}

export async function parseCsvAsync(text, delimiter = ',', { timeBudgetMs = 8, tick } = {}) {
  const parser = createCsvParser(delimiter);
  let done = false;
  while (!done) {
    const result = parser.run(text, Date.now() + timeBudgetMs);
    done = result.done;
    if (!done) {
      await (tick ? tick() : new Promise((resolve) => setTimeout(resolve, 0)));
    }
  }
  return parser.finish();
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
