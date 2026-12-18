// INT-E4 round check: a seeded leak test.
//
// A deterministic generator (fixed seed, no Math.random / Date.now) plants 200+
// synthetic personal values of every type the shipped rules cover — emails in
// plain, [at]/[dot] and "at ... dot ..." form, phones on one line and split
// across a line break, dates of birth after a cue (and a few words after the
// cue), names in name columns and after cues (accented included), profile and
// personal links, cards, IBANs, IP addresses, street addresses, SSNs and NI
// numbers — plus 50+ clean decoys, across CSV, TSV, JSON, JSON Lines and text.
//
// Engine half: cleans each file with the same shared placeholder session and
// asserts every planted value was detected as its declared type, that none
// survives in the cleaned text or in either report, that no decoy is detected
// or changed, and that restore gives the file back byte for byte (on a
// restricted-free twin, since masked and removed values are permanent).
//
// Page half: drives the real page in a fresh context, decides every required
// item, downloads the cleaned file and both reports, copies the cleaned text,
// exports the rules file, reads every storage area, calls __pii.output(),
// restores each cleaned file through the Restore screen and compares bytes,
// and asserts zero network requests and zero console/page errors.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, decisionKey } from '../src/engine/scan.js';
import {
  createSession,
  reserveFrom,
  assignPlaceholders,
  renderDataset,
  restoreEntries,
} from '../src/engine/treat.js';
import { restoreDocument, restoreMapFromEntries } from '../src/engine/restore.js';
import { buildReport, reportMarkdown, sha256Hex, cleanName } from '../src/engine/report.js';
import { encodeText } from '../src/engine/text.js';
import { confirmKept } from './helpers/ui.js';
import { serializeCsv } from '../src/engine/csv.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const NOW = '2026-03-02T09:00:00.000Z';

const rulesJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
const lexiconJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/lexicon-en.json'), 'utf8'));
const R = compileRules(rulesJson, lexiconJson);

// ---------------------------------------------------------------------------
// Deterministic generation
// ---------------------------------------------------------------------------

const SEED = 0x9e4c0ffe;

function mulberry32(a) {
  let state = a >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stream(tag) {
  let h = SEED;
  for (let i = 0; i < tag.length; i += 1) {
    h = (Math.imul(h ^ tag.charCodeAt(i), 16777619) ^ i) >>> 0;
  }
  return mulberry32(h);
}

const intIn = (rnd, n) => Math.floor(rnd() * n);
const pick = (rnd, list) => list[intIn(rnd, list.length)];
const pad = (n, width) => String(n).padStart(width, '0');
const digits = (rnd, n) => {
  let out = '';
  for (let i = 0; i < n; i += 1) out += String(intIn(rnd, 10));
  return out;
};

const FIRST = [
  'Maya', 'Dev', 'Priya', 'Tomas', 'Jordan', 'Elena', 'Marcus', 'Nadia', 'Owen', 'Sofia',
  'Liam', 'Grace', 'Hugo', 'Iris', 'Noah', 'Paula', 'Quinn', 'Rosa', 'Simon', 'Tara',
];
const LAST = [
  'Chen', 'Okafor', 'Bennett', 'Novak', 'Delgado', 'Fischer', 'Grant', 'Hughes', 'Iverson',
  'Jensen', 'Kaur', 'Lombardi', 'Mercer', 'Nakamura', 'Ortiz', 'Petrov', 'Ramos', 'Silva',
  'Turner', 'Vega',
];
const ACCENTED = ['Zoë', 'José', 'Tomás', 'Åsa', 'Lucía', 'Renée', 'Chloë', 'Andrés'];
const ACCENTED_AT = new Set([14, 15, 22, 23, 29, 30, 33, 36]);

const CITIES = ['London', 'Paris', 'Austin', 'Chelsea', 'Florence', 'Adelaide', 'Sydney', 'Madison'];
const STREETS = ['Maple', 'Oak', 'Cedar', 'Birch', 'Willow', 'Aspen', 'Juniper', 'Poplar', 'Hazel', 'Spruce', 'Alder', 'Elm'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const CARD_PREFIX = ['4111', '5500', '6011', '4222', '4539', '5425', '4916', '5412', '4716', '5200'];
const NINO_PAIRS = ['AB', 'CE', 'HJ', 'KL', 'MN', 'PR', 'ST', 'WX', 'YZ'];
const AREAS = ['312', '617', '415', '206', '303', '512', '702', '919', '404', '202'];

function luhnCheckDigit(prefix15) {
  let sum = 0;
  let dbl = true; // the check digit is appended, so the last prefix digit is doubled
  for (let i = prefix15.length - 1; i >= 0; i -= 1) {
    let d = Number(prefix15[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return String((10 - (sum % 10)) % 10);
}

function spacedCard(digits16) {
  return digits16.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function mod97(digitString) {
  let rem = 0;
  for (const ch of digitString) rem = (rem * 10 + Number(ch)) % 97;
  return rem;
}

function ibanFor(country, rnd) {
  const length = R.ibanLengths[country];
  const bodyLength = length - 4;
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let body = '';
  for (let i = 0; i < bodyLength; i += 1) {
    body += i % 3 === 2 ? alpha[intIn(rnd, alpha.length)] : String(intIn(rnd, 10));
  }
  let numeric = '';
  for (const ch of body + country + '00') {
    numeric += /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
  }
  const check = pad(98 - mod97(numeric), 2);
  return country + check + body;
}

function buildPools() {
  const namePool = [];
  for (let i = 0; i < 40; i += 1) {
    const first = ACCENTED_AT.has(i) ? ACCENTED[[...ACCENTED_AT].indexOf(i)] : FIRST[i % FIRST.length];
    const last = LAST[Math.floor(i / 2) % LAST.length];
    namePool.push(`${first} ${last}`);
  }

  const emailRnd = stream('email');
  const emailPool = [];
  for (let i = 0; i < 40; i += 1) {
    const local = `${FIRST[i % FIRST.length].toLowerCase()}.${LAST[Math.floor(i / 2) % LAST.length].toLowerCase()}`;
    const form = i % 3;
    if (form === 0) emailPool.push(`${local}@example.com`);
    else if (form === 1) emailPool.push(`${local} [at] example [dot] com`);
    else emailPool.push(`${local} at example dot com`);
  }
  void emailRnd;

  const phoneRnd = stream('phone');
  const phonePool = [];
  for (let i = 0; i < 30; i += 1) {
    const area = AREAS[i % AREAS.length];
    const exchange = i % 2 === 0 ? '555' : '234';
    const last4 = pad(1000 + i * 37 + intIn(phoneRnd, 3), 4);
    if (i % 5 >= 3) phonePool.push(`(${area})\n${exchange}-${last4}`);
    else phonePool.push(`${area}-${exchange}-${last4}`);
  }

  const dobRnd = stream('dob');
  const dobPool = [];
  for (let i = 0; i < 20; i += 1) {
    const year = 1950 + intIn(dobRnd, 55);
    const month = 1 + intIn(dobRnd, 12);
    const day = 1 + intIn(dobRnd, 28);
    const mm = pad(month, 2);
    const dd = pad(day, 2);
    const form = i % 4;
    // The planted value is the captured date itself; the cue text is separate.
    if (form === 0) {
      const value = `${MONTHS[month - 1]} ${day}, ${year}`;
      dobPool.push({ value, text: `date of birth: ${value}` });
    } else if (form === 1) {
      const value = `${year}-${mm}-${dd}`;
      dobPool.push({ value, text: `DOB ${value}` });
    } else if (form === 2) {
      const value = `${mm}/${dd}/${year}`;
      dobPool.push({ value, text: `born on ${value}` });
    } else {
      const value = `${year}-${mm}-${dd}`;
      dobPool.push({ value, text: `date of birth is recorded as ${value}` });
    }
  }

  const urlRnd = stream('url');
  const urlPool = [];
  for (let i = 0; i < 20; i += 1) {
    const first = FIRST[i % FIRST.length].toLowerCase();
    const last = LAST[Math.floor(i / 2) % LAST.length].toLowerCase();
    const handle = `${first}${last}${pad(i, 2)}`;
    const form = i % 3;
    if (form === 0) urlPool.push(`https://example.com/in/${first}-${last}`);
    else if (form === 1) urlPool.push(`https://example.com/~${handle}`);
    else urlPool.push(`https://github.com/${handle}`);
  }

  const cardRnd = stream('card');
  const cardPool = [];
  for (let i = 0; i < 20; i += 1) {
    const prefix = CARD_PREFIX[i % CARD_PREFIX.length] + digits(cardRnd, 11);
    cardPool.push(spacedCard(prefix + luhnCheckDigit(prefix)));
  }

  const ibanRnd = stream('iban');
  const ibanPool = [];
  for (let i = 0; i < 12; i += 1) {
    ibanPool.push(ibanFor(i % 2 === 0 ? 'GB' : 'DE', ibanRnd));
  }

  const ipRnd = stream('ip');
  const ipPool = [];
  const nets = ['203.0.113.', '198.51.100.', '192.0.2.'];
  for (let i = 0; i < 12; i += 1) {
    ipPool.push(`${nets[i % nets.length]}${1 + intIn(ipRnd, 254)}`);
  }

  const addrRnd = stream('addr');
  const addrPool = [];
  for (let i = 0; i < 12; i += 1) {
    const number = 1 + intIn(addrRnd, 9998);
    const street = STREETS[i % STREETS.length];
    addrPool.push(`${number} ${street} Street, Springfield, IL 62704`);
  }

  const ssnRnd = stream('ssn');
  const ssnPool = [];
  for (let i = 0; i < 12; i += 1) {
    const area = 101 + intIn(ssnRnd, 560); // 101..660, never 000/666/9xx
    const group = pad(1 + intIn(ssnRnd, 98), 2);
    const serial = pad(1 + intIn(ssnRnd, 9998), 4);
    ssnPool.push(`${pad(area, 3)}-${group}-${serial}`);
  }

  const ninoPool = [];
  for (let i = 0; i < 10; i += 1) {
    ninoPool.push(`${NINO_PAIRS[i % NINO_PAIRS.length]} ${pad(10 + i, 2)} ${pad(20 + i, 2)} ${pad(30 + i, 2)} C`);
  }

  return {
    name: namePool,
    email: emailPool,
    phone: phonePool,
    dob: dobPool,
    url: urlPool,
    card: cardPool,
    iban: ibanPool,
    ip: ipPool,
    address: addrPool,
    ssn: ssnPool,
    nino: ninoPool,
  };
}

const POOLS = buildPools();

// Per-file slices, in this order: email phone dob name url card iban ip address ssn nino
const COUNTS = [
  [8, 6, 4, 8, 4, 4, 3, 3, 3, 3, 2], // 1 CSV
  [8, 6, 4, 8, 4, 4, 3, 3, 3, 3, 2], // 2 TSV
  [8, 6, 4, 8, 4, 4, 2, 2, 2, 2, 2], // 3 JSON
  [8, 6, 4, 8, 4, 4, 2, 2, 2, 2, 2], // 4 JSON Lines
  [8, 6, 4, 8, 4, 4, 2, 2, 2, 2, 2], // 5 text
];
const TYPE_ORDER = ['email', 'phone', 'dob', 'name', 'url', 'card', 'iban', 'ip', 'address', 'ssn', 'nino'];

// Types whose catalog treatment cannot be reversed: masked or removed on export.
const MASK_ONLY = new Set(['card', 'iban', 'ssn', 'nino', 'dob']);
const FILLER = 'benign';

function bucketFor(fileIndex, benign) {
  const bucket = {};
  const offset = {};
  TYPE_ORDER.forEach((type, i) => {
    offset[type] = 0;
    for (let f = 0; f < fileIndex; f += 1) offset[type] += COUNTS[f][i];
  });
  TYPE_ORDER.forEach((type, i) => {
    const start = offset[type];
    const slice = POOLS[type].slice(start, start + COUNTS[fileIndex][i]);
    if (!benign || !MASK_ONLY.has(type)) {
      bucket[type] = slice;
    } else if (type === 'dob') {
      bucket[type] = slice.map(() => ({ value: FILLER, text: FILLER }));
    } else {
      bucket[type] = slice.map(() => FILLER);
    }
  });
  return bucket;
}

// Which of a file's 8 names go into a name column, and how many are planted
// after a cue in free text.
const NAME_COLUMN = [8, 6, 6, 5, 0];

function nameCueSentence(name, form) {
  if (form === 0) return `Hi ${name}, thank you for your note`;
  if (form === 1) return `Thanks, ${name}, for your message`;
  if (form === 2) return `my name is ${name} and I need a hand`;
  return `I spoke to ${name} about the refund`;
}

function decoyFragments(tag) {
  return [
    `ref 100245 is closed`,
    `we logged ${tag}`,
    `ref 202611020914001 was archived`,
    `that was ${tag === 'T-48201' ? '2026-11-02 09:14' : '2026-11-03 10:02'} in the log`,
    `paid $64.20`,
    `the total was $1,204.00`,
    `status invoice sent`,
    `status refund approved`,
    `shipping standard shipping`,
    `plan premium plan`,
  ];
}

function buildCsvText(rows, delimiter, lineEnding) {
  return serializeCsv(rows, { delimiter, lineEnding, trailingNewline: true });
}

function assembleTable(fileIndex, benign, opts) {
  const bucket = bucketFor(fileIndex, benign);
  const planted = [];
  const decoys = [];
  const delimiter = opts.delimiter;
  const lineEnding = opts.lineEnding;
  const header = ['Ticket ID', 'Created', 'Status', 'Requester Name', 'Email', 'Phone', 'City', 'Notes'];
  const rows = [header.slice()];
  const nameColumnCount = NAME_COLUMN[fileIndex];
  const columnNames = bucket.name.slice(0, nameColumnCount);
  const cueNames = bucket.name.slice(nameColumnCount);

  const record = (type, value) => {
    planted.push({ type, value, raw: value, file: opts.name });
  };

  const extraSentences = [];

  bucket.dob.forEach((item) => {
    extraSentences.push(`${item.text}.`);
    record('DOB', item.value);
  });
  bucket.url.forEach((value) => {
    extraSentences.push(`profile: ${value}.`);
    record('URL', value);
  });
  bucket.card.forEach((value) => {
    extraSentences.push(`card ${value} was used.`);
    record('CARD_NUMBER', value);
  });
  bucket.iban.forEach((value) => {
    extraSentences.push(`IBAN ${value} on file.`);
    record('IBAN', value);
  });
  bucket.ip.forEach((value) => {
    extraSentences.push(`request came from ${value}.`);
    record('IP', value);
  });
  bucket.address.forEach((value) => {
    extraSentences.push(`lives at ${value}.`);
    record('ADDRESS', value);
  });
  bucket.ssn.forEach((value) => {
    extraSentences.push(`SSN ${value} verified.`);
    record('SSN', value);
  });
  bucket.nino.forEach((value) => {
    extraSentences.push(`NI number ${value} given.`);
    record('NINO', value);
  });
  cueNames.forEach((name, i) => {
    extraSentences.push(`${nameCueSentence(name, i % 4)}.`);
    record('NAME', name);
  });
  decoyFragments(opts.ticketId).forEach((fragment) => {
    extraSentences.push(`${fragment}.`);
    decoys.push(fragment);
  });

  const extrasPerRow = Array.from({ length: 8 }, () => []);
  extraSentences.forEach((sentence, i) => extrasPerRow[i % 8].push(sentence));

  columnNames.forEach((name) => record('NAME', name));
  bucket.email.forEach((value) => record('EMAIL', value));
  bucket.phone.forEach((value) => record('PHONE', value));

  for (let r = 0; r < 8; r += 1) {
    const ticket = r === 0 ? opts.ticketId : r === 1 ? opts.secondId : `${opts.ticketId}-${r}`;
    const row = [
      ticket,
      '2026-11-02 09:14',
      r % 3 === 2 ? 'closed' : 'open',
      columnNames[r] != null ? columnNames[r] : 'Unassigned',
      bucket.email[r] != null ? bucket.email[r] : '',
      bucket.phone[r] != null ? bucket.phone[r] : '',
      CITIES[r % CITIES.length],
      extrasPerRow[r].join(' '),
    ];
    rows.push(row);
    decoys.push(CITIES[r % CITIES.length]);
  }

  const text = buildCsvText(rows, delimiter, lineEnding);
  return { text, planted, decoys, restorableText: null };
}

function assembleJson(fileIndex, benign, opts) {
  const bucket = bucketFor(fileIndex, benign);
  const planted = [];
  const decoys = [];
  const records = opts.count;
  const nameColumnCount = Math.min(NAME_COLUMN[fileIndex], records);
  const columnNames = bucket.name.slice(0, nameColumnCount);
  const cueNames = bucket.name.slice(nameColumnCount);

  const record = (type, value) => {
    planted.push({ type, value, raw: value, file: opts.name });
  };
  const usedEmails = bucket.email.slice(0, records);
  const usedPhones = bucket.phone.slice(0, records);
  columnNames.forEach((name) => record('NAME', name));
  usedEmails.forEach((value) => record('EMAIL', value));
  usedPhones.forEach((value) => record('PHONE', value));

  const extras = [];
  bucket.email.slice(records).forEach((v) => {
    extras.push(`write to me at ${v}.`);
    record('EMAIL', v);
  });
  bucket.phone.slice(records).forEach((v) => {
    extras.push(`you can reach me on ${v}.`);
    record('PHONE', v);
  });
  bucket.dob.forEach((item) => {
    extras.push(`${item.text}.`);
    record('DOB', item.value);
  });
  bucket.url.forEach((v) => {
    extras.push(`profile: ${v}.`);
    record('URL', v);
  });
  bucket.card.forEach((v) => {
    extras.push(`card ${v} was used.`);
    record('CARD_NUMBER', v);
  });
  bucket.iban.forEach((v) => {
    extras.push(`IBAN ${v} on file.`);
    record('IBAN', v);
  });
  bucket.ip.forEach((v) => {
    extras.push(`request came from ${v}.`);
    record('IP', v);
  });
  bucket.address.forEach((v) => {
    extras.push(`lives at ${v}.`);
    record('ADDRESS', v);
  });
  bucket.ssn.forEach((v) => {
    extras.push(`SSN ${v} verified.`);
    record('SSN', v);
  });
  bucket.nino.forEach((v) => {
    extras.push(`NI number ${v} given.`);
    record('NINO', v);
  });
  cueNames.forEach((name, i) => {
    extras.push(`${nameCueSentence(name, i % 4)}.`);
    record('NAME', name);
  });
  decoyFragments(opts.ticketId).forEach((fragment) => {
    extras.push(`${fragment}.`);
    decoys.push(fragment);
  });

  const notesByRecord = Array.from({ length: records }, () => []);
  const messageByRecord = Array.from({ length: records }, () => []);
  extras.forEach((sentence, i) => {
    if (i % 2 === 0) notesByRecord[i % records].push(sentence);
    else messageByRecord[i % records].push(sentence);
  });

  const out = [];
  for (let r = 0; r < records; r += 1) {
    out.push({
      ticket: r === 0 ? opts.ticketId : r === 1 ? opts.secondId : `${opts.ticketId}-${r}`,
      created: '2026-11-02 09:14',
      status: 'open',
      requester: {
        name: columnNames[r] != null ? columnNames[r] : 'Unassigned Support',
        email: usedEmails[r] != null ? usedEmails[r] : '',
        phone: usedPhones[r] != null ? usedPhones[r] : '',
        city: CITIES[r % CITIES.length],
      },
      notes: notesByRecord[r].join(' '),
      messages: [{ from: 'Support', text: messageByRecord[r].join(' ') }],
    });
    decoys.push(CITIES[r % CITIES.length]);
  }

  const text =
    opts.kind === 'json'
      ? `${JSON.stringify(out, null, 2)}\n`
      : out.map((rec) => JSON.stringify(rec)).join('\n') + '\n';
  return { text, planted, decoys, restorableText: null };
}

function assembleText(fileIndex, benign, opts) {
  const bucket = bucketFor(fileIndex, benign);
  const planted = [];
  const decoys = [];
  const map = {
    email: 'EMAIL',
    phone: 'PHONE',
    dob: 'DOB',
    name: 'NAME',
    url: 'URL',
    card: 'CARD_NUMBER',
    iban: 'IBAN',
    ip: 'IP',
    address: 'ADDRESS',
    ssn: 'SSN',
    nino: 'NINO',
  };
  const sentences = [];

  bucket.email.forEach((v, i) => {
    sentences.push(`write to me at ${v} if anything is wrong`);
    planted.push({ type: 'EMAIL', value: v, raw: v, file: opts.name });
    void i;
  });
  bucket.phone.forEach((v) => {
    sentences.push(`you can reach me on ${v} during the day`);
    planted.push({ type: 'PHONE', value: v, raw: v, file: opts.name });
  });
  bucket.dob.forEach((item) => {
    sentences.push(item.text);
    planted.push({ type: 'DOB', value: item.value, raw: item.value, file: opts.name });
  });
  const cueNames = bucket.name;
  cueNames.forEach((name, i) => {
    sentences.push(`${nameCueSentence(name, i % 4)}`);
    planted.push({ type: 'NAME', value: name, raw: name, file: opts.name });
  });
  Object.keys(map).forEach((type) => {
    if (['email', 'phone', 'dob', 'name'].includes(type)) return;
    const label =
      type === 'url' ? 'profile: ' :
        type === 'card' ? 'card ' :
          type === 'iban' ? 'IBAN ' :
            type === 'ip' ? 'request came from ' :
              type === 'address' ? 'lives at ' :
                type === 'ssn' ? 'SSN ' : 'NI number ';
    bucket[type].forEach((v) => {
      sentences.push(`${label}${v}`);
      planted.push({ type: map[type], value: v, raw: v, file: opts.name });
    });
  });
  decoyFragments(opts.ticketId).forEach((fragment) => {
    sentences.push(fragment);
    decoys.push(fragment);
  });
  sentences.push('ticket [ORDER_9] is closed');
  decoys.push('[ORDER_9]');

  const paragraphs = Array.from({ length: 6 }, () => []);
  sentences.forEach((sentence, i) => paragraphs[i % 6].push(`${sentence}.`));
  const text = paragraphs.map((list) => list.join(' ')).join('\n') + '\n';
  return { text, planted, decoys, restorableText: null };
}

function generateFiles() {
  const specs = [
    {
      name: 'leaks-table.csv',
      kind: 'csv',
      delimiter: ',',
      lineEnding: '\r\n',
      ticketId: 'T-48201',
      secondId: 'ORD-20481',
    },
    {
      name: 'leaks-table.tsv',
      kind: 'tsv',
      delimiter: '\t',
      lineEnding: '\n',
      ticketId: 'T-48202',
      secondId: 'ORD-20482',
    },
    {
      name: 'leaks-records.json',
      kind: 'json',
      count: 6,
      ticketId: 'T-48203',
      secondId: 'ORD-20483',
    },
    {
      name: 'leaks-chat.jsonl',
      kind: 'jsonl',
      count: 5,
      ticketId: 'T-48204',
      secondId: 'ORD-20484',
    },
    {
      name: 'leaks-thread.txt',
      kind: 'text',
      ticketId: 'T-48205',
      secondId: 'ORD-20485',
    },
  ];

  return specs.map((spec, index) => {
    let built;
    if (spec.kind === 'csv' || spec.kind === 'tsv') built = assembleTable(index, false, spec);
    else if (spec.kind === 'json' || spec.kind === 'jsonl') built = assembleJson(index, false, spec);
    else built = assembleText(index, false, spec);
    return { ...spec, ...built };
  });
}

function generateTwins() {
  const files = generateFiles();
  return files.map((file, index) => {
    let built;
    if (file.kind === 'csv' || file.kind === 'tsv') built = assembleTable(index, true, file);
    else if (file.kind === 'json' || file.kind === 'jsonl') built = assembleJson(index, true, file);
    else built = assembleText(index, true, file);
    const twinName = file.name.replace('.', '-twin.');
    return { name: twinName, kind: file.kind, text: built.text };
  });
}

const FILES = generateFiles();
const TWINS = generateTwins();

const ALL_PLANTED = FILES.flatMap((file) => file.planted);
const ALL_DECOYS = FILES.flatMap((file) => file.decoys);
const TYPES_PER_FILE = ['EMAIL', 'PHONE', 'DOB', 'NAME', 'URL', 'CARD_NUMBER', 'IBAN', 'IP', 'ADDRESS', 'SSN', 'NINO'];

// Module-scope guard rails: a shrinking generator must fail loudly, never
// silently weaken the test.
if (ALL_PLANTED.length < 200) {
  throw new Error(`INT-E4 generator planted only ${ALL_PLANTED.length} values (need 200+)`);
}
if (ALL_DECOYS.length < 50) {
  throw new Error(`INT-E4 generator produced only ${ALL_DECOYS.length} decoys (need 50+)`);
}
{
  const distinct = new Set(ALL_PLANTED.map((entry) => `${entry.type}\u0000${entry.value}`));
  if (distinct.size !== ALL_PLANTED.length) {
    throw new Error('INT-E4 generator planted duplicate (type, value) pairs');
  }
  for (const file of FILES) {
    if (file.decoys.length < 10) {
      throw new Error(`INT-E4 ${file.name} has only ${file.decoys.length} decoys (need 10+)`);
    }
    for (const type of TYPES_PER_FILE) {
      if (!file.planted.some((entry) => entry.type === type)) {
        throw new Error(`INT-E4 ${file.name} plants no ${type} value`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Engine pass (one shared placeholder session, exactly like the tab)
// ---------------------------------------------------------------------------

async function cleanOne(desc, session) {
  const bytes = encodeText(desc.text, false);
  const loaded = loadDataset(desc.name, bytes, R);
  if (!loaded.dataset) throw new Error(`INT-E4 could not load ${desc.name}: ${JSON.stringify(loaded.error)}`);
  const ds = loaded.dataset;
  reserveFrom(session, desc.text, R);

  const first = scanDataset(ds, { modes: {}, terms: [], decisions: {}, ignored: new Set() }, R);
  const decisions = {};
  for (const d of first.detections) {
    if (d.status === 'pending') decisions[decisionKey(d)] = 'apply';
  }
  const { detections, columns, nonEnglish } = scanDataset(
    ds,
    { modes: {}, terms: [], decisions, ignored: new Set() },
    R
  );
  assignPlaceholders(session, detections, R);

  const cleaned = renderDataset(ds, detections, {}, R);
  const cleanedBytes = encodeText(cleaned, ds.bom);
  const inputSha = await sha256Hex(bytes);
  const outputSha = await sha256Hex(cleanedBytes);
  const report = buildReport({
    ds,
    detections,
    columns,
    treatments: {},
    nonEnglish,
    now: NOW,
    inputSha256: inputSha,
    output: { name: cleanName(desc.name), bytes: cleanedBytes.length, sha256: outputSha },
    restoreKeySaved: false,
    termsCount: 0,
    version: '1.0.0',
    R,
  });
  const map = restoreMapFromEntries(restoreEntries([detections]));
  const restored = restoreDocument(ds.kind, cleaned, map, R, { skip: session.reserved });
  const placeholderOccurrences = (cleaned.match(/\[[A-Z]+_\d+\]/g) || []).filter((token) =>
    map.has(token)
  ).length;

  return {
    desc,
    ds,
    first,
    detections,
    columns,
    cleaned,
    cleanedBytes,
    report,
    map,
    restored,
    placeholderOccurrences,
    restoredBytes: encodeText(restored.text, false),
  };
}

async function engineRun() {
  const session = createSession();
  const results = [];
  for (const desc of FILES) results.push(await cleanOne(desc, session));
  return results;
}

function occurrences(haystack, needle) {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + Math.max(1, needle.length));
  }
  return count;
}

function plantedForms(entry) {
  const forms = new Set([entry.value]);
  if (entry.raw) forms.add(entry.raw);
  return [...forms];
}

function findLeak(haystack, label) {
  const lower = haystack.toLowerCase();
  for (const entry of ALL_PLANTED) {
    for (const form of plantedForms(entry)) {
      if (form && lower.includes(form.toLowerCase())) {
        throw new Error(`INT-E4 leak in ${label}: ${entry.type} value "${entry.value}" from ${entry.file}`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('engine: no planted value survives in cleaned files or reports, and no decoy changes', async () => {
  const results = await engineRun();

  for (const result of results) {
    const { desc, first, detections, cleaned, report, restored } = result;

    // (a) Every planted value was found by a detection of its declared type.
    for (const entry of desc.planted) {
      const hit = first.detections.some(
        (d) => d.type === entry.type && d.value.includes(entry.value)
      );
      expect(
        hit,
        `${desc.name}: ${entry.type} value "${entry.value}" was not detected as ${entry.type}`
      ).toBe(true);
    }

    // (b) No decoy is covered by any detection.
    for (const decoy of desc.decoys) {
      for (const d of detections) {
        expect(
          d.value.includes(decoy),
          `${desc.name}: decoy "${decoy}" was treated as ${d.type} (${d.method})`
        ).toBe(false);
      }
      if (desc.kind === 'text') {
        const idx = cleaned.length; // offsets below are whole-document only for text
        void idx;
        let at = desc.text.indexOf(decoy);
        while (at !== -1) {
          for (const d of detections) {
            expect(
              d.start < at + decoy.length && at < d.end,
              `${desc.name}: a ${d.type} detection covers the decoy "${decoy}"`
            ).toBe(false);
          }
          at = desc.text.indexOf(decoy, at + Math.max(1, decoy.length));
        }
      }
    }

    // (c) After the required decisions every detection is applied (or ignored),
    // and the required decisions were enough for export.
    const pending = detections.filter((d) => d.status === 'pending');
    expect(pending.length, `${desc.name}: nothing may stay pending after the decisions`).toBe(0);
    for (const entry of desc.planted) {
      const applied = detections.some(
        (d) => d.type === entry.type && d.status === 'applied' && d.value.includes(entry.value)
      );
      expect(
        applied,
        `${desc.name}: ${entry.type} value "${entry.value}" never reached the applied state`
      ).toBe(true);
    }

    // (d) No planted value survives anywhere the person could hand on.
    findLeak(cleaned, `${desc.name} cleaned text`);
    findLeak(JSON.stringify(report), `${desc.name} JSON report`);
    findLeak(reportMarkdown(report), `${desc.name} Markdown report`);
    expect(report.notChecked.length, `${desc.name}: the report lists what was not checked`).toBeGreaterThan(0);
    for (const entry of desc.planted.filter((item) => item.type === 'NAME')) {
      const escaped = JSON.stringify(entry.value).slice(1, -1);
      expect(
        JSON.stringify(report).includes(escaped),
        `${desc.name}: report repeats the name "${entry.value}"`
      ).toBe(false);
    }

    // (e) No decoy changed.
    for (const decoy of desc.decoys) {
      expect(
        occurrences(cleaned, decoy),
        `${desc.name}: decoy "${decoy}" changed on export`
      ).toBe(occurrences(desc.text, decoy));
    }

    // (f) Restore: every placeholder comes back, nothing is unknown.
    expect(restored.unknown, `${desc.name}: unknown placeholders`).toEqual([]);
    expect(
      restored.restored,
      `${desc.name}: restored count equals the placeholder occurrences in the cleaned file`
    ).toBe(result.placeholderOccurrences);
  }

  // Byte-identical restore on the restricted-free twins.
  for (let i = 0; i < TWINS.length; i += 1) {
    const twin = TWINS[i];
    const session = createSession();
    const pass = await cleanOne(twin, session);
    expect(pass.restored.unknown, `${twin.name}: unknown placeholders on the twin`).toEqual([]);
    expect(
      Buffer.compare(Buffer.from(pass.restoredBytes), Buffer.from(encodeText(twin.text, false))),
      `${twin.name}: restore is not byte-identical to the input`
    ).toBe(0);
  }
});

async function openTestPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    acceptDownloads: true,
    baseURL: 'http://localhost:4111/',
  });
  const page = await context.newPage();
  const requests = [];
  const consoleErrors = [];
  const pageErrors = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error && error.message)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, requests, consoleErrors, pageErrors };
}

// Downloads are blob-URL clicks; a lost download event is retried rather than
// burning the whole test budget on one wait.
async function clickDownload(page, testId, destPath) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const promise = page.waitForEvent('download', { timeout: 8000 });
      await page.getByTestId(testId).click();
      await confirmKept(page);
      const download = await promise;
      await download.saveAs(destPath);
      return download;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function uploadDownload(page, testId, payload, destPath) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const promise = page.waitForEvent('download', { timeout: 8000 });
      await page.getByTestId(testId).setInputFiles(payload);
      const download = await promise;
      await download.saveAs(destPath);
      return download;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const MIME = {
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  jsonl: 'application/x-ndjson',
  text: 'text/plain',
};

async function dumpStorage(page) {
  return page.evaluate(async () => {
    const local = Object.entries(localStorage);
    const session = Object.entries(sessionStorage);
    const dbs = [];
    if (indexedDB.databases) {
      const list = await indexedDB.databases();
      for (const info of list) {
        if (!info.name) continue;
        const records = await new Promise((resolve) => {
          const request = indexedDB.open(info.name);
          request.onerror = () => resolve([]);
          request.onsuccess = () => {
            const db = request.result;
            const storeNames = Array.from(db.objectStoreNames);
            if (storeNames.length === 0) {
              db.close();
              resolve([]);
              return;
            }
            const tx = db.transaction(storeNames, 'readonly');
            const out = [];
            let pending = storeNames.length;
            for (const name of storeNames) {
              const all = tx.objectStore(name).getAll();
              all.onsuccess = () => {
                out.push(...all.result);
                pending -= 1;
                if (pending === 0) {
                  db.close();
                  resolve(out);
                }
              };
              all.onerror = () => {
                pending -= 1;
                if (pending === 0) {
                  db.close();
                  resolve(out);
                }
              };
            }
          };
        });
        dbs.push({ name: info.name, records });
      }
    }
    return { local, session, dbs };
  });
}

test('page: seeded leak run leaks nothing, stores nothing, requests nothing, and restores byte for byte', async (
  { browser },
  testInfo
) => {
  const oracle = await engineRun();
  const { context, page, requests, consoleErrors, pageErrors } = await openTestPage(browser);
  try {
    // Make the storage scan and the rules export non-vacuous.
    await page.evaluate(async () => await window.__pii.setTreatment('BANK_CODE', 'keep'));
    await page.evaluate(async () => await window.__pii.addTerm('Project Falcon', 'TERM'));

    for (let i = 0; i < FILES.length; i += 1) {
      const file = FILES[i];
      const expected = oracle[i];

      const desc = await page.evaluate(
        (payload) => window.__pii.loadText(payload.name, payload.text),
        { name: file.name, text: file.text }
      );
      expect(desc.error, `${file.name}: the page refused a file it must read`).toBeUndefined();
      expect(desc.id).toBeTruthy();

      // Decide every pending item (restricted ones included) with a bounded loop.
      for (let step = 0; step < 60; step += 1) {
        const stillPending = await page.evaluate(async () => {
          const next = window.__pii.detections().find((item) => item.status === 'pending');
          if (!next) return false;
          await window.__pii.decide(next.id, 'apply');
          return true;
        });
        if (!stillPending) break;
      }
      const remaining = await page.evaluate(async () =>
        window.__pii.detections().filter((item) => item.status === 'pending').length
      );
      expect(remaining, `${file.name}: pending items left after the decisions`).toBe(0);

      const gate = await page.evaluate(async () => window.__pii.canExport());
      expect(gate.ok, `${file.name}: export is blocked after the decisions: ${JSON.stringify(gate)}`).toBe(true);


      const cleanPath = testInfo.outputPath('e4', `clean-${file.name}`);
      const cleanDownload = await clickDownload(page, 'download-clean', cleanPath);
      expect(cleanDownload.suggestedFilename()).toBe(cleanName(file.name));
      const cleanBytes = fs.readFileSync(cleanPath);
      expect(
        Buffer.compare(cleanBytes, Buffer.from(expected.cleanedBytes)),
        `${file.name}: the page's cleaned bytes match the engine's`
      ).toBe(0);
      findLeak(cleanBytes.toString('utf8'), `${file.name} cleaned download`);
      for (const decoy of file.decoys) {
        expect(
          occurrences(cleanBytes.toString('utf8'), decoy),
          `${file.name}: downloaded decoy "${decoy}" changed`
        ).toBe(occurrences(file.text, decoy));
      }

      const jsonPath = testInfo.outputPath('e4', `report-${file.name}.json`);
      await clickDownload(page, 'download-report-json', jsonPath);
      const jsonText = fs.readFileSync(jsonPath, 'utf8');
      findLeak(jsonText, `${file.name} downloaded JSON report`);

      const mdPath = testInfo.outputPath('e4', `report-${file.name}.md`);
      await clickDownload(page, 'download-report-md', mdPath);
      const mdText = fs.readFileSync(mdPath, 'utf8');
      findLeak(mdText, `${file.name} downloaded Markdown report`);

      await page.getByTestId('copy-clean').click();
      await confirmKept(page);
      await expect
        .poll(() => page.evaluate(async () => typeof window.__pii.lastCopied))
        .toBe('string');
      const copied = await page.evaluate(async () => window.__pii.lastCopied);
      expect(typeof copied, `${file.name}: Copy cleaned text produced no text`).toBe('string');
      findLeak(copied, `${file.name} copied text`);

      const out = await page.evaluate(async () => window.__pii.output());
      expect(out.ok, `${file.name}: __pii.output() was blocked`).toBe(true);
      expect(out.name).toBe(cleanName(file.name));
      findLeak(out.text, `${file.name} __pii.output().text`);

      // Restore the cleaned file through the Restore screen.
      await page.getByTestId('nav-restore').click();
      const restoredPath = testInfo.outputPath('e4', `restored-${file.name}`);
      await uploadDownload(
        page,
        'restore-file',
        { name: cleanName(file.name), mimeType: MIME[file.kind], buffer: cleanBytes },
        restoredPath
      );
      const restoredBytes = fs.readFileSync(restoredPath);
      expect(
        Buffer.compare(restoredBytes, Buffer.from(expected.restoredBytes)),
        `${file.name}: the Restore screen gives back the engine's restored bytes`
      ).toBe(0);
      const status = await page.getByTestId('restore-file-status').textContent();
      expect(status || '', `${file.name}: restore reported success`).toContain('Restored');
      expect(status || '', `${file.name}: restore found every placeholder`).not.toContain('Not found');

      await page.getByTestId('nav-clean').click();
    }

    // Rules file: shape only, and no planted value.
    await page.getByTestId('settings-open').click();
    await expect(page.getByTestId('settings-dialog')).toBeVisible();
    const rulesPath = testInfo.outputPath('e4', 'simple-pii-rules.json');
    await clickDownload(page, 'rules-export', rulesPath);
    const rulesText = fs.readFileSync(rulesPath, 'utf8');
    const rules = JSON.parse(rulesText);
    expect(rules.format).toBe('simple-pii-team-rules');
    expect(rules.version).toBe(1);
    findLeak(rulesText, 'exported rules file');
    await page.keyboard.press('Escape');

    // Storage: only the four documented keys, and no planted value in any of them.
    const dump = await dumpStorage(page);
    expect(dump.session).toEqual([]);
    const allowed = new Set([
      'simple-pii:notice:v1',
      'simple-pii:theme',
      'simple-pii:choices:v1',
    ]);
    for (const [key] of dump.local) {
      expect(key.startsWith('simple-pii:'), `storage key ${key}`).toBe(true);
      expect(allowed.has(key), `storage key ${key} is documented`).toBe(true);
    }
    findLeak(JSON.stringify(dump), 'browser storage');

    // Locality: nothing but the page's own document was requested.
    expect(pageErrors, `page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    const offSite = requests.filter((url) => !url.startsWith('http://localhost:4111/'));
    expect(offSite, 'no request left the page').toEqual([]);
    const unique = new Set(requests);
    expect([...unique], 'only the page document is requested').toEqual([TEST_URL]);
  } finally {
    await context.close();
  }
});
