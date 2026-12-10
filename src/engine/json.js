// Strict JSON / JSON Lines tokenizer that records string and number literals.

const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const isDigit = (c) => c >= '0' && c <= '9';
const isHex = (c) => /[0-9a-fA-F]/.test(c);

function positionOf(text, offset) {
  const at = Math.min(Math.max(offset, 0), text.length);
  let line = 1;
  for (let k = 0; k < at; k += 1) {
    if (text.charCodeAt(k) === 10) line += 1;
  }
  const prevBreak = at === 0 ? -1 : text.lastIndexOf('\n', at - 1);
  const column = at - prevBreak;
  return { line, column };
}

function fail(p, offset, message) {
  const err = { code: 'BAD_JSON', ...positionOf(p.src, offset), message };
  const wrapped = new Error(message);
  wrapped.badJson = err;
  throw wrapped;
}

function skipWs(p) {
  while (p.i < p.limit && isWs(p.src[p.i])) p.i += 1;
}

function parseKeyword(p, word) {
  for (let k = 0; k < word.length; k += 1) {
    if (p.i + k >= p.limit) fail(p, p.i + k, 'Unexpected end of file');
    if (p.src[p.i + k] !== word[k]) fail(p, p.i + k, `Unexpected character "${p.src[p.i + k]}"`);
  }
  p.i += word.length;
}

function parseString(p, path, record, push, pushKey) {
  const start = p.i;
  p.i += 1;
  let value = '';
  for (;;) {
    if (p.i >= p.limit) fail(p, p.i, 'Unterminated string');
    const ch = p.src[p.i];
    if (ch === '"') {
      p.i += 1;
      break;
    }
    if (ch === '\\') {
      p.i += 1;
      if (p.i >= p.limit) fail(p, p.i, 'Unterminated string');
      const e = p.src[p.i];
      if (e === '"' || e === '\\' || e === '/') value += e;
      else if (e === 'b') value += '\b';
      else if (e === 'f') value += '\f';
      else if (e === 'n') value += '\n';
      else if (e === 'r') value += '\r';
      else if (e === 't') value += '\t';
      else if (e === 'u') {
        let hex = '';
        for (let k = 1; k <= 4; k += 1) {
          const h = p.src[p.i + k];
          if (p.i + k >= p.limit) fail(p, p.i + k, 'Unexpected end of file');
          if (!isHex(h)) fail(p, p.i + k, `Unexpected character "${h}"`);
          hex += h;
        }
        value += String.fromCharCode(parseInt(hex, 16));
        p.i += 4;
      } else {
        fail(p, p.i, `Unexpected character "${e}"`);
      }
      p.i += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') fail(p, p.i, 'Line break inside a string');
    value += ch;
    p.i += 1;
  }
  if (push) {
    p.literals.push({ kind: 'string', start, end: p.i, value, path, record });
  }
  if (pushKey) {
    p.keys.push({ start, end: p.i, value, path, record });
  }
  return value;
}

function parseNumber(p, path, record) {
  const start = p.i;
  if (p.src[p.i] === '-') {
    p.i += 1;
    if (p.i >= p.limit || !isDigit(p.src[p.i])) fail(p, start, 'Invalid number');
  }
  if (p.i < p.limit && p.src[p.i] === '0') {
    p.i += 1;
  } else if (p.i < p.limit && p.src[p.i] >= '1' && p.src[p.i] <= '9') {
    p.i += 1;
    while (p.i < p.limit && isDigit(p.src[p.i])) p.i += 1;
  } else {
    fail(p, start, 'Invalid number');
  }
  if (p.i < p.limit && isDigit(p.src[p.i])) fail(p, start, 'Invalid number');
  if (p.i < p.limit && p.src[p.i] === '.') {
    p.i += 1;
    if (p.i >= p.limit || !isDigit(p.src[p.i])) fail(p, start, 'Invalid number');
    while (p.i < p.limit && isDigit(p.src[p.i])) p.i += 1;
  }
  if (p.i < p.limit && (p.src[p.i] === 'e' || p.src[p.i] === 'E')) {
    p.i += 1;
    if (p.i < p.limit && (p.src[p.i] === '+' || p.src[p.i] === '-')) p.i += 1;
    if (p.i >= p.limit || !isDigit(p.src[p.i])) fail(p, start, 'Invalid number');
    while (p.i < p.limit && isDigit(p.src[p.i])) p.i += 1;
  }
  const end = p.i;
  p.literals.push({
    kind: 'number',
    start,
    end,
    value: p.src.slice(start, end),
    path,
    record,
  });
}

function parseValue(p, path, record) {
  skipWs(p);
  if (p.i >= p.limit) fail(p, p.i, 'Unexpected end of file');
  const c = p.src[p.i];
  if (c === '{') return parseObject(p, path, record);
  if (c === '[') return parseArray(p, path, record);
  if (c === '"') return parseString(p, path, record, true);
  if (c === 't') return parseKeyword(p, 'true');
  if (c === 'f') return parseKeyword(p, 'false');
  if (c === 'n') return parseKeyword(p, 'null');
  if (c === '-' || isDigit(c)) return parseNumber(p, path, record);
  return fail(p, p.i, `Unexpected character "${c}"`);
}

function parseObject(p, path, record) {
  p.i += 1;
  skipWs(p);
  if (p.i < p.limit && p.src[p.i] === '}') {
    p.i += 1;
    return;
  }
  for (;;) {
    skipWs(p);
    if (p.i >= p.limit) fail(p, p.i, 'Unexpected end of file');
    if (p.src[p.i] !== '"') fail(p, p.i, 'Expected a property name');
    const key = parseString(p, path, record, false, p.wantKeys);
    skipWs(p);
    if (p.i >= p.limit) fail(p, p.i, 'Unexpected end of file');
    if (p.src[p.i] !== ':') fail(p, p.i, 'Expected ":"');
    p.i += 1;
    skipWs(p);
    parseValue(p, path === '' ? key : `${path}.${key}`, record);
    skipWs(p);
    if (p.i >= p.limit) fail(p, p.i, 'Unexpected end of file');
    const c = p.src[p.i];
    if (c === '}') {
      p.i += 1;
      return;
    }
    if (c === ',') {
      p.i += 1;
      continue;
    }
    fail(p, p.i, 'Expected "," or "}"');
  }
}

function parseArray(p, path, record) {
  p.i += 1;
  skipWs(p);
  if (p.i < p.limit && p.src[p.i] === ']') {
    p.i += 1;
    return;
  }
  for (;;) {
    parseValue(p, `${path}[]`, record);
    skipWs(p);
    if (p.i >= p.limit) fail(p, p.i, 'Unexpected end of file');
    const c = p.src[p.i];
    if (c === ',') {
      p.i += 1;
      skipWs(p);
      continue;
    }
    if (c === ']') {
      p.i += 1;
      return;
    }
    fail(p, p.i, 'Expected "," or "]"');
  }
}

function parseJsonDocument(p) {
  skipWs(p);
  if (p.i >= p.limit) fail(p, 0, 'Empty file');
  let records = 1;
  if (p.src[p.i] === '[') {
    p.i += 1;
    skipWs(p);
    if (p.i < p.limit && p.src[p.i] === ']') {
      p.i += 1;
      records = 0;
    } else {
      let rec = 1;
      for (;;) {
        parseValue(p, '', rec);
        rec += 1;
        skipWs(p);
        if (p.i >= p.limit) fail(p, p.i, 'Unexpected end of file');
        const c = p.src[p.i];
        if (c === ',') {
          p.i += 1;
          skipWs(p);
          continue;
        }
        if (c === ']') {
          p.i += 1;
          break;
        }
        fail(p, p.i, 'Expected "," or "]"');
      }
      records = rec - 1;
    }
  } else {
    parseValue(p, '', 1);
  }
  skipWs(p);
  if (p.i < p.limit) fail(p, p.i, 'Unexpected text after the JSON value');
  return { literals: p.literals, records, keys: p.keys };
}

function parseJsonLines(p) {
  const src = p.src;
  const lines = [];
  let start = 0;
  for (let k = 0; k < src.length; k += 1) {
    if (src[k] === '\n') {
      lines.push({ start, end: k });
      start = k + 1;
    }
  }
  lines.push({ start, end: src.length });

  let records = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let blank = true;
    for (let k = line.start; k < line.end; k += 1) {
      const c = src[k];
      if (c !== ' ' && c !== '\t' && c !== '\r') {
        blank = false;
        break;
      }
    }
    if (blank) continue;
    records += 1;
    p.i = line.start;
    p.limit = line.end;
    parseValue(p, '', index + 1);
    skipWs(p);
    if (p.i < p.limit) fail(p, p.i, 'Unexpected text after the record');
  }
  if (records === 0) fail(p, 0, 'Empty file');
  return { literals: p.literals, records, keys: p.keys };
}

export function parseJsonLiterals(text, kind, opts = {}) {
  const src = String(text == null ? '' : text);
  const wantKeys = Boolean(opts && opts.keys);
  const p = { src, i: 0, limit: src.length, literals: [], keys: [], wantKeys };
  try {
    const out = kind === 'jsonl' ? parseJsonLines(p) : parseJsonDocument(p);
    if (!wantKeys) delete out.keys;
    return out;
  } catch (err) {
    if (err && err.badJson) return { error: err.badJson };
    throw err;
  }
}

export function writeJson(
  text,
  literals,
  replacements,
  keys = [],
  keyReplacements = new Map(),
  rawReplacements = new Map()
) {
  const src = String(text == null ? '' : text);
  const map = replacements instanceof Map ? replacements : new Map();
  const keyMap = keyReplacements instanceof Map ? keyReplacements : new Map();
  const rawMap = rawReplacements instanceof Map ? rawReplacements : new Map();
  const list = Array.isArray(literals) ? literals : [];
  const keyList = Array.isArray(keys) ? keys : [];
  const spans = [];
  for (let i = 0; i < list.length; i += 1) {
    const lit = list[i];
    let next;
    if (rawMap.has(i)) {
      next = String(rawMap.get(i));
    } else if (map.has(i)) {
      next = JSON.stringify(map.get(i));
    } else {
      next = src.slice(lit.start, lit.end);
    }
    spans.push({ start: lit.start, end: lit.end, next });
  }
  for (let k = 0; k < keyList.length; k += 1) {
    const key = keyList[k];
    spans.push({
      start: key.start,
      end: key.end,
      next: keyMap.has(k) ? JSON.stringify(keyMap.get(k)) : src.slice(key.start, key.end),
    });
  }
  spans.sort((a, b) => a.start - b.start);
  let out = '';
  let prev = 0;
  for (const span of spans) {
    if (span.start < prev) continue;
    out += src.slice(prev, span.start);
    out += span.next;
    prev = span.end;
  }
  out += src.slice(prev);
  return out;
}

export function fieldHeader(path) {
  return String(path == null ? '' : path).split('[]').join('').split('.').join(' ');
}
