import { detectPatterns, luhnValid } from './detect.js';

const MONTHS =
  'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec';

function asString(v) {
  return v == null ? '' : String(v);
}

export function normalizeHeader(h) {
  return asString(h)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isEmptyValue(v, R) {
  const value = asString(v).trim().toLowerCase();
  const list = (R && R.columns && R.columns.emptyValues) || [];
  return list.includes(value);
}

export function sampleValues(values, R) {
  const list = Array.isArray(values) ? values : [];
  const size = (R && R.columns && R.columns.sampleSize) || 200;
  const out = [];
  for (const raw of list) {
    if (out.length >= size) break;
    const value = asString(raw).trim();
    if (isEmptyValue(value, R)) continue;
    out.push(value);
  }
  return out;
}

function tokensOf(normalized) {
  return normalized.split(' ').filter(Boolean);
}

function containsContiguous(tokens, sub) {
  if (sub.length === 0 || sub.length > tokens.length) return -1;
  for (let i = 0; i + sub.length <= tokens.length; i += 1) {
    let ok = true;
    for (let j = 0; j < sub.length; j += 1) {
      if (tokens[i + j] !== sub[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function betterScore(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export function matchHeader(header, R) {
  if (header == null) return null;
  const tokens = tokensOf(normalizeHeader(header));
  if (tokens.length === 0) return null;
  const typesConf = (R && R.columns && R.columns.types) || {};
  const catalog = (R && R.catalog) || [];
  let best = null;
  for (const entry of catalog) {
    const conf = typesConf[entry.type];
    if (!conf) continue;
    const excludes = (conf.exclude || []).map((p) => tokensOf(normalizeHeader(p)));
    if (excludes.some((ex) => containsContiguous(tokens, ex) >= 0)) continue;
    const groups = [
      ['strong', conf.strong || []],
      ['weak', conf.weak || []],
    ];
    for (const [strength, phrases] of groups) {
      for (const phrase of phrases) {
        const sub = tokensOf(normalizeHeader(phrase));
        const at = containsContiguous(tokens, sub);
        if (at < 0) continue;
        const endsAtLast = at + sub.length === tokens.length ? 1 : 0;
        const score = [endsAtLast, sub.length, -entry.priority];
        if (!best || betterScore(score, best.score)) {
          best = { type: entry.type, strength, phrase, score };
        }
      }
    }
  }
  if (!best) return null;
  return { type: best.type, strength: best.strength, phrase: best.phrase };
}

function nameKey(token) {
  return asString(token)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['\u2019.-]/g, '');
}

export function nameShape(value, R) {
  const trimmed = asString(value).trim();
  if (trimmed.length === 0 || trimmed.length > 60) return false;
  const parts = trimmed.split(/\s+/);
  if (parts.length < 1 || parts.length > 4) return false;
  if (!parts.every((p) => /^\p{L}[\p{L}\p{M}'\u2019.-]*$/u.test(p))) return false;
  if (!parts.some((p) => (p.match(/\p{L}/gu) || []).length >= 2)) return false;
  const stop = (R && R.names && R.names.stop) || new Set();
  if (stop.has(nameKey(parts[0]))) return false;
  const first = (R && R.lex && R.lex.first) || new Set();
  const last = (R && R.lex && R.lex.last) || new Set();
  const common = (R && R.lex && R.lex.common) || new Set();
  const allCommonOnly = parts.every((p) => {
    const k = nameKey(p);
    return common.has(k) && !first.has(k) && !last.has(k);
  });
  if (allCommonOnly) return false;
  return true;
}

export function coveredBy(type, value, R) {
  const text = asString(value);
  if (text.length === 0) return false;
  const coverRatio = (R && R.columns && R.columns.coverRatio) || 0.8;
  let dets = [];
  try {
    dets = detectPatterns(text, R);
  } catch {
    return false;
  }
  return dets.some((d) => d.type === type && d.end - d.start >= coverRatio * text.length);
}

const US_ZIP = /^\d{5}(?:-\d{4})?$/;
const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i;
const DOB_NUMERIC = /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/;
const DOB_MONTH = new RegExp(
  `^(?:(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4})$`,
  'i'
);

function digitsOf(v) {
  return (asString(v).match(/\d/g) || []).length;
}

function valueTestOk(type, value, R) {
  const v = asString(value).trim();
  if (v.length === 0) return false;
  switch (type) {
    case 'EMAIL':
    case 'IP':
      return coveredBy(type, v, R);
    case 'POSTCODE':
      return US_ZIP.test(v) || UK_POSTCODE.test(v);
    case 'DOB':
      return DOB_NUMERIC.test(v) || DOB_MONTH.test(v);
    case 'CARD_NUMBER': {
      if (!/^[\d\s-]+$/.test(v)) return false;
      const n = digitsOf(v);
      return n >= 13 && n <= 19 && luhnValid(v.replace(/\D/g, ''));
    }
    case 'CARD_EXPIRY':
      return /^(?:0?[1-9]|1[0-2]) ?[/-] ?(?:\d{2}|\d{4})$/.test(v);
    case 'CARD_CVV':
      return /^\d{3,4}$/.test(v);
    case 'PIN':
      return /^\d{4,8}$/.test(v);
    case 'BANK_ACCOUNT': {
      if (!/^[\d\s-]+$/.test(v)) return false;
      const n = digitsOf(v);
      return n >= 6 && n <= 17;
    }
    case 'BANK_CODE':
      return /^\d{9}$/.test(v) || /^\d{2}-?\d{2}-?\d{2}$/.test(v);
    case 'IBAN':
      return /^[A-Z]{2}\d{2}[A-Z0-9 ]{11,40}$/i.test(v);
    case 'SSN':
      return /^\d{3}-?\d{2}-?\d{4}$/.test(v);
    case 'NINO':
      return /^[A-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]$/i.test(v);
    case 'PHONE': {
      if (!/^\+?[\d\s().-]{7,24}$/.test(v)) return false;
      const n = digitsOf(v);
      if (n < 10 || n > 15) return false;
      // A bare run of digits is a phone number only at a phone number's length.
      if (/^\d+$/.test(v)) return n === 10 || (n === 11 && (v[0] === '1' || v[0] === '0'));
      return true;
    }
    case 'URL':
      return /^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,24}(?::\d{2,5})?(?:[/?#]\S*)?$/i.test(v);
    case 'GIFT_CARD': {
      if (!/^[A-Z0-9 -]{8,30}$/i.test(v)) return false;
      return digitsOf(v) >= 4;
    }
    case 'NAME':
      return nameShape(v, R);
    default:
      return null;
  }
}

export function classifyColumn(header, values, R) {
  const match = header == null ? null : matchHeader(header, R);
  const sample = sampleValues(values, R);
  const conf = R && R.columns;
  if (match && sample.length > 0) {
    const tests = sample.map((v) => valueTestOk(match.type, v, R));
    const testable = tests.every((t) => t !== null);
    const ratio = testable ? tests.filter(Boolean).length / sample.length : null;
    if (match.strength === 'strong') {
      const strongRatio = conf.strongValueRatio;
      const confidence = ratio === null || ratio >= strongRatio ? 'high' : 'medium';
      return { mode: match.type, confidence, evidence: { header: match.phrase, ratio } };
    }
    if (ratio !== null && ratio >= conf.weakValueRatio) {
      return {
        mode: match.type,
        confidence: 'high',
        evidence: { header: match.phrase, ratio },
      };
    }
  }
  if (sample.length >= conf.valueOnlyMinSamples) {
    let best = null;
    for (const type of conf.valueOnlyTypes) {
      const share = sample.filter((v) => valueTestOk(type, v, R) === true).length / sample.length;
      if (best === null || share > best.share) best = { type, share };
    }
    if (best && best.share >= conf.valueOnlyRatio) {
      return {
        mode: best.type,
        confidence: 'high',
        evidence: { header: match ? match.phrase : null, ratio: best.share },
      };
    }
  }
  return {
    mode: 'TEXT',
    confidence: null,
    evidence: { header: match ? match.phrase : null, ratio: null },
  };
}

export function isPlaceHeader(header, R) {
  if (header == null) return false;
  const tokens = tokensOf(normalizeHeader(header));
  const list = (R && R.columns && R.columns.placeHeaders) || [];
  return list.some((p) => containsContiguous(tokens, tokensOf(normalizeHeader(p))) >= 0);
}

export function guessHeader(rows, R) {
  const list = Array.isArray(rows) ? rows : [];
  if (list.length < 2) return false;
  const first = list[0] || [];
  const seen = new Set();
  let repeated = false;
  let known = false;
  for (const raw of first) {
    const cell = asString(raw).trim();
    if (cell.length === 0) return false;
    if (/^[\d\s.,$€£%+-]+$/.test(cell)) return false;
    const key = cell.toLowerCase();
    if (seen.has(key)) repeated = true;
    seen.add(key);
    if (matchHeader(cell, R)) known = true;
    let dets = [];
    try {
      dets = detectPatterns(cell, R);
    } catch {
      dets = [];
    }
    if (dets.length > 0) return false;
  }
  return !repeated || known;
}

export function looksLikeHeaderOnly(row, R) {
  if (!Array.isArray(row) || row.length === 0) return false;
  const first = row.map((raw) => asString(raw).trim());
  if (first.some((cell) => cell.length === 0)) return false;
  if (first.some((cell) => /^[\d\s.,$€£%+-]+$/.test(cell))) return false;
  for (const cell of first) {
    let dets = [];
    try {
      dets = detectPatterns(cell, R);
    } catch {
      dets = [];
    }
    if (dets.length > 0) return false;
  }
  return first.some((cell) => matchHeader(cell, R) !== null);
}

export function headerGuess(rows, R) {
  return (
    guessHeader(rows, R) ||
    ((Array.isArray(rows) ? rows.length : 0) === 1 && looksLikeHeaderOnly(rows[0], R))
  );
}
