// Person-name detection: tokens, cue phrases, sign-off lines, known names,
// and lexicon pairs with the place-name guard.

const TOKEN_RE = /\p{L}(?:[\p{L}\p{M}'’-]*[\p{L}\p{M}])?/gu;

const GROUP_METHOD = {
  greeting: 'names:greeting',
  signoff: 'names:signoff',
  thanks: 'names:signoff',
  introStrong: 'names:intro',
  label: 'names:label',
  relation: 'names:relation',
  title: 'names:title',
};

const GROUP_LABEL = {
  greeting: 'name after a greeting such as "Hi"',
  signoff: 'name after a sign-off such as "Thanks,"',
  thanks: 'name after a sign-off such as "Thanks,"',
  introStrong: 'name after "my name is" or "this is"',
  label: 'name after a label such as "Name:"',
  relation: 'name after words such as "spoke to"',
  title: 'name after a title such as "Mr"',
};

const SEP_SOURCE = {
  greeting: ',?[ \\t]+',
  comma: '[ \\t]*,[ \\t]*',
  space: '[ \\t]+',
  colon: '[ \\t]*:[ \\t]*',
  title: '\\.?[ \\t]+',
};

const SIGN_OFF_LINE_LABEL = 'name on the line after a sign-off';
const KNOWN_LABEL = 'name that also appears in a name column';
const PAIR_LABEL = 'first name followed by a surname';
const PAIR_COMMON_LABEL = 'name followed by a common surname';
const SINGLE_LABEL = 'common first name';
const SINGLE_RISKY_LABEL = 'common first name that is also an ordinary word';

export function tokenize(text) {
  const out = [];
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    let t = m[0];
    let e = m.index + t.length;
    if (t.length > 2 && (t.endsWith("'s") || t.endsWith('’s'))) {
      t = t.slice(0, -2);
      e -= 2;
    }
    out.push({
      t,
      s: m.index,
      e,
      key: nameKey(t),
    });
  }
  return out;
}

// Lexicon key: lower case, accents removed, apostrophes and hyphens dropped.
export function nameKey(t) {
  return String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’-]/g, '');
}

export function isTitle(t) {
  return typeof t === 'string' && t.length >= 2 && /^\p{Lu}/u.test(t) && /\p{Ll}/u.test(t);
}

// One shared empty array so the default `knownNames = []` path hits the memo
// instead of keying a fresh array literal on every call.
const EMPTY_KNOWN_NAMES = Object.freeze([]);

// Memoized per identity of the knownNames array: a CSV scan hands the same
// array to every cell, so the sets are built once instead of per cell (the
// quadratic that made large files crawl).
const KNOWN_SETS_CACHE = new WeakMap();
let knownSetsBuilds = 0;

// Test-only counters: how many times the sets were actually built.
export function __knownSetsBuilds() {
  return knownSetsBuilds;
}

export function __resetKnownSetsBuilds() {
  knownSetsBuilds = 0;
}

export function knownNameSets(knownNames, minPartLength = 3) {
  const arr = Array.isArray(knownNames) ? knownNames : EMPTY_KNOWN_NAMES;
  const key = arr.length === 0 ? EMPTY_KNOWN_NAMES : arr;
  let byMin = KNOWN_SETS_CACHE.get(key);
  if (!byMin) {
    byMin = new Map();
    KNOWN_SETS_CACHE.set(key, byMin);
  }
  const cached = byMin.get(minPartLength);
  if (cached) return cached;

  const full = new Set();
  const parts = new Set();
  for (const raw of arr) {
    const value = String(raw ?? '').trim();
    if (!value) continue;
    const toks = tokenize(value);
    if (toks.length >= 2) full.add(toks.map((t) => t.key).join(' '));
    for (const tok of toks) {
      if (tok.key.length >= minPartLength) parts.add(tok.key);
    }
  }
  const sets = Object.freeze({ full, parts });
  byMin.set(minPartLength, sets);
  knownSetsBuilds += 1;
  return sets;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cueSource(cue) {
  return escapeRegExp(cue).replace(/'/g, "['’]").replace(/ +/g, '[ \\t]+');
}

function cueAlternation(cues) {
  return [...cues]
    .sort((a, b) => b.length - a.length)
    .map(cueSource)
    .join('|');
}

const REGEX_CACHE = new WeakMap();

function cueRegexes(R) {
  let cached = REGEX_CACHE.get(R);
  if (cached) return cached;
  cached = {};
  for (const [group, def] of Object.entries(R.names.cueGroups || {})) {
    const sep = SEP_SOURCE[def.sep] || SEP_SOURCE.space;
    const source =
      '(?<!\\p{L})(' + cueAlternation(def.cues) + ')(?!\\p{L})' + sep;
    const flags = group === 'title' ? 'gu' : 'giu';
    cached[group] = new RegExp(source, flags);
  }
  const signoffCues = cueAlternation(R.names.signoffLine || []);
  cached.signoffLine = new RegExp(
    '^[ \\t]*(?:' + signoffCues + ')[ \\t]*[,!.]?[ \\t]*$',
    'i'
  );
  REGEX_CACHE.set(R, cached);
  return cached;
}

function adjacent(a, b, text) {
  if (b.s !== a.e + 1) return false;
  const gap = text[a.e];
  return gap === ' ' || gap === '\t' || gap === '\u00a0';
}

function sentenceInitial(text, pos) {
  let i = pos - 1;
  const skip = new Set([' ', '\t', '"', "'", '“', '‘', '(', '[']);
  while (i >= 0 && skip.has(text[i])) i -= 1;
  if (i < 0) return true;
  return '.!?:;\n\r'.includes(text[i]);
}

export function detectNames(text, R, knownNames = [], knownSets = null) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const N = R.names;
  const lex = R.lex;
  const maxTokens = N.maxTokens || 3;
  const minPart = N.minPartLength ?? 3;
  const sets =
    knownSets && knownSets.full instanceof Set && knownSets.parts instanceof Set
      ? knownSets
      : knownNameSets(knownNames, minPart);
  const { full, parts } = sets;
  const tokens = tokenize(text);
  if (tokens.length === 0) return [];
  const byStart = new Map();
  tokens.forEach((tok, i) => {
    if (!byStart.has(tok.s)) byStart.set(tok.s, i);
  });

  const isNameToken = (tok) =>
    isTitle(tok.t) &&
    !N.stop.has(tok.key) &&
    (lex.first.has(tok.key) ||
      lex.last.has(tok.key) ||
      parts.has(tok.key) ||
      !lex.common.has(tok.key));

  const runAt = (i) => {
    if (i < 0 || i >= tokens.length) return null;
    if (!isNameToken(tokens[i])) return null;
    let last = i;
    let count = 1;
    while (count < maxTokens && last + 1 < tokens.length) {
      const a = tokens[last];
      const b = tokens[last + 1];
      if (!adjacent(a, b, text)) break;
      if (!isNameToken(b)) break;
      last += 1;
      count += 1;
    }
    return { startToken: i, endToken: last, start: tokens[i].s, end: tokens[last].e };
  };

  const risky = (key) => lex.ambiguous.has(key) || lex.common.has(key);

  const out = [];

  const pushRun = (run, confidence, method, label) => {
    out.push({
      type: 'NAME',
      start: run.start,
      end: run.end,
      value: text.slice(run.start, run.end),
      confidence,
      method,
      label,
    });
  };

  const strongConfidence = (firstKey) =>
    lex.first.has(firstKey) || lex.last.has(firstKey) || parts.has(firstKey)
      ? 'high'
      : 'medium';

  // Rule 1: cue phrases.
  const regexes = cueRegexes(R);
  for (const [group, def] of Object.entries(N.cueGroups || {})) {
    const re = regexes[group];
    if (!re) continue;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[0] === '') {
        re.lastIndex += 1;
        continue;
      }
      const end = m.index + m[0].length;
      const idx = byStart.get(end);
      if (idx === undefined) continue;
      const run = runAt(idx);
      if (!run) continue;
      const firstKey = tokens[run.startToken].key;
      let confidence;
      if (group === 'introStrong') {
        const cue = String(m[1] || '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
        if (N.weakIntro.has(cue)) {
          if (!(lex.first.has(firstKey) || parts.has(firstKey))) continue;
          confidence = 'high';
        } else {
          confidence = strongConfidence(firstKey);
        }
      } else if (group === 'thanks') {
        if (!(lex.first.has(firstKey) || parts.has(firstKey))) continue;
        confidence = 'high';
      } else if (group === 'label' || group === 'relation') {
        confidence =
          lex.first.has(firstKey) || parts.has(firstKey) ? 'high' : 'low';
      } else {
        confidence = strongConfidence(firstKey);
      }
      pushRun(run, confidence, GROUP_METHOD[group], GROUP_LABEL[group]);
    }
  }

  // Rule 2: a name on the line after a sign-off line.
  const lines = [];
  {
    let pos = 0;
    for (const raw of text.split('\n')) {
      const content = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      lines.push({ start: pos, content });
      pos += raw.length + 1;
    }
  }
  for (let li = 0; li < lines.length; li += 1) {
    if (!regexes.signoffLine.test(lines[li].content)) continue;
    let ni = li + 1;
    if (ni >= lines.length) continue;
    if (/^[ \t]*$/.test(lines[ni].content)) ni += 1;
    if (ni >= lines.length) continue;
    const line = lines[ni];
    const content = line.content;
    let k = 0;
    while (k < content.length && (content[k] === ' ' || content[k] === '\t')) k += 1;
    if (content[k] === '-') {
      k += 1;
      if (content[k] === '-') k += 1;
      while (k < content.length && (content[k] === ' ' || content[k] === '\t')) k += 1;
    } else if (content[k] === '–' || content[k] === '—') {
      k += 1;
      while (k < content.length && (content[k] === ' ' || content[k] === '\t')) k += 1;
    }
    const idx = byStart.get(line.start + k);
    if (idx === undefined) continue;
    const run = runAt(idx);
    if (!run) continue;
    const lineEnd = line.start + content.length;
    const rest = text.slice(run.end, lineEnd);
    const accepted =
      rest === '' || rest.startsWith(',') || /^[ \t]+[|(–—-]/.test(rest);
    if (!accepted) continue;
    pushRun(
      run,
      strongConfidence(tokens[run.startToken].key),
      'names:signoff-line',
      SIGN_OFF_LINE_LABEL
    );
  }

  // Rule 3a: known full names, any letter case.
  let i = 0;
  while (i < tokens.length) {
    let matched = 0;
    for (const len of [4, 3, 2]) {
      if (i + len > tokens.length) continue;
      let ok = true;
      for (let j = i; j < i + len - 1; j += 1) {
        if (!/^[ \t]+$/.test(text.slice(tokens[j].e, tokens[j + 1].s))) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const keys = tokens.slice(i, i + len).map((t) => t.key);
      if (full.has(keys.join(' '))) {
        const start = tokens[i].s;
        const end = tokens[i + len - 1].e;
        out.push({
          type: 'NAME',
          start,
          end,
          value: text.slice(start, end),
          confidence: 'high',
          method: 'names:known',
          label: KNOWN_LABEL,
        });
        matched = len;
        break;
      }
    }
    i += matched || 1;
  }

  // Rule 3b: known name parts.
  for (const tok of tokens) {
    if (!isTitle(tok.t) || N.stop.has(tok.key)) continue;
    if (!parts.has(tok.key)) continue;
    if (!risky(tok.key)) {
      out.push({
        type: 'NAME',
        start: tok.s,
        end: tok.e,
        value: text.slice(tok.s, tok.e),
        confidence: 'high',
        method: 'names:known',
        label: KNOWN_LABEL,
      });
    } else if (!sentenceInitial(text, tok.s)) {
      out.push({
        type: 'NAME',
        start: tok.s,
        end: tok.e,
        value: text.slice(tok.s, tok.e),
        confidence: 'medium',
        method: 'names:known',
        label: KNOWN_LABEL,
      });
    }
  }

  // Rule 4: lexicon pairs and singles with the place-name guard.
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const tok = tokens[idx];
    if (!isTitle(tok.t) || N.stop.has(tok.key)) continue;
    const prev = tokens[idx - 1];
    if (prev && adjacent(prev, tok, text) && N.notFirst.has(prev.key)) continue;

    if (lex.first.has(tok.key)) {
      const next = tokens[idx + 1];
      let paired = false;
      if (
        next &&
        adjacent(tok, next, text) &&
        isTitle(next.t) &&
        !N.stop.has(next.key)
      ) {
        const nextOk = lex.ambiguous.has(tok.key)
          ? lex.last.has(next.key)
          : lex.last.has(next.key) || !lex.common.has(next.key);
        if (nextOk) {
          let endTok = next;
          const third = tokens[idx + 2];
          if (
            third &&
            adjacent(next, third, text) &&
            isTitle(third.t) &&
            lex.last.has(third.key) &&
            !N.stop.has(third.key)
          ) {
            endTok = third;
          }
          out.push({
            type: 'NAME',
            start: tok.s,
            end: endTok.e,
            value: text.slice(tok.s, endTok.e),
            confidence: 'medium',
            method: 'names:pair',
            label: PAIR_LABEL,
          });
          paired = true;
        }
      }
      void paired;
      if (!lex.ambiguous.has(tok.key)) {
        out.push({
          type: 'NAME',
          start: tok.s,
          end: tok.e,
          value: text.slice(tok.s, tok.e),
          confidence: 'medium',
          method: 'names:single',
          label: SINGLE_LABEL,
        });
      } else if (!sentenceInitial(text, tok.s)) {
        out.push({
          type: 'NAME',
          start: tok.s,
          end: tok.e,
          value: text.slice(tok.s, tok.e),
          confidence: 'low',
          method: 'names:single',
          label: SINGLE_RISKY_LABEL,
        });
      }
    } else if (!lex.common.has(tok.key) && !N.notFirst.has(tok.key)) {
      const next = tokens[idx + 1];
      if (
        next &&
        adjacent(tok, next, text) &&
        isTitle(next.t) &&
        lex.last.has(next.key) &&
        !N.stop.has(next.key)
      ) {
        let endTok = next;
        const third = tokens[idx + 2];
        if (
          third &&
          adjacent(next, third, text) &&
          isTitle(third.t) &&
          lex.last.has(third.key) &&
          !N.stop.has(third.key)
        ) {
          endTok = third;
        }
        out.push({
          type: 'NAME',
          start: tok.s,
          end: endTok.e,
          value: text.slice(tok.s, endTok.e),
          confidence: 'medium',
          method: 'names:pair',
          label: PAIR_COMMON_LABEL,
        });
      }
    }
  }

  return out;
}
