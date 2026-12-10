import { CONF_RANK } from './rules.js';
import { detectNames } from './names.js';

export function luhnValid(digits) {
  if (typeof digits !== 'string' || !/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export function cardBrand(digits, brands) {
  if (!digits || !brands) return null;
  for (const brand of brands) {
    if (!brand.lengths.includes(digits.length)) continue;
    for (const [lo, hi] of brand.prefixes) {
      const len = String(lo).length;
      const n = Number(digits.slice(0, len));
      if (n >= lo && n <= hi) return brand.brand;
    }
  }
  return null;
}

export function ibanMod97(compact) {
  const s = String(compact).replace(/\s+/g, '');
  if (s.length < 5) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let numeric = '';
  for (const ch of moved.toUpperCase()) {
    if (ch >= '0' && ch <= '9') numeric += ch;
    else if (ch >= 'A' && ch <= 'Z') numeric += String(ch.charCodeAt(0) - 55);
    else return false;
  }
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + (ch.charCodeAt(0) - 48)) % 97;
  return rem === 1;
}

export function abaValid(d) {
  if (!/^\d{9}$/.test(String(d))) return false;
  const n = String(d).split('').map(Number);
  return (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])) % 10 === 0;
}

function digitsOf(value) {
  return String(value).replace(/\D/g, '');
}

function vNanp(cand) {
  let d = digitsOf(cand.value);
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  if (d.length !== 10) return null;
  if (!/[2-9]/.test(d[0]) || !/[2-9]/.test(d[3])) return null;
  return cand;
}

function vUkPhone(cand) {
  const v = cand.value;
  let d = digitsOf(v);
  if (v.startsWith('+44')) d = d.slice(2);
  else if (d.startsWith('0')) d = d.slice(1);
  if (d.length !== 10) return null;
  if (!/[123789]/.test(d[0])) return null;
  cand.confidence = v.startsWith('+44') || /\s/.test(v) ? 'high' : 'medium';
  return cand;
}

function vIpv6(cand) {
  const v = cand.value;
  if ((v.match(/::/g) || []).length > 1) return null;
  if (v.includes(':::')) return null;
  const hasDouble = v.includes('::');
  let groups = [];
  if (hasDouble) {
    const [left, right] = v.split('::');
    const l = left ? left.split(':') : [];
    const r = right ? right.split(':') : [];
    groups = [...l, ...r];
    if (groups.length > 7) return null;
  } else {
    if (v.startsWith(':') || v.endsWith(':')) return null;
    groups = v.split(':');
    if (groups.length !== 8) return null;
  }
  if (groups.length < 3) return null;
  for (const g of groups) {
    if (!/^[0-9A-Fa-f]{1,4}$/.test(g)) return null;
  }
  return cand;
}

function vCard(cand, R) {
  const d = digitsOf(cand.value);
  if (d.length < 13 || d.length > 19) return null;
  if (!luhnValid(d)) return null;
  cand.confidence = cardBrand(d, R.cardBrands) ? 'high' : 'medium';
  return cand;
}

function vCardNearMiss(cand) {
  const d = digitsOf(cand.value);
  if (d.length < 13 || d.length > 19) return null;
  if (luhnValid(d)) return null;
  cand.confidence = 'low';
  return cand;
}

function nonSpaceEnd(start, value, count) {
  let seen = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (!/\s/.test(value[i])) {
      seen += 1;
      if (seen === count) return start + i + 1;
    }
  }
  return start + value.length;
}

function vIban(cand, R) {
  const compact = cand.value.replace(/\s+/g, '');
  const country = compact.slice(0, 2);
  const known = R.ibanLengths[country];
  if (known) {
    if (compact.length < known) return null;
    if (!ibanMod97(compact.slice(0, known))) return null;
    cand.end = nonSpaceEnd(cand.start, cand.value, known);
    cand.value = cand.value.slice(0, cand.end - cand.start);
    cand.confidence = 'high';
    return cand;
  }
  if (compact.length < 15 || compact.length > 34) return null;
  if (!ibanMod97(compact)) return null;
  cand.confidence = 'medium';
  return cand;
}

function vAba(cand) {
  cand.confidence = abaValid(digitsOf(cand.value)) ? 'high' : 'medium';
  return cand;
}

function vSsn(cand) {
  const d = digitsOf(cand.value);
  if (d.length !== 9) return null;
  const area = d.slice(0, 3);
  const group = d.slice(3, 5);
  const serial = d.slice(5);
  if (area === '000' || area === '666' || Number(area) >= 900) return null;
  if (group === '00') return null;
  if (serial === '0000') return null;
  return cand;
}

function trimPassword(cand) {
  const trimmed = cand.value.replace(/[.,;:)\]}\'"]+$/, '');
  if (trimmed.length < 4) return null;
  cand.end = cand.start + trimmed.length;
  cand.value = trimmed;
  return cand;
}

function vPassword(cand) {
  return trimPassword(cand);
}

function vPasswordIs(cand) {
  const trimmed = trimPassword(cand);
  if (!trimmed) return null;
  if (!/[^A-Za-z]/.test(trimmed.value)) return null;
  return trimmed;
}

function vAddress(cand, R, match) {
  cand.confidence = match.indices && match.indices[1] !== undefined ? 'high' : 'medium';
  return cand;
}

function trimUrl(cand) {
  const trimmed = cand.value.replace(/[.,;:!?)]+$/, '');
  if (trimmed.length < 4) return null;
  cand.end = cand.start + trimmed.length;
  cand.value = trimmed;
  return cand;
}

function vUrl(cand) {
  return trimUrl(cand);
}

// A link whose site name or path holds a slug such as jane-doe or priya.tremblay: a first name and a surname.
function vPersonalUrl(cand, R) {
  if (!trimUrl(cand)) return null;
  const lex = R.lex;
  if (!lex) return null;
  const m = cand.value.match(/^(?:https?:\/\/)?(?:www\.)?([^/?#:]+)(?::\d+)?(.*)$/i);
  if (!m) return null;
  const segs = [m[1].split('.')[0], ...m[2].split(/[/?#&=]/)];
  for (const seg of segs) {
    const parts = seg.split(/[-_.+]/).filter(Boolean);
    if (parts.length < 2 || parts.length > 3) continue;
    if (!parts.every((p) => /^[A-Za-z]{2,}$/.test(p))) continue;
    const first = parts[0].toLowerCase();
    const last = parts[parts.length - 1].toLowerCase();
    const firstOk = lex.first.has(first);
    const lastOk = lex.last.has(last);
    if ((firstOk && (lastOk || !lex.common.has(last))) || (lastOk && !lex.common.has(first))) return cand;
  }
  return null;
}

const VALIDATORS = {
  nanp: vNanp,
  ukphone: vUkPhone,
  ipv6: vIpv6,
  card: vCard,
  cardNearMiss: vCardNearMiss,
  iban: vIban,
  aba: vAba,
  ssn: vSsn,
  password: vPassword,
  passwordIs: vPasswordIs,
  address: vAddress,
  url: vUrl,
  personalUrl: vPersonalUrl,
};

export function detectPatterns(text, R) {
  const found = [];
  for (const p of R.patterns) {
    const re = p.re;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[0] === '') {
        re.lastIndex += 1;
        continue;
      }
      const span = m.indices ? m.indices[p.group] : null;
      if (!span) continue;
      const [start, end] = span;
      let cand = {
        type: p.type,
        start,
        end,
        value: text.slice(start, end),
        confidence: p.confidence,
        method: 'pattern:' + p.id,
        label: p.label,
      };
      const fn = p.validate ? VALIDATORS[p.validate] : null;
      if (fn) {
        cand = fn(cand, R, m);
        if (!cand) continue;
      }
      found.push(cand);
    }
  }
  return found;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectTerms(text, terms) {
  const found = [];
  for (const term of terms || []) {
    const trimmed = String(term.text ?? '').trim();
    if (!trimmed) continue;
    const source =
      '(?<![A-Za-z0-9])' +
      escapeRegExp(trimmed).replace(/\s+/g, '\\s+') +
      '(?![A-Za-z0-9])';
    const re = new RegExp(source, 'gi');
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[0] === '') {
        re.lastIndex += 1;
        continue;
      }
      found.push({
        type: term.type,
        value: m[0],
        start: m.index,
        end: m.index + m[0].length,
        confidence: 'manual',
        method: 'term',
        label: 'a term you added',
      });
    }
  }
  return found;
}

function priorityOf(cand, R) {
  const entry = R.byType.get(cand.type);
  return entry ? entry.priority : Number.MAX_SAFE_INTEGER;
}

export function resolveOverlaps(cands, R) {
  const sorted = [...cands].sort((a, b) => {
    const ra = CONF_RANK[a.confidence] ?? 0;
    const rb = CONF_RANK[b.confidence] ?? 0;
    if (ra !== rb) return rb - ra;
    const la = a.end - a.start;
    const lb = b.end - b.start;
    if (la !== lb) return lb - la;
    const pa = priorityOf(a, R);
    const pb = priorityOf(b, R);
    if (pa !== pb) return pa - pb;
    return a.start - b.start;
  });
  const kept = [];
  for (const cand of sorted) {
    let overlaps = false;
    for (const k of kept) {
      if (cand.start < k.end && k.start < cand.end) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) kept.push(cand);
  }
  kept.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return priorityOf(a, R) - priorityOf(b, R);
  });
  return kept;
}

export function detectText(
  text,
  { R, knownNames = [], knownSets = null, terms = [], names = true }
) {
  const cands = [
    ...detectPatterns(text, R),
    ...(names ? detectNames(text, R, knownNames, knownSets) : []),
    ...detectTerms(text, terms),
  ];
  return resolveOverlaps(cands, R);
}

export function looksNonEnglish(text, R) {
  const lang = R.language;
  const sample = String(text ?? '').slice(0, lang.sampleChars);
  const letters = sample.match(/\p{L}/gu) || [];
  if (letters.length === 0) return false;
  const latin = letters.filter((ch) => /[A-Za-z\u00C0-\u024F]/.test(ch));
  if (1 - latin.length / letters.length >= lang.maxNonLatinLetterRatio) return true;
  const words = (sample.match(/[A-Za-z\u00C0-\u024F]+/g) || []).map((w) => w.toLowerCase());
  if (words.length < lang.minWords) return false;
  const stop = new Set(lang.stopwords);
  const known = words.filter((w) => stop.has(w)).length;
  return known / words.length < lang.minStopwordRatio;
}
