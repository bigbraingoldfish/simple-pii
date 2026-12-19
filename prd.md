# Simple PII — Product Requirements Document

Simple PII is one self-contained web page that finds personal information in a CSV, JSON, or text file, lets a person decide how each kind is replaced, and exports a cleaned copy that is safer to share with an AI tool. Everything runs in the browser tab. Nothing is uploaded or stored.

## Problem Statement

Operations staff at companies early in their AI adoption are told to "be careful with customer data" when they use AI tools, but they are rarely given a tool or a standard for doing it. A support agent with a 3,000-row ticket export, or an analyst with a customer list, cannot tell which columns are personal, which free-text cells hide a card number or a password, or what "safe" means for each kind of data. The result is risky copy-pasting into AI chats, or AI not being used at all. Data-loss-prevention products serve security teams at the network level; they do not help the individual who wants to paste a cleaned file into a chat.

Simple PII closes that gap for one person and one file at a time:

1. The person drops in a CSV, TSV, JSON, JSON Lines, or text file, pastes text, or opens one of four sample files.
2. The page highlights every piece of personal information it found, says which rule found it and how sure it is, and groups findings by type.
3. The person chooses how each type is changed: a numbered placeholder such as `[NAME_1]`, a mask such as `**** **** **** 1111`, removal, or keeping it. Card, bank, password, and government-ID values can only be masked or removed.
4. The person decides on anything uncertain. Uncertain card and bank details must be decided before export.
5. The person exports the cleaned file, or copies the cleaned text, and downloads a report that lists what was changed without repeating any personal value.
6. Later, an AI's answer that mentions `[NAME_1]` can be turned back into the real name in the same tab, or with an encrypted restore key the person chose to save.

**Trust premise.** All processing happens in the browser tab. The page has no server code that receives data, stores no data (only settings such as the theme), and carries a Content Security Policy with `connect-src 'none'`, so the browser itself refuses any network request the page tries to make. Anyone can check this in their browser's developer tools or with the page's own "Check it yourself" button.

**Honesty premise.** Simple PII lowers risk and leaves a reviewable record. It cannot promise to find everything, so it always lists what it does not check, and it never presents "nothing found" as proof that nothing sensitive is there.

**Use at work.** The page shows a notice on the first visit, repeats it in every report, and gives it its own section on the About page: before sharing company or customer data with any AI tool, even after cleaning, the person should check with their company's legal, privacy, or information security team that the tool, the way they use it, and the AI tool they plan to use meet company policy and any contracts or laws that apply. Simple PII is not legal advice and does not replace a company's approval process. The exact wording is in `fixtures/rules-v1.json` (`notices`).

## Goals & Success Metrics

**Goals**

- **G1 Safe path is the easy path.** A first-time visitor can go from a sample file to a cleaned export in under three minutes without knowing what PII means.
- **G2 Show the work.** Every finding is highlighted with its type, the rule that found it, and its confidence. Nothing is changed silently, and uncertain card and bank details block export until decided.
- **G3 Keep the data useful for AI.** The same value always gets the same placeholder across every file in the tab, so who-said-what survives; masks keep last four digits, ZIP regions, and birth years; values with no finding are untouched.
- **G4 Reversible on the person's terms.** Placeholders can be swapped back in the same tab, or later with an encrypted restore key. Masked and removed values can never be restored.
- **G5 Provably local.** The page cannot make network requests, and the tests prove that only the page itself is ever requested.
- **G6 Honest coverage and a clear work-use notice.** The page always lists what it does not check, never presents "nothing found" as safe, and tells anyone using it at work to confirm with their legal, privacy, or information security team first.
- **G7 Approval-ready.** Every export can come with a report (JSON and Markdown) that a legal or security team can review: counts by type, treatments, rules version, file hashes, what was not checked, and the work-use notice.

**Success Metrics**

| Metric | Target | How it is measured |
|---|---|---|
| Reference vectors reproduced | 100% of `fixtures/reference-values.json` | Engine tests in Node |
| Sample reference values reproduced | Counts by type, items to check, cleaned rows, and placeholders exactly as published | Engine and browser tests |
| Network requests after the page loads | 0 (only the document itself is requested) | Playwright request log over full flows |
| Personal values kept in browser storage | None | Playwright reads `localStorage` after full flows |
| Untouched values | Every CSV cell and JSON value without an applied finding is identical in the export | Export tests |
| Placeholder round trip | Restoring a cleaned sample with the tab's placeholders restores every placeholder, with none unknown | Restore tests |
| Large file | A 24,000-row, 4.7 MB CSV is checked in under 60 seconds in the test container, with at least 3 progress updates, and a click during the scan gets a response within 1 second | INT-E1 |
| Accessibility | Every control has an accessible name; text contrast at least 4.5:1 in light and dark themes | INT-E2 |
| Report privacy | No detected value appears anywhere in a report | Report tests |
| First export with a sample | Under 3 minutes for a first-time visitor (owner walkthrough); the automated end-to-end flow finishes in under 60 seconds | INT-E2 and owner review |

**Non-Goals (v1)**

- Any server-side processing, hosting service, account, cloud sync, or team administration.
- Direct integration with AI vendors or chat windows. Copying the cleaned text to the clipboard is the handoff.
- Passport, driver's license, and national ID numbers other than US Social Security and UK National Insurance numbers; health or medical information; biometric data.
- Images, PDFs, Word, Excel, or other binary files (Excel users save as CSV first), OCR, and archives.
- Machine-learning name recognition. Names are found by rules, a public-domain name list, and the file's own name columns.
- Names and addresses in languages other than English (the page warns when text looks non-English).
- Organization names, usernames, and free-form account handles (a person can add any of these as a custom term).
- Storing, copying, or deleting the person's own files. The page reads the file the person picks and keeps it only in the tab's memory.

## User Stories

**Personas**

- **Maya, support agent.** Has a ticket export and wants to paste a cleaned subset into an AI assistant to find refund patterns. Does not know which columns are personal.
- **Dev, operations analyst.** Counts tickets per customer across two exports and needs the same customer to get the same placeholder in both.
- **Priya, privacy officer.** Rarely uses the tool, but must be able to see what it did for any export and what it does not check.
- **Tomas, data engineer.** Has a 5 MB JSON Lines chat export and needs the page to handle it without freezing, and to say plainly when a file is too large.
- **A first-time visitor**, for example a hiring manager, who opens the page from a link and has ten seconds to see why it matters.

| # | As a | I want | So that |
|---|---|---|---|
| US-1 | first-time visitor | to try a realistic sample with one click | I see what the tool does in seconds |
| US-2 | support agent | to drop in a CSV, JSON, or text file, or paste text, with no setup | I can start without reading anything |
| US-3 | support agent | personal columns and personal text inside cells highlighted with the reason | I don't need to know what PII is |
| US-4 | support agent | to choose per type: placeholder, mask, remove, or keep | each kind of data is handled the right way |
| US-5 | user | card, bank, password, and government-ID values to be maskable or removable only | I can't accidentally keep a reversible copy of a card number |
| US-6 | analyst | the same value to get the same placeholder in every file I add in this tab | joins and counts still work |
| US-7 | analyst | masks that keep the last four digits, the ZIP region, and the birth year | I keep some analytic value |
| US-8 | user | to switch between the original and the cleaned view, and see the text side by side | I can catch a bad change before exporting |
| US-9 | user | a list of the findings the tool wasn't sure about, which I can go through with the keyboard | nothing uncertain slips through |
| US-10 | user | export blocked while an uncertain card or bank number is undecided | I can't ship a card number by accident |
| US-11 | user | to mark something as not sensitive once or everywhere | false alarms don't get in my way |
| US-12 | user | to add terms that must always be hidden, such as a project or a customer's company | I can cover what the rules miss |
| US-13 | user | to set a column to a type, to scan it as text, or to skip it | I stay in control of each column |
| US-14 | user | to download the cleaned file or copy the cleaned text | I can paste it into an AI tool |
| US-15 | privacy officer | a report with counts, treatments, versions, file hashes, and what was not checked, with no personal values | I can review what the tool did |
| US-16 | user | to paste an AI's answer and get the real names back | I can send a reply to the customer |
| US-17 | user | to save an encrypted restore key and use it in a later session | I can restore placeholders tomorrow |
| US-18 | returning user | my treatment and column choices remembered on this computer | I don't redo them for every export |
| US-19 | privacy officer | to share a team rules file that others can load | everyone handles data the same way |
| US-20 | user | a clear notice about checking with legal or security before using it at work, and a list of what to send them | I follow my company's process |
| US-21 | user | to be told plainly what the tool doesn't check, and when text may not be English | I don't treat "nothing found" as a clearance |
| US-22 | user | files the tool can't read to be refused with a reason and a next step | I don't mistake a skipped file for a clean one |
| US-23 | data engineer | progress and a working cancel button on big files, and a clear limit | big files don't feel like a frozen page |
| US-24 | security reviewer | to confirm the page can't connect to the internet | I can trust the locality claim |
| US-25 | user | light and dark themes and full keyboard use | the tool works for me |

## Functional Requirements

### Deliverable and Runtime

- The product is **one HTML file**, `dist/index.html`, with all JavaScript, CSS, rules, the name lexicon, and the sample files inlined. It works when opened from disk (`file://`) and when served over HTTP. It makes no network requests.
- Source code is plain JavaScript ES modules (no TypeScript, no front-end framework, no UI library). The only build tool is **esbuild**. The only test tool is **@playwright/test**. There are no runtime dependencies.
- Node.js 22 runs the build, the local server, and the tests.
- Layout:
  - `package.json`, `playwright.config.js`, `README.md`, `.gitignore` (ignores `node_modules/`, `dist/`, `test-results/`, `playwright-report/`).
  - `scripts/build.mjs`, `scripts/serve.mjs`.
  - `src/index.html` (template), `src/styles.css`, `src/main.js` (boots the app and defines `window.__pii`).
  - `src/engine/` — pure modules, listed in Engine Modules below. They never touch the DOM, `window`, storage, or the network, and never import from `fixtures/`; data is passed in.
  - `src/ui/` — DOM code, split into modules as the builder sees fit.
  - `fixtures/` — shipped with the project and **never edited**: `rules-v1.json`, `lexicon-en.json`, `reference-values.json`, `samples/*`, `README.md`.
  - `tests/` — Playwright tests named `tests/<phase-id>-<name>.spec.js`.
- `package.json`: `"name": "simple-pii"`, `"version": "1.0.0"`, `"private": true`, `"type": "module"`, scripts exactly `"build": "node scripts/build.mjs"`, `"start": "node scripts/build.mjs && node scripts/serve.mjs"`, `"test": "playwright test"`, and `devDependencies` exactly `"esbuild": "0.28.2"` and `"@playwright/test": "1.56.1"`. No `dependencies`.
- `playwright.config.js`: `testDir: 'tests'`, `workers: 1`, test `timeout: 120000`, `use: { baseURL: 'http://localhost:4111', viewport: { width: 1280, height: 800 }, acceptDownloads: true }`, and `webServer: { command: 'npm start', url: 'http://localhost:4111/', reuseExistingServer: true, timeout: 120000 }`.

### Build and Server

`scripts/build.mjs`:

1. Calls esbuild's JS API: `entryPoints: ['src/main.js']`, `bundle: true`, `format: 'iife'`, `platform: 'browser'`, `target: 'es2022'`, `write: false`, `minify: false`, `charset: 'utf8'`, `legalComments: 'none'`, `loader: { '.csv': 'text', '.txt': 'text', '.jsonl': 'text' }`. JSON fixtures are imported with plain `import x from '../fixtures/rules-v1.json'` (esbuild's JSON loader); samples are imported as text.
2. Takes the bundle text `js`, then replaces every case-insensitive `</script` with `<\/script` and every `<!--` with `<\!--`.
3. Computes `hash` = base64 of the SHA-256 of `js` (after step 2), using `node:crypto`.
4. Reads `src/index.html` and replaces `{{CSP}}` with the policy below, `<!-- CSS -->` with `<style>` + the contents of `src/styles.css` + `</style>`, and `<!-- JS -->` with `<script>` + `js` + `</script>`. Insert with `split`/`join` or a replacer function, never a replacement string: the bundle contains `$&` (the usual regular-expression escape helper) and other `$` sequences that `String.prototype.replace` would expand, which would corrupt the script and break its hash.
5. Fails with exit code 1 if any `src=` or `href=` attribute value in the result starts with `http:`, `https:`, or `//`.
6. Writes `dist/index.html` and prints `Built dist/index.html (<bytes> bytes)`. The same sources always produce the same bytes.

The policy, with `<hash>` replaced:

```
default-src 'none'; script-src 'sha256-<hash>'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'
```

`src/index.html` is, in this order: `<!doctype html>`, `<html lang="en">`, a `<head>` with `<meta charset="utf-8">`, `<meta http-equiv="Content-Security-Policy" content="{{CSP}}">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<meta name="referrer" content="no-referrer">`, `<title>Simple PII</title>`, a `data:image/svg+xml` favicon `<link rel="icon">`, and `<!-- CSS -->`; then a `<body>` with `<div id="app"></div>`, `<noscript>Simple PII needs JavaScript. It never sends your data anywhere.</noscript>`, and `<!-- JS -->`. The built file contains exactly one `<script>` element and it has no `src`.

`scripts/serve.mjs` uses `node:http` only. It listens on `PORT` (default 4111) and logs `Simple PII running at http://localhost:<port>`. `GET` or `HEAD` of `/` or `/index.html` returns `dist/index.html` with status 200 and headers `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`. Any other path returns 404 `Not found` as `text/plain`. The server never accepts uploads and has no other routes.

### Shipped Fixtures

All four are generated by the Simple PII reference implementation and must not be edited.

- **`fixtures/rules-v1.json`** (`format: "simple-pii-rules"`, `version: "2026.12.2"`): the type catalog (21 types, in priority order), 39 detection patterns (each with `id`, `type`, `confidence`, capture `group`, optional `validate` name, `label`, and `regex: { source, flags }`), column header phrases and value-test settings, name cue lists and stop lists, language-check settings, IBAN lengths, card brand ranges, the placeholder pattern, and every notice text (`notices.notice`, `notices.notChecked`, `notices.noFindingsWarning`, `notices.languageWarning`, `notices.workChecklist`, `notices.workReminder`, `notices.restoreWarning`). Detectors build their regular expressions from this file with `new RegExp(source, flags)`; they never retype a pattern.
- **`fixtures/lexicon-en.json`** (`version: "lexicon-2026.12.2"`): lowercase lists `first` (3,033 given names), `last` (5,003 surnames), `ambiguous` (129 given names that are also everyday words, months, places, or brands), and `common` (10,713 common English words), with their sources.
- **`fixtures/samples/`**: `support-tickets.csv` (CRLF line endings), `customer-list.csv` (LF), `email-thread.txt`, and `chat-transcripts.jsonl`. Every value in them is invented: reserved example domains, fictional phone ranges, documentation IP ranges, and published test card numbers.
- **`fixtures/reference-values.json`**: expected outputs for every engine function on fixed inputs (families `detect`, `names`, `known`, `terms`, `masks`, `normalize`, `placeholders`, `render`, `csv`, `header`, `columns`, `language`, `restore`, `restoreDocument`, `json`, `jsonWrite`) and per-sample results (`samples.tickets`, `samples.customers`, `samples.email`, `samples.chats`). Tests read it. Application code never imports it, and a test checks that no file under `src/` mentions `reference-values`.

### Privacy and Locality

- The page never calls `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `navigator.sendBeacon`, or `Worker`, and never creates elements that load remote resources. The only exception is the privacy check's deliberate `fetch` (About page), which the CSP refuses; Chromium then logs console errors containing `Content Security Policy` (two for one refused request).
- The app listens for `securitypolicyviolation` events and records the last one in `window.__pii.lastViolation` as `{ directive, blockedURI }`, where `directive` is the event's `effectiveDirective` (or `violatedDirective` when that is empty).
- File contents, findings, placeholders, and cleaned output live only in memory. `localStorage` holds only these keys: `simple-pii:notice:v1` (`"1"` once the notice is acknowledged), `simple-pii:theme` (`"light"` or `"dark"`), `simple-pii:tour:v1` (`"done"`), and `simple-pii:choices:v1` (remembered treatments and column modes keyed by normalized column name, never values). Nothing else is written to any storage.
- Downloads are created with `Blob` and `URL.createObjectURL`, and the object URL is revoked after the click.
- **Test mode.** When the page URL has `test=1` in its query string, the first-visit notice and the guided tour never show, and the report time comes from the `now` query parameter (an ISO timestamp) when present. Nothing else changes.

### Reading Files

`src/engine/text.js`:

- `MAX_BYTES = 26214400` (25 MB) and `WARN_BYTES = 5242880` (5 MB).
- `extensionOf(name)` returns the lowercase text after the last dot (letters and digits only), or `''`.
- `detectKind(name, bytes)` returns `{ kind }` or `{ error }`, checking in this order:
  1. Extension refusals: `xlsx xls xlsm xlsb ods numbers` → `SPREADSHEET`; `pdf doc docx rtf odt pages ppt pptx key odp` → `DOCUMENT`; `png jpg jpeg gif webp heic heif bmp tif tiff svg ico` → `IMAGE`; `mp3 wav m4a aac flac ogg mp4 mov avi mkv webm wmv` → `MEDIA`; `zip gz tgz tar 7z rar bz2 xz` → `ARCHIVE`.
  2. Zero bytes → `EMPTY`. More than `MAX_BYTES` → `TOO_LARGE`.
  3. `csv` → `csv`; `tsv tab` → `tsv`; `json` → `json`; `jsonl ndjson` → `jsonl`; `txt text md markdown log` → `text`.
  4. Otherwise: if the first 8,192 bytes contain a zero byte and do not start with a UTF-16 byte order mark → `BINARY`; else `text`.
- `decodeBytes(bytes)` returns `{ text, encoding, bom, warnings }`, where `encoding` is `'utf-8'`, `'utf-16le'`, `'utf-16be'`, or `'windows-1252'` and `warnings` is an array of codes: bytes `EF BB BF` → `'utf-8'` decoded without those bytes, `bom: true`; `FF FE` → `'utf-16le'`, `bom: true`; `FE FF` → `'utf-16be'`, `bom: true`; otherwise strict UTF-8 (`TextDecoder('utf-8', { fatal: true })`) with `bom: false`; if that throws, `'windows-1252'` with `bom: false` and `warnings: ['NOT_UTF8']`.
- `encodeText(text, bom)` returns UTF-8 bytes, preceded by `EF BB BF` when `bom` is true. Cleaned files are always UTF-8.
- `lineEndingOf(text)` returns `\r\n` if the text contains one, else `\n` if it contains one, else `\r` if it contains one, else `\n`.

`src/engine/csv.js` (RFC 4180):

- `detectDelimiter(text)`: candidates `,` `;` tab `|` in that order. Over the first 20 records, count each candidate per record outside double-quoted sections. For each candidate, take the most frequent nonzero count (ties go to the larger count) and how many records have it. The candidate with the most records wins; ties go to the larger count, then to the earlier candidate. If no candidate appears, `,`.
- `parseCsv(text, delimiter)` returns `{ rows, lineEnding, trailingNewline, warnings }` or, on failure, the same with `error: { code: 'UNCLOSED_QUOTE', line }`:
  - Records end at `\r\n`, `\n`, or `\r`. A field that starts with `"` is quoted; `""` inside it is one `"`; it may contain delimiters and line breaks. A `"` in the middle of an unquoted field is an ordinary character.
  - Text after a closing quote and before the next delimiter or line break is appended to the value, with warning `{ code: 'TEXT_AFTER_QUOTE', row }` (row = 1-based record number).
  - A quoted field still open at the end of the text is the `UNCLOSED_QUOTE` error, where `line` is the 1-based line on which that field started.
  - `trailingNewline` is true when the text ends with a line break; a final line break does not add an empty record. A blank line in the middle is a record with one empty field.
  - Every record after the first whose field count differs from the first record's gives warning `{ code: 'RAGGED_ROW', row }`.
- `needsQuotes(value, delimiter)`: true when the value contains the delimiter, `"`, `\r`, or `\n`.
- `serializeCsv(rows, { delimiter, lineEnding, trailingNewline })`: fields that need quotes are wrapped in `"` with inner `"` doubled; records are joined with `lineEnding`; `lineEnding` is appended when `trailingNewline` is true. For a file written with minimal quoting, `serializeCsv(parseCsv(text))` returns the text exactly; both sample CSVs round trip this way.

`src/engine/json.js`:

- `parseJsonLiterals(text, kind)` for `kind` `json` or `jsonl` returns `{ literals, records }` or `{ error: { code: 'BAD_JSON', line, column, message } }` (1-based line and column of the failure). It is a strict JSON tokenizer (objects, arrays, strings, numbers, `true`, `false`, `null`) that records every string and number literal as `{ kind: 'string' | 'number', start, end, value, path, record }`:
  - `start` and `end` are the literal's offsets in the text (for strings, including the quotes). `value` is the decoded string, or for numbers the exact number text (so 20-digit integers keep every digit).
  - **Records.** For `json`, when the top-level value is an array each element is a record (`record` = 1-based index) and contributes no path segment; otherwise the whole document is record 1. For `jsonl`, each non-blank line is parsed on its own and `record` is its 1-based line number. `records` is the number of records.
  - **Path.** Object keys inside a record are joined with `.`; entering an array element appends `[]`. Examples: `customer.email`, `messages[].text`, `tags[]`. A record that is itself a string or number has path `''`.
  - Error messages: `Unexpected end of file`, `Unexpected character "<c>"`, `Expected a property name`, `Expected ":"`, `Expected "," or "}"`, `Expected "," or "]"`, `Line break inside a string`, `Unterminated string`, `Invalid number`, `Unexpected text after the JSON value`, `Unexpected text after the record`, `Empty file`.
- `writeJson(text, literals, replacements)` takes a `Map` from literal index to a new string and returns the text with only those literals replaced by `JSON.stringify(newString)`; every other byte is unchanged. A replaced number becomes a JSON string.
- `fieldHeader(path)` removes every `[]` and turns dots into spaces (`messages[].text` → `messages text`).

### Types and Treatments

The 21 types, in catalog (priority) order. Treatments: **placeholder** `[PREFIX_n]`; **mask** (partial); **remove** `[<REMOVE LABEL> REMOVED]`; **keep**. Restricted types never get a reversible placeholder, cannot be kept at the type level, and block export while an uncertain one is undecided.

| Type | Label | Allowed (default first) | Placeholder prefix | Remove label | Restricted |
|---|---|---|---|---|---|
| SECRET | Password or secret key | remove | — | SECRET | yes |
| GIFT_CARD | Gift card number | mask, remove | — | GIFT CARD | yes |
| CARD_NUMBER | Card number | mask, remove | — | CARD NUMBER | yes |
| CARD_CVV | Card security code | remove | — | CVV | yes |
| PIN | PIN | remove | — | PIN | yes |
| IBAN | IBAN | mask, remove | — | IBAN | yes |
| BANK_ACCOUNT | Bank account number | mask, remove | — | BANK ACCOUNT | yes |
| SSN | US Social Security number | remove, mask | — | SSN | yes |
| NINO | UK National Insurance number | remove, mask | — | NI NUMBER | yes |
| CARD_EXPIRY | Card expiry date | remove, keep | — | CARD EXPIRY | no |
| BANK_CODE | Routing number or sort code | mask, remove, keep | — | BANK CODE | no |
| EMAIL | Email address | placeholder, mask, remove, keep | EMAIL | EMAIL | no |
| PHONE | Phone number | placeholder, mask, remove, keep | PHONE | PHONE | no |
| ADDRESS | Street address | placeholder, remove, keep | ADDRESS | ADDRESS | no |
| POSTCODE | ZIP or postcode | mask, placeholder, remove, keep | POSTCODE | POSTCODE | no |
| DOB | Date of birth | mask, placeholder, remove, keep | DOB | DATE OF BIRTH | no |
| IP | IP address | placeholder, mask, remove, keep | IP | IP | no |
| URL | Personal web link | placeholder, mask, remove, keep | URL | LINK | no |
| NAME | Person name | placeholder, mask, remove, keep | NAME | NAME | no |
| ID | Customer or account ID | placeholder, mask, remove, keep | ID | ID | no |
| TERM | Custom term | placeholder, remove, keep | TERM | TERM | no |

The catalog in `rules-v1.json` is authoritative for labels, allowed treatments, defaults, prefixes, remove labels, `normalize` method, and colors. UI option labels: `placeholder` "Placeholder", `mask` "Mask", `remove` "Remove", `keep` "Keep".

`src/engine/treat.js`:

- `treatmentOf(type, treatments, R)` returns `treatments[type]` when it is in the type's allowed list, else the catalog default. A disallowed choice is never applied.
- `normalizeValue(type, value, R)` by the type's `normalize` method: `exact` (trim); `lower` (trim, lowercase); `digits` (digits only); `alnum` (uppercase, then letters A–Z and digits only); `phone` (digits only, then an 11-digit value starting with `1` drops the `1`, and a 12-digit value starting with `44` becomes `0` + the rest); `name` (lowercase, `’` → `'`, remove `.`, collapse whitespace, trim); `address` (lowercase, remove `.` and `,`, collapse whitespace, trim); `postcode` (uppercase, remove whitespace).
- **Placeholders.** `createSession()` returns `{ byKey: Map, byToken: Map, counters: {}, reserved: Set }`. `reserveFrom(session, text, R)` adds every match of the placeholder pattern `\[([A-Z]+)_(\d+)\]` in the text to `reserved`. `placeholderFor(session, type, value, R)` returns `null` for types without a prefix; otherwise it looks up `type + "\u0000" + normalizeValue(...)`; a new key gets the next number for that prefix, skipping any token in `reserved`, and records token → the value as first seen. `assignPlaceholders(session, detections, R)` sets `d.placeholder` on every detection in order, whatever its status, so numbers never change when a treatment changes. The session lives for the tab and is shared by every file in it.
- `maskValue(type, value)`:
  - NAME: the first letter of each word (`[A-Za-z][A-Za-z'’-]*`), uppercased, plus `.`, joined by spaces (`Jane Doe` → `J. D.`); `*` if there are none.
  - EMAIL: first character + `***@` + the domain after the last `@` (`jane.doe@example.com` → `j***@example.com`).
  - POSTCODE: a US ZIP keeps its first 3 digits then `**`, plus `-****` for ZIP+4 (`62704-1234` → `627**-****`); otherwise the part before the last space plus ` ***` (`SW1A 1AA` → `SW1A ***`), or with no space all but the last 3 characters plus `***`.
  - DOB: month names become `***`; then every digit outside the first run of 4 digits becomes `*` (`1985-03-12` → `1985-**-**`, `March 12, 1985` → `*** **, 1985`); with no 4-digit run, every digit except the last 2 becomes `*` (`3/12/85` → `*/**/85`).
  - IP: IPv4 keeps the first two octets (`203.0.113.42` → `203.0.*.*`); IPv6 keeps everything up to and including the second `:` and turns every later hex digit into `*`.
  - Every other type: every letter and digit except the last 4 letters or digits becomes `*`, other characters stay (`4111 1111 1111 1111` → `**** **** **** 1111`, `+1 (312) 555-0148` → `+* (***) ***-0148`); a value with 4 or fewer letters and digits becomes all `*`.
- `removeText(type, R)` → `[<removeLabel> REMOVED]`, for example `[CARD NUMBER REMOVED]`.
- `replacementFor(d, treatment, R)` returns the placeholder, mask, remove text, or the value.
- `renderString(original, dets, treatments, R)` replaces, from left to right, each detection with status `applied` whose effective treatment is not `keep`.
- `renderDataset(ds, detections, treatments, R)` returns the whole cleaned file as text: text files through `renderString`; CSV and TSV by replacing cell values (never the header row) and calling `serializeCsv` with the file's delimiter, line ending, and trailing newline; JSON and JSON Lines by `writeJson` with a replacement for each literal whose rendered value differs.

### Detection

`src/engine/rules.js`: `CONF_RANK = { low: 1, medium: 2, high: 3, manual: 4 }`, and `compileRules(rulesJson, lexiconJson)` returns `R` with `version`, `catalog` (each entry gains `priority` = its index), `byType`, `patterns` (each gains `re`), `lex` (`first`, `last`, `ambiguous`, `common` as `Set`s), `names` (the rules' `names` object plus `stop`, `notFirst`, and `weakIntro` sets), `columns`, `language`, `ibanLengths`, `cardBrands`, `placeholderRe`, and `notices`. It throws `Not a Simple PII rules file` when `format` is not `simple-pii-rules`.

`src/engine/detect.js`:

- `luhnValid(digits)`, `cardBrand(digits, brands)` (first brand, in file order, whose lengths include the digit count and one of whose `[lo, hi]` ranges contains the number formed by the first `String(lo).length` digits), `ibanMod97(compact)` (move the first 4 characters to the end, replace letters A–Z with 10–35, remainder mod 97 equals 1), and `abaValid(d)` (9 digits with 3·(d1+d4+d7) + 7·(d2+d5+d8) + (d3+d6+d9) divisible by 10).
- `detectPatterns(text, R)`: for every pattern in file order and every match (`matchAll`), the span is the indices of capture group `group` (skipped if it did not take part); the named validator may drop the match, change its confidence, or shorten it; the candidate is `{ type, start, end, value, confidence, method: 'pattern:' + id, label }`. Validators:
  - `nanp`: digits of the value; an 11-digit value starting with `1` drops it; it must then be 10 digits whose 1st and 4th digits are 2–9.
  - `ukphone`: the national number (digits after `44` when the value starts with `+44`, else after the leading `0`) must be 10 digits starting with 1, 2, 3, 7, 8, or 9; confidence is `high` when the value starts with `+44` or contains a space, else `medium`.
  - `ipv6`: at most one `::` and no `:::`; groups (split on `::` then `:`, ignoring empty parts when `::` is present) are 1–4 hex digits; at most 7 groups with `::`, exactly 8 without (and no leading or trailing `:`); at least 3 groups.
  - `card`: 13–19 digits that pass Luhn; `high` when `cardBrand` finds a brand, else `medium`.
  - `cardNearMiss`: 13–19 digits that fail Luhn → `low`; a Luhn-valid number is dropped (the `card` pattern covers it).
  - `iban`: compact = value without spaces; with a known country length L the first L characters must pass mod 97 and the detection ends after the L-th non-space character (`high`); for an unknown country, 15–34 characters passing mod 97 → `medium`.
  - `aba`: `high` when `abaValid`, else `medium`.
  - `ssn`: 9 digits whose area (first 3) is not 000, 666, or 900–999, group (next 2) is not 00, and serial (last 4) is not 0000.
  - `password`: trailing characters `.,;:)]}'"` are stripped; at least 4 characters must remain; the detection ends there.
  - `passwordIs`: as `password`, and the value must also contain at least one character that is not an ASCII letter (so "my password is incorrect" finds nothing).
  - `url`: trailing `.,;:!?)` are stripped; at least 4 characters must remain.
  - `personalUrl`: as `url`, and the link's first site label or one of its path segments must split on `-`, `_`, `.`, or `+` into 2–3 parts of 2 or more ASCII letters whose first part is in `first` and last part is in `last` or not in `common`, or whose last part is in `last` and first part is not in `common` (`jane-doe`, `priya.tremblay`; not `grace-period` or `getting-started`).
  - `address`: `high` when capture group 1 (the city with state and ZIP, or town with postcode) took part, else `medium`.
- `detectTerms(text, terms)`: each term `{ text, type }` (trimmed, non-empty) matches case-insensitively as a whole phrase: `(?<![A-Za-z0-9])` + the escaped text with each run of whitespace as `\s+` + `(?![A-Za-z0-9])`. Each match is `{ type, value: <matched text>, confidence: 'manual', method: 'term', label: 'a term you added' }`.
- `resolveOverlaps(cands, R)` sorts by confidence rank (high first), then span length (longer first), then catalog priority (earlier first), then start, and keeps each candidate that does not overlap one already kept (`a.start < b.end && b.start < a.end`). It returns the kept ones sorted by start.
- `detectText(text, { R, knownNames = [], terms = [], names = true })` returns `resolveOverlaps` of the pattern, name (only when `names` is true), and term candidates.
- `looksNonEnglish(text, R)`: sample = the first 20,000 characters; letters = all `\p{L}`; none → false; if at least 30% of the letters are outside `A–Z a–z U+00C0–U+024F` → true; words = runs of those Latin letters, lowercased; fewer than 50 → false; otherwise true when fewer than 15% of the words are in `language.stopwords`.

Every pattern, list, and threshold above comes from `rules-v1.json`. The pattern `label` is the human-readable "Found by" text.

### Person Names

`src/engine/names.js` finds English person names in free text. With `L` = the lexicon sets, `N` = `R.names`, and `knownNames` = name values from the same file's name columns:

- **Tokens.** `tokenize(text)` returns matches of `/\p{L}(?:[\p{L}\p{M}'’-]*[\p{L}\p{M}])?/gu` as `{ t, s, e, key }`, where `key` is `nameKey(t)`: Unicode NFD, combining marks removed, lowercased, apostrophes and hyphens removed (`Zoë` → `zoe`). A token longer than 2 characters ending in `'s` or `’s` loses those 2 characters. `key` is the token lowercased with `'`, `’`, and `-` removed.
- **Title case.** `isTitle(t)`: at least 2 characters, starts with an uppercase letter (`\p{Lu}`), contains at least one lowercase letter (`\p{Ll}`) (`O'Brien`, `McDonald`, and `Jean-Luc` qualify; `JANE` does not).
- **Known sets.** `knownNameSets(knownNames, 3)`: `full` = keys of each known value with 2 or more tokens, joined by single spaces; `parts` = every token key with at least 3 characters.
- Helpers: `adjacent(a, b)` is true when exactly one space, tab, or no-break space separates the tokens. `nameToken(t)`: title case, key not in `N.stop`, and key in `first`, `last`, or `parts`, or not in `common`. `run(i)`: up to 3 consecutive adjacent name tokens starting at token i, stopping at the first one that is not a name token. `sentenceInitial(t)`: skipping back over spaces, tabs, and `" ' “ ‘ ( [`, the start of the text or one of `. ! ? : ;` or a line break. `risky(key)`: in `ambiguous` or `common`.

`detectNames(text, R, knownNames)` returns candidates of type NAME from four rules; `resolveOverlaps` later picks between them:

1. **Cue phrases.** For each group in `N.cueGroups` (greeting, signoff, introStrong, label, relation, title), the regex is `(?<![A-Za-z])(?:<cues>)(?![A-Za-z])<separator>` with cues sorted longest first, `'` matching `'` or `’`, and spaces matching `[ \t]+`. Separators: greeting `,?[ \t]+`; signoff `[ \t]*,[ \t]*`; introStrong and relation `[ \t]+`; label `[ \t]*:[ \t]*`; title `\.?[ \t]+`. Flags `gi`, except title, which is case-sensitive. The token that starts exactly where the match ends begins `run`; an empty run is skipped. Confidence: in introStrong, when the matched cue is one of `N.weakIntroCues` (this is, it is, it's, i am, i'm), the first token must be in `first` or `parts` (`high`), else no candidate; in the other strong groups (greeting, signoff, introStrong, title), `high` when the first token is in `first`, `last`, or `parts`, else `medium`; in label and relation, `high` when it is in `first` or `parts`, else `low`.
2. **Line after a sign-off.** A line matching `^[ \t]*(?:<signoffLine cues>)[ \t]*[,!.]?[ \t]*$` (case-insensitive) is followed by a name line: the next line, or the one after it if the next is blank. On that line, after leading spaces and an optional `-`, `--`, `—`, or `–` plus spaces, a run must start; what follows the run on the line must be empty, or start with `,`, or with whitespace then `|`, `(`, `-`, `–`, or `—`. Confidence as for strong groups.
3. **Known names.** At each token, the longest sequence of 4, 3, or 2 tokens separated only by spaces or tabs whose keys (any letter case) form an entry of `full` is a `high` candidate. Otherwise a title-case token whose key is in `parts` is `high` when not risky, `medium` when risky and not sentence-initial, and nothing when risky and sentence-initial.
4. **Lexicon.** For each title-case token not in `N.stop` and not directly preceded (adjacent) by a token in `N.notFirst` (such as San, Fort, St, New):
   - If its key is in `first`: when the next token is adjacent, title case, not in `N.stop`, and (if the first is ambiguous) in `last`, or (otherwise) in `last` or not in `common`, the pair is a `medium` candidate, extended by one more adjacent title-case token in `last`. Also a single-token candidate: `medium` when not ambiguous; `low` when ambiguous and not sentence-initial; none when ambiguous and sentence-initial.
   - Else, if its key is not in `common` and not in `N.notFirst` and the next token is adjacent, title case, in `last`, and not in `N.stop`: a `medium` pair, extended the same way.

Method and label for each rule: `names:greeting` "name after a greeting such as "Hi""; `names:signoff` "name after a sign-off such as "Thanks,""; `names:intro` "name after "my name is" or "this is""; `names:label` "name after a label such as "Name:""; `names:relation` "name after words such as "spoke to""; `names:title` "name after a title such as "Mr""; `names:signoff-line` "name on the line after a sign-off"; `names:known` "name that also appears in a name column"; `names:pair` "first name followed by a surname" (or "name followed by a common surname" for the second lexicon case); `names:single` "common first name" (or "common first name that is also an ordinary word" for ambiguous ones).

### Columns and Fields

`src/engine/columns.js` decides how each CSV column or JSON field is scanned:

- `normalizeHeader(h)`: lowercase, every run of characters other than a–z and 0–9 becomes one space, trimmed.
- `isEmptyValue(v, R)`: the trimmed, lowercased value is in `columns.emptyValues` (`''`, `n/a`, `na`, `none`, `null`, `nil`, `-`, `--`, `unknown`, `not provided`, `redacted`, `tbd`).
- `matchHeader(header, R)` → `{ type, strength, phrase }` or null. Skip types whose `exclude` phrases occur in the header tokens. For every `strong` then `weak` phrase whose tokens occur contiguously in the header tokens, score = (1 if the match ends at the last header token else 0, number of phrase tokens, −catalog priority). The highest score wins, compared in that order.
- Value tests on a sample: `sampleValues` takes the first 200 values that are not empty values, trimmed. NAME: `nameShape` (at most 60 characters; 1–4 whitespace-separated parts each matching `^[A-Za-z][A-Za-z'’.-]*$`; some part with at least 2 letters; the first token not in `N.stop`; not every token a common word that is in neither `first` nor `last`). EMAIL and IP: `coveredBy` (a pattern detection of that type covers at least 80% of the value's length). POSTCODE: `^\d{5}(?:-\d{4})?$` or a whole UK postcode. DOB: `^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$` or a month-name date. CARD_NUMBER: digits, spaces, and dashes with 13–19 digits. CARD_EXPIRY: `^(?:0?[1-9]|1[0-2]) ?[/-] ?(?:\d{2}|\d{4})$`. CARD_CVV: `^\d{3,4}$`. PIN: `^\d{4,8}$`. BANK_ACCOUNT: digits, spaces, and dashes with 6–17 digits. BANK_CODE: `^\d{9}$` or `^\d{2}-?\d{2}-?\d{2}$`. IBAN: `^[A-Z]{2}\d{2}[A-Z0-9 ]{11,40}$` (any case). SSN: `^\d{3}-?\d{2}-?\d{4}$`. NINO: `^[A-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]$` (any case). PHONE: `^\+?[\d\s().-]{7,24}$` with 10–15 digits. GIFT_CARD: `^[A-Z0-9 -]{8,30}$` (any case) with at least 4 digits. ADDRESS, ID, and SECRET have no value test.
- `classifyColumn(header, values, R)` → `{ mode, confidence, evidence }`:
  1. With a header match and a non-empty sample: ratio = share of the sample passing the type's value test (null if it has none). A strong match gives the type with `high` when the ratio is null or at least 0.5, else `medium`. A weak match gives the type with `high` only when the ratio is at least 0.5.
  2. Otherwise, with at least 3 sampled values: among EMAIL, PHONE, IP, CARD_NUMBER, IBAN, SSN, NINO (in that order), the type whose `coveredBy` share is highest and at least 0.8 gives that type with `high`.
  3. Otherwise `TEXT`.
- `guessHeader(rows, R)` (2026.12.2: a repeated cell no longer rules out a header when some cell of the row matches a column header phrase): true when there are at least 2 rows and every first-row cell (trimmed) is non-empty, is not only digits, spaces, and `.,$€£%+-`, is distinct from the others ignoring case, and contains no pattern detection.

Column modes: a type (every non-empty value is one finding of that type, spanning the trimmed value, with the column's confidence, method `column`, and label `everything in "<column name>" looks like: <type label in lowercase>`), `TEXT` (each value is scanned with `detectText`), or `SKIP` (nothing in the column is checked or changed). A person's choice overrides the automatic mode and has confidence `high`.

### Scanning

`src/engine/scan.js`:

- `loadDataset(name, bytes, R)` returns `{ dataset }` or `{ error, text? }` (error `{ code, line?, column?, message?, bytes }`; `text` is the decoded text for `UNCLOSED_QUOTE` and `BAD_JSON` so the file can be opened as plain text). Steps: `detectKind`; `decodeBytes`; text that is empty after trimming → `EMPTY`; then per kind: CSV and TSV parse with the tab delimiter (TSV) or `detectDelimiter`, add parse warnings, and set `header = guessHeader(rows)`; JSON and JSON Lines parse their literals; text records its line ending. A dataset is `{ id, name, kind, bytes, encoding, bom, warnings, text, ... }`; ids are `f1`, `f2`, ... in load order for the tab.
- `tableShape(ds)`: data rows are the rows after the header row when `header` is true; width is the longest row; column names are the header cells (when present and non-empty) or `Column 1`, `Column 2`, ...
- `classify(ds, opts, R)`: for CSV, one entry per column `{ index, name, auto, mode, confidence }` using `classifyColumn(header ? name : null, values)`; for JSON, one entry per field path in first-appearance order using `classifyColumn(path ? fieldHeader(path) : null, values)` with `name` = the path or `(value)`. `opts.modes[index or path]` overrides the mode.
- `knownNames` = distinct trimmed non-empty values of every column or field whose mode is NAME.
- `scanDataset(ds, opts, R)` with `opts = { modes, terms, decisions, ignored }` returns `{ detections, columns, nonEnglish }`:
  - Text: when the text is longer than 262,144 characters it is cut into chunks at line breaks (each chunk runs to just past the first `\n` at or after 262,144 characters from its start). Each chunk is scanned together with the line before it and the next 4,096 characters, keeping only detections that start inside the chunk.
  - Tables: for each data row in order, for each column in order: skip `SKIP` columns, missing cells, and empty values; `TEXT` → `detectText(value, { R, knownNames, terms })` with `row` (1-based data row) and `col` (column index); a type → one whole-value detection.
  - JSON: for each literal in order, by its field's mode, with `row` = record, `col` = path, and `lit` = literal index.
  - Then detections are numbered `d1`, `d2`, ... in that order; `norm = normalizeValue(type, value)`; `status` is `pending` for `low` confidence and `applied` otherwise; `opts.decisions[decisionKey(d)]` of `apply` or `ignore` sets `applied` or `ignored`; a `type + "\u0000" + norm` in `opts.ignored` sets `ignored`.
  - `decisionKey(d)` = `[row ?? '', col ?? '', start, end, type].join(':')`.
  - `nonEnglish` = `looksNonEnglish` of the text (text files) or of the TEXT-mode values joined with line breaks, appending whole values while the sample is under 20,000 characters (string literals only, for JSON).
- `scanAsync(ds, opts, R, { onProgress, signal, sliceRows = 500, sliceLiterals = 2000 })` returns exactly what `scanDataset` returns, working in slices (500 rows, 2,000 literals, or one text chunk). After each slice it calls `onProgress(fraction done)`, yields with `setTimeout(0)`, and then, if `signal.aborted`, rejects with an error whose `code` is `CANCELLED`.

### Review Rules

- **Statuses.** `applied` (changed by its type's treatment unless that is keep), `pending` (low confidence: left as it is until the person decides), `ignored` (the person said it is not sensitive). Terms are always `applied`.
- **Check these** lists every `pending` detection: restricted ones first, then in id order.
- **Export gate.** `canExport(detections, R)` in `src/engine/report.js` returns `{ ok, mustDecide }`, where `mustDecide` counts `pending` detections of restricted types. Every export action (download, copy, reports) refuses while `ok` is false.
- **Not sensitive anywhere** adds `type + "\u0000" + norm` to the tab's ignored set, which applies to every file in the tab.
- **Rescans.** Adding or removing a term rescans every file. Changing a column mode, the header setting, or the delimiter rescans that file (a delimiter change reparses it and guesses the header again unless the person changed the header setting). Decisions are kept by `decisionKey`. Placeholders already issued keep their numbers; new values get new numbers.

### Export and Report

`src/engine/report.js`:

- `sha256Hex(data)` (WebCrypto `crypto.subtle.digest`, lowercase hex), `baseName(name)` (`{ base, ext }`; a name with no extension gets `ext` `txt`), `cleanName(name)` → `<base>-clean.<ext>`, `reportName(name, fmt)` → `<base>-report.<fmt>`.
- `summarize(detections, treatments, R)` → `{ detected, changed, keptByYou, leftForReview, mustDecide, terms }`: changed = applied with a treatment other than keep; keptByYou = ignored plus applied with keep; leftForReview = pending, not restricted; mustDecide = pending, restricted; terms = method `term`.
- `countsByType(detections, treatments, R)` → for each type with findings, in catalog order: `{ type, label, detected, changed, treatment }`.
- `buildReport({ ds, detections, columns, treatments, nonEnglish, now, inputSha256, output, restoreKeySaved, termsCount, version, R })` returns:

```
{ tool: "Simple PII", version, rulesVersion, generatedAt: now,
  input: { name, kind, bytes, sha256, encoding, rows, columns, delimiter, header },
  output: { name, bytes, sha256 },
  summary, types, columns: [{ name, mode, treatment }],
  customTerms, restoreKeySaved, warnings, notChecked, notice }
```

  `rows` is data rows (CSV and TSV) or records (JSON), else null; `columns` (count) and `delimiter` and `header` are null where they do not apply; a column's `treatment` is null for TEXT and SKIP; `warnings` holds `notices.languageWarning` when `nonEnglish`; `notChecked` and `notice` (the notice paragraphs) come from the rules file. A report never contains a detected value or a custom term's text.
- `reportMarkdown(report)` returns, in order: `# Simple PII report: <input name>`; a line `Generated <time> by Simple PII <version> (rules <rulesVersion>).`; `## Files` with `- Original: <name>, <bytes> bytes, SHA-256 <hash>` and `- Cleaned: ...`; `## Summary` with `- Found:`, `- Changed:`, `- Kept by you:`, `- Not sure, left as they were:`, and `- From terms you added:` lines; `## By type` as a table `| Type | Found | Changed | Treatment |`; `## Columns` as a table `| Column | Handling |` (handling `scanned as text`, `skipped`, or `<TYPE> (<treatment>)`) when there are columns; `## Warnings` when there are any; `## Not checked` as a list; and `## Before you share` with the notice paragraphs.
- The cleaned file is `encodeText(renderDataset(...), ds.bom)`, downloaded as `cleanName(name)`. The report's `output.sha256` is the hash of exactly those bytes, and `input.sha256` is the hash of the original file's bytes.

### Restore and Restore Key

`src/engine/restore.js`:

- `restoreText(text, map, R)` replaces every placeholder found in `map` with its original value and returns `{ text, restored, unknown }`, where `restored` counts replacements and `unknown` lists placeholder-shaped tokens not in the map, once each, in first-seen order. Text such as `[name_1]` or `[NAME-1]` is not a placeholder.
- `restoreDocument(kind, text, map, R)` keeps the file valid: CSV and TSV are parsed (delimiter detected, tab for TSV), each cell restored, and written back with the same delimiter, line ending, and trailing newline (so a restored address with a comma is quoted); JSON and JSON Lines restore inside string literals through `writeJson`; text, and any CSV or JSON that does not parse, use `restoreText`.

`src/engine/keyfile.js` (WebCrypto only):

- `encryptKey(entries, passphrase, { iterations = 600000, now })` → JSON text, pretty-printed with 2 spaces: `{ format: "simple-pii-restore-key", version: 1, createdAt, kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt }, cipher: { name: "AES-GCM", iv }, data }`. Salt is 16 random bytes and the IV 12 random bytes (base64). The key is PBKDF2-SHA-256 → AES-GCM 256. `data` is the base64 ciphertext of the UTF-8 JSON `{"entries":[[placeholder, original], ...]}`.
- `decryptKey(text, passphrase)` → entries; throws an error with `code` `NOT_A_KEY` when the text is not JSON or lacks the format, version 1, `kdf`, `cipher`, or `data`, and `BAD_PASSPHRASE` when decryption or parsing fails.
- A restore key holds every placeholder in the tab's session. Restricted types never have placeholders, so card, bank, password, and government-ID values can never be in a key.

### Remembered Choices and Team Rules

- **Remember my choices on this computer** is on by default. While on, every treatment change and column-mode change is saved to `simple-pii:choices:v1` as `{ treatments: { TYPE: treatment }, columns: { "<normalized header>": mode } }` (header normalized with `normalizeHeader`). `treatments` holds each type the person has set, and `columns` holds each column or field whose mode is not Automatic; setting a column back to Automatic removes its entry. On page load, saved treatments replace the defaults (disallowed ones are ignored). When a CSV or JSON file loads, saved column modes apply to columns or fields with the same normalized name, and the Review screen shows `Used your saved choices for <n> column(s).` (`column` when n is 1). Custom terms are never saved automatically.
- **Export rules** downloads `simple-pii-rules.json`: `{ format: "simple-pii-team-rules", version: 1, treatments, columns }`, plus `terms: [{ text, type }]` only when "Include custom terms" is ticked.
- **Import rules** reads such a file: it applies allowed treatments, column modes (for files loaded afterwards and the current file, which is rescanned), and terms; saves them when remembering is on; and shows `Loaded rules: <a> treatment(s), <b> column(s), <c> term(s).`, or `That file isn't a Simple PII rules file.` when `format` or `version` is wrong.
- **Clear everything saved on this computer** removes every `simple-pii:` key from `localStorage` and resets treatments to the defaults.

### Web UI

**Visual design.** Calm and plain: system font stack (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`, 15px base), monospace (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`) for data cells, placeholders, and code, 8px spacing grid, 8px corner radius on cards and 6px on controls, 1px borders, no gradients. CSS custom properties on `:root[data-theme="light"]` and `:root[data-theme="dark"]`:

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#f6f7f9` | `#0e1116` |
| `--surface` | `#ffffff` | `#161a21` |
| `--surface-2` | `#f0f2f5` | `#1d222b` |
| `--border` | `#d8dde4` | `#2b323d` |
| `--text` | `#18202b` | `#e8ebf0` |
| `--text-2` | `#3d4757` | `#c3cad5` |
| `--muted` | `#5b6677` | `#9aa4b4` |
| `--accent` | `#3451c7` | `#8ea2ff` |
| `--accent-text` | `#ffffff` | `#0e1116` |
| `--danger` | `#b42318` | `#ff8a80` |
| `--warn` | `#9a5b00` | `#ffb86b` |
| `--ok` | `#237a3b` | `#7ad694` |

Each type's color is its catalog `color`. A highlight (`mark`) has a background of that color at 16% opacity (28% in dark), a 2px bottom border in that color (in dark, `color-mix(in srgb, <color> 65%, white)`), and `--text` text. Pending highlights use a dashed bottom border and a small `?` badge; ignored highlights have no background and a dotted `--muted` underline. In the cleaned view, replacements are monospace chips with the type color at 16% opacity. The theme starts from `prefers-color-scheme`, toggles between light and dark, and is saved in `simple-pii:theme`; `document.documentElement.dataset.theme` holds the current theme.

**Layout.** A 56px header; on the Clean data screen a 260px file sidebar beside the main area; on Review, a 320px findings panel to the left of the preview. Below 1100px wide the sidebar becomes a strip above the stepper; below 900px the findings panel stacks above the preview. The page never scrolls sideways at 900px or wider; wide tables scroll inside their own container.

**Shell.**
- Header `app-header`: shield logo (inline SVG, `aria-hidden`), `app-name` "Simple PII", nav links `nav-clean` "Clean data" (`#/`), `nav-restore` "Restore" (`#/restore`), `nav-about` "About & safety" (`#/about`), the current one with `aria-current="page"`; on the right, `privacy-badge` (a button: shield icon and "Offline · nothing leaves this tab", which opens About at the privacy section), `settings-open` (gear, aria-label "Settings"), and `theme-toggle` (aria-label "Switch to dark theme" or "Switch to light theme").
- Routes: `#/` (and empty or unknown) shows `screen-clean`, `#/restore` shows `screen-restore`, `#/about` shows `screen-about`. Exactly one screen is visible.
- Footer `app-footer`: "Simple PII 1.0.0 · rules 2026.12.2 · Runs in your browser. Not legal advice." and the link `footer-work-link` "Using it at work?" to the About page's work section.

**First-visit notice** `notice-modal` (`role="dialog"`, `aria-modal="true"`, labelled by its title): shown when `simple-pii:notice:v1` is not set and not in test mode, over a backdrop, before anything else can be used. Title, the three paragraphs, and the button `notice-ack` come from `notices.notice`. Focus stays inside the dialog; Escape and backdrop clicks do nothing. "I understand" stores the flag and closes it.

**Clean data screen** `screen-clean`:
- File sidebar `file-list`, heading "Your files": one `file-item` per file (name, kind badge, `24 rows`, `5 records`, or `1,076 characters`; the active one highlighted; click to select) with `file-remove` (aria-label `Remove <name>`), and `add-another` "Add another file" (opens the Add step).
- Stepper `stepper` with buttons `step-add` "1 Add data", `step-review` "2 Review", `step-export` "3 Export"; the current one has `aria-current="step"`; Review and Export are disabled with no active file. `step-review` carries `check-badge` with the number of pending items (hidden at 0; `--danger` when any must be decided).
- **Add step** `add-step`: `dropzone` (role button, focusable; Enter or Space opens the file picker; accepts drag and drop) reading "Drop a file here" and "CSV, TSV, JSON, JSON Lines, or text · up to 25 MB", with `choose-file` "Choose a file" (opens the hidden `file-input`), `paste-open` "Paste text", and multiple-file drops (each file loads in turn). Then "No data handy? Try a sample:" and four cards: `sample-tickets` "Support tickets" / "24 tickets with card numbers, addresses, and passwords in the text" / CSV; `sample-customers` "Customer list" / "A 12-row customer export with names, emails, birthdays, and ZIP codes" / CSV; `sample-email` "Email thread" / "A billing email with a card number, bank details, and signatures" / Text; `sample-chats` "Chat log" / "Five support chats in JSON Lines" / JSON Lines. Then `trust-strip` with exactly: "Runs in this browser tab. Nothing is uploaded.", "Nothing is saved. Close the tab and it's gone.", "You review every change before you export." Load errors show in `load-error` (`role="alert"`), plus `open-as-text` "Open as plain text" for `UNCLOSED_QUOTE` and `BAD_JSON`. A successful load selects the new file and moves to Review.
- **Paste dialog** `paste-dialog`: "Paste text" title, `paste-text` textarea, `paste-name` (default `pasted-text.txt`), `paste-submit` "Check this text" (disabled while the textarea is empty or only whitespace), `paste-cancel` "Cancel". Pasted text loads as a text file with that name.
- **Progress** `scan-progress` (`role="progressbar"` with `aria-valuemin` 0, `aria-valuemax` 100, `aria-valuenow`) covers the main area while a file is read and scanned, with `scan-progress-text` (`Checking support-tickets.csv… 40%`), `scan-large-note` for files of at least 5 MB, and `scan-cancel` "Cancel". After cancelling, the file is discarded and `load-note` says "Stopped. Nothing from that file was kept."
- **Review step** `review-step`:
  - `file-bar`: the name, a kind badge, the shape (`24 rows · 11 columns`, `5 records · 8 fields`, or `1,076 characters`), the encoding, for CSV and TSV `delimiter-select` (Comma, Semicolon, Tab, Pipe) and `header-toggle` "First row is a header", `file-warnings` (one line per warning), `language-warning` (`notices.languageWarning`, when the text looks non-English), and `saved-choices-note` (when saved column modes were used).
  - `findings-panel`, heading "What we found": `findings-summary` (`119 items in 17 types`, or `1 item in 1 type`); one `type-row` per type with findings, in catalog order, each with `data-type`, a color dot, the label, `type-count`, `treatment-select` (only allowed options; restricted rows also show `type-lock` with the tooltip "Card, bank, password, and government ID values can only be masked or removed."), and `type-example` showing the first applied finding of that type and what it becomes (`maria.gonzalez@example.com → [EMAIL_1]`); with no findings, `no-findings` "We didn't find anything we check for." and `notices.noFindingsWarning`. Then for CSV a `columns-panel` "Columns" (for JSON, "Fields"): one `column-row` per column or field (`data-col` = index or path) with its name, `column-chip` (the type label, "Scanned as text", or "Skipped"), and `column-mode` with "Automatic (<type label or Scanned as text>)", each type label, "Scan as text", and "Skip". Then `coverage-note`: a collapsed "What Simple PII doesn't check" listing `notices.notChecked` and `notices.noFindingsWarning`.
  - Toolbar: `view-original` "Original", `view-clean` "Cleaned", and for text and JSON `view-split` "Side by side" (a radio group); for CSV `filter-changed` "Only rows with findings"; `check-open` "Check these" with `check-count`; `term-open` "Add a term"; `go-export` "Next: Export".
  - Table preview `grid` for CSV and TSV: a table with the header row and 50 data rows per page; each data cell has `data-row` and `data-col`; `page-prev`, `page-next` (disabled at the ends), and `page-info` (`Rows 1–50 of 120`). Document preview `doc` for text and JSON shows the file's text with line breaks kept; in side-by-side mode `doc-split` shows `doc-original` and `doc-clean`. For text longer than 200,000 characters only the first 200,000 are shown, with `doc-truncated` "Showing the first 200,000 characters of 645,600. The whole file is cleaned when you export." (numbers with thousands separators).
  - In the Original view every finding is a `<mark>` with `data-testid="hl"`, `data-id`, `data-type`, `data-conf`, `data-status`, `tabindex="0"`, `role="button"`, and an `aria-label` of the type label and confidence. In the Cleaned view each changed value is a `<span data-testid="out" data-type="...">` holding its replacement, and the text otherwise equals the cleaned output.
  - Clicking a mark, or pressing Enter on it, opens `det-popover` (`role="dialog"`) next to it: `det-type` (label), `det-method` (`Found by: <label>`), `det-confidence` (`Confidence: High`, `Medium`, `Low`, or `Your term`), `det-becomes` (`Becomes: <replacement>` when applied, `Stays as it is` when ignored or kept, `Not changed unless you choose Change it` when pending), and buttons `det-apply` "Change it" (pending or ignored), `det-ignore` "Not sensitive" (restricted types: "Not a real card or bank number"), `det-ignore-all` "Not sensitive anywhere", and `det-close`. Escape or a click outside closes it; other keys do nothing.
  - Selecting text inside the document preview, or inside one table cell, shows `mark-selection` "Mark as personal", which opens the term dialog with the selection filled in.
  - **Check these** `check-panel`: a drawer from the right over a backdrop (`role="dialog"`), heading "Check these" with the count; one `check-item` (`data-id`) per pending finding with `check-type`, `must-decide` "Must decide" for restricted types, `check-snippet` (up to 40 characters before and after, with the value in a `<mark>`), `check-where` (`Row 13 · Description`, `Record 3 · messages[].text`, or `Line 12`), `check-reason` (the label), and `check-apply` "Change it" and `check-ignore` "Not sensitive" (restricted: "Not a real card or bank number"). ArrowDown and ArrowUp move focus between items, `a` changes the focused item, `n` marks it not sensitive, and Escape closes the drawer; decided items leave the list and focus moves to the next one; other keys do nothing. When empty, `check-empty` "Nothing left to check."
  - **Term dialog** `term-dialog`: `term-text`, `term-type` ("Other (custom term)" TERM, "Person name" NAME, "Street address" ADDRESS, "Customer or account ID" ID), `term-add` "Add term" (disabled when the text is empty), `term-list` with one `term-item` per term and its `term-remove`, and `term-close`. Terms apply to every file in the tab.
- **Export step** `export-step`:
  - `export-summary`: `We'll change 117 of 119 items in support-tickets.csv.` followed by one `export-type` row per type (label, count, treatment).
  - `export-kept`: `Kept as they are: <keptByYou + leftForReview> (<leftForReview> not sure, <keptByYou> you chose to keep).`
  - When blocked: `export-blocked` (`role="alert"`) `Decide on 1 item before exporting.` (`items` for more than one) with `export-open-check` "Open Check these"; `download-clean`, `copy-clean`, `download-report-json`, and `download-report-md` are disabled.
  - `residual-risk` "Before you share": `notices.notChecked` as a list, `notices.noFindingsWarning`, and `notices.languageWarning` when it applies.
  - `work-reminder`: `notices.workReminder` and a link "What to ask your team" to the About work section.
  - Buttons: `download-clean` "Download cleaned file", `copy-clean` "Copy cleaned text", `download-report-json` "Report (.json)", `download-report-md` "Report (.md)", and `save-key-open` "Save restore key…" (shown when the tab has at least one placeholder).
  - `report-preview`: the summary numbers and the by-type table in readable form.
  - `toast` (`role="status"`) confirms actions: `Downloaded support-tickets-clean.csv`, `Cleaned text copied.`, `Restore key saved.`
- **Copying** uses `navigator.clipboard.writeText` and falls back to a hidden textarea with `document.execCommand('copy')`; either way `window.__pii.lastCopied` holds the copied text.

**Restore screen** `screen-restore`: a short explanation ("Paste text that contains placeholders like [NAME_1], for example an AI's reply, and Simple PII puts the original values back."), `restore-warning` (`notices.restoreWarning`), the map choice `map-session` (`This tab: 73 placeholders`) and `map-key` (`Restore key: <file name> (<n>)`, disabled until a key is unlocked; selected automatically when one is), the key area `key-file`, `key-pass`, `key-unlock` "Unlock", and `key-status`, the input `restore-input` (label "Text with placeholders"), `restore-run` "Put the originals back", `restore-output` (restored values wrapped in `<mark>`), `restore-stats` (`Restored 2 placeholders.`, `Restored 1 placeholder.`), `restore-unknown` (`Not found: [NAME_9]`, comma-separated, hidden when none), `restore-copy` "Copy", and `restore-file` (a file input; the restored file downloads as `<base>-restored.<ext>` through `restoreDocument`).

**Restore key dialog** `key-dialog` (from `save-key-open`): `key-pass-1` and `key-pass-2`, the hint "There is no way to recover a forgotten passphrase.", `key-error` (`Use at least 12 characters.` or `The passphrases don't match.`), `key-save` "Save key" (enabled only when the passphrase has at least 12 characters and both match), and `key-cancel`. Saving downloads `simple-pii-restore-key.json` and marks `restoreKeySaved` for later reports. Unlock results in `key-status`: `Unlocked 73 placeholders from simple-pii-restore-key.json.`, `That passphrase doesn't unlock this key.`, or `This isn't a Simple PII restore key.`

**Settings dialog** `settings-dialog` (from `settings-open`): `remember-toggle` "Remember my choices on this computer", `rules-export` "Export rules", `rules-include-terms` "Include custom terms", `rules-import` (file input, label "Import rules"), `rules-status`, `clear-saved` "Clear everything saved on this computer", and `settings-close`.

**About & safety screen** `screen-about`, sections with these ids: `how` "How it works" (the three steps in plain words); `checks` "What it finds" (every catalog label with its default treatment); `not-checked` "What it doesn't check" (`notices.notChecked` and `notices.noFindingsWarning`); `work` "Using it at work" (the three notice paragraphs, then "What to send your legal or security team" with `notices.workChecklist`); `security` "For security teams" (one HTML file with no server code; the exact CSP and what each part blocks; nothing stored except the four `localStorage` keys; the report's hashes; the restore key's cipher and key derivation); `privacy` "Check it yourself" (how to watch the Network tab, and `privacy-test` "Try to send a test request", which calls `fetch('https://example.com/simple-pii-privacy-check', { mode: 'no-cors', cache: 'no-store' })` and shows the outcome in `privacy-result`: `Warning: the request was not blocked.` if the promise resolves; `Blocked. This page isn't allowed to connect to the internet.` if it rejects and a `securitypolicyviolation` event for `connect-src` arrives within one second of the click; otherwise `The request failed for another reason, so this check couldn't confirm the block.`); `version` (Simple PII 1.0.0, rules 2026.12.1, name list lexicon-2026.12.1, and, when served over `http:` or `https:`, `download-app` "Download this page to use offline", an `<a>` whose `href` is `location.pathname` and with `download="simple-pii.html"`, so the browser saves the served page itself).

**Guided tour** `tour`: the first time a sample is loaded in a browser (not in test mode, after the notice), five steps with `tour-count` (`1 of 5`), `tour-text`, `tour-next` ("Next", "Done" on the last), and `tour-skip` "Skip tour". Texts: 1 (findings panel) "Everything we found is listed here by type. Each type has one rule for how it changes."; 2 (first highlight) "Highlights show what will change. Click one to see why it was flagged."; 3 (`check-open`) "These are the items we weren't sure about. Card and bank details must be decided before you can export."; 4 (`view-clean`) "Switch to Cleaned to see exactly what you'll share."; 5 (`go-export`) "When it looks right, export the cleaned file and keep the report." Finishing or skipping stores `simple-pii:tour:v1`.

**Error and warning messages** (exact; `<size>` is bytes ÷ 1,048,576 with one decimal and " MB"):

| Code | Message |
|---|---|
| SPREADSHEET | Simple PII can't read spreadsheet files yet. In Excel or Google Sheets, save the sheet as CSV (UTF-8), then add the CSV here. |
| DOCUMENT | Simple PII can't read PDFs or documents yet. Copy the text and use Paste text instead. |
| IMAGE | Simple PII only reads text. Images aren't checked for personal information. |
| MEDIA | Simple PII only reads text. Audio and video files aren't checked. |
| ARCHIVE | Simple PII can't open compressed files. Unzip it and add the files inside. |
| BINARY | This file doesn't look like text, so Simple PII can't check it. |
| EMPTY | This file is empty. |
| TOO_LARGE | This file is <size>. Simple PII handles files up to 25 MB. Split it into smaller files and add them one at a time. |
| UNCLOSED_QUOTE | This CSV has a quote mark that never closes (it starts on line <line>). Fix the file, or open it as plain text instead. |
| BAD_JSON | This JSON couldn't be read: <message> (line <line>, column <column>). Fix the file, or open it as plain text instead. |
| NOT_UTF8 (warning) | This file isn't UTF-8, so a few characters may look wrong. The cleaned file is saved as UTF-8. |
| RAGGED_ROW (warning) | Some rows have a different number of columns than the first row (first at row <row>). They are kept as they are. |
| TEXT_AFTER_QUOTE (warning) | Row <row> has text after a closing quote mark. It was read as part of the same value. |
| large file (progress note) | This is a large file. Checking it may take a minute. |

### Control Surface `window.__pii`

Defined by `src/main.js` for tests and for curious users. Everything it returns comes from the same state the UI shows. `id` arguments default to the active file.

- `ready` (true once the app has started), `version` (`"1.0.0"`), `rulesVersion` (`"2026.12.2"`), `lastViolation`, `lastCopied`.
- `reset()`: removes every file, the placeholder session, decisions, the ignored set, terms, and column modes; resets treatments to the saved or default ones; restarts file ids; returns to the Add step. Saved settings are untouched.
- `loadText(name, text)` (async): loads the UTF-8 bytes of `text` as if a file called `name` were added, waits for the scan, and resolves `{ id, kind, rows, columns }` (rows and columns as in the file bar; null where they do not apply) or `{ error }`. `loadSample(key)` does the same for `tickets`, `customers`, `email`, or `chats`.
- `datasets()` → `[{ id, name, kind, rows, columns }]`; `active()`; `select(id)`.
- `summary(id)` → the `summarize` fields plus `byType` (`{ TYPE: count }`) and `nonEnglish`.
- `detections(id)` → `[{ id, type, value, confidence, method, status, row, col, start, end, placeholder }]`.
- `columns(id)` → `[{ index, name, mode, auto }]` (auto = the automatic mode).
- `treatments()`; `setTreatment(type, treatment)` → false when not allowed; `setColumnMode(indexOrPath, mode, id)`.
- `decide(detectionId, 'apply' | 'ignore', id)`; `ignoreEverywhere(detectionId, id)`.
- `addTerm(text, type = 'TERM')`, `removeTerm(text)`, `terms()`.
- `output(id)` → the cleaned text; `canExport(id)` → `{ ok, mustDecide }`.
- `exportCleaned(id)` (async) → `{ name, text }`, or rejects with an error whose `code` is `EXPORT_BLOCKED` while blocked. The Download button goes through the same function.
- `report(id)` (async) → the report object as the JSON report would contain it.
- `placeholders()` → `[[placeholder, original], ...]` in issue order; `restore(text)` → `restoreText` with the tab's map.

### Reference Values

`fixtures/reference-values.json` holds every expected result; these are excerpts (offsets are in the fixture).

| Input | Result |
|---|---|
| `Card 4111 1111 1111 1111 exp 08/27 cvv 123` | CARD_NUMBER `4111 1111 1111 1111` high; CARD_EXPIRY `08/27` high; CARD_CVV `123` high |
| `Order 4000123456789010 is late` | nothing (fails Luhn, no card cue) |
| `card number 4111 1111 1111 1112 failed` | CARD_NUMBER low (near miss: must be decided) |
| `IBAN DE89370400440532013000 ATTN FINANCE` | IBAN `DE89370400440532013000` high (trimmed to the country length) |
| `Invalid SSNs: 000-12-3456, 666-12-3456, 912-34-5678, 123-45-6789-1` | nothing |
| `my password is Summer2024! please reset` / `my password is incorrect` | SECRET `Summer2024!` high / nothing |
| `Ship to 1428 Elm Street, Springfield, IL 62704 by Friday` | ADDRESS `1428 Elm Street, Springfield, IL 62704` high |
| `Hi Jane, thanks for reaching out.` | NAME `Jane` high |
| `Hello, Xochitl Ramirez here.` | NAME `Xochitl Ramirez` medium |
| `Will you refund me?` / `I asked Will about it.` | nothing / NAME `Will` low |
| `The office in San Francisco and New York` | nothing |
| `Cheers,\n\n- Wei Chen` | NAME `Wei Chen` medium |
| Known names `Jane Doe`, `Will Hunter`: `The hunter said Hunter would call. Ask Will.` | NAME `Hunter` medium; NAME `Will` medium |
| Mask DOB `March 12, 1985` / IBAN `GB82 WEST 1234 5698 7654 32` | `*** **, 1985` / `**** **** **** **** **54 32` |
| Placeholders with `[NAME_2]` reserved: NAME `Jane Doe`, NAME `jane  doe`, NAME `Bob`, PHONE `(312) 555-0148`, PHONE `+1 312 555 0148` | `[NAME_1]`, `[NAME_1]`, `[NAME_3]`, `[PHONE_1]`, `[PHONE_1]` |

Samples with default treatments, each loaded alone into a fresh tab:

| Sample | Shape | Findings by type | Summary |
|---|---|---|---|
| tickets (`support-tickets.csv`) | 24 rows · 11 columns; Requester and Agent NAME, Requester Email EMAIL, Phone PHONE, the rest TEXT | SECRET 3, GIFT_CARD 1, CARD_NUMBER 2, CARD_CVV 1, PIN 1, IBAN 1, BANK_ACCOUNT 1, SSN 1, NINO 1, CARD_EXPIRY 1, BANK_CODE 1, EMAIL 26, PHONE 11, ADDRESS 3, DOB 1, IP 2, NAME 62 | 119 found, 116 changed, 2 left for review (NAME `Dallas` row 2, NAME `Austin` row 14), 1 must decide (CARD_NUMBER `4111 1111 1111 1112` row 13) |
| customers (`customer-list.csv`) | 12 rows · 14 columns; customer_id ID, first_name and last_name NAME, email EMAIL, phone PHONE, street ADDRESS, zip POSTCODE, date_of_birth DOB, the rest TEXT | CARD_NUMBER 1, BANK_ACCOUNT 1, EMAIL 12, PHONE 13, ADDRESS 12, POSTCODE 12, DOB 13, IP 1, NAME 25, ID 12 | 102 found, 102 changed |
| email (`email-thread.txt`) | 1,076 characters | CARD_NUMBER 1, BANK_ACCOUNT 1, CARD_EXPIRY 1, BANK_CODE 1, EMAIL 4, PHONE 3, ADDRESS 1, NAME 7 | 19 found, 19 changed |
| chats (`chat-transcripts.jsonl`) | 5 records · 8 fields; customer.name and agent NAME, customer.email EMAIL, customer.ip IP | SECRET 1, GIFT_CARD 1, CARD_NUMBER 1, CARD_CVV 1, CARD_EXPIRY 1, EMAIL 6, PHONE 1, ADDRESS 2, IP 5, NAME 18 | 37 found, 36 changed, 1 left for review (NAME `Jack`, record 3) |

Tickets, cleaned Description of row 1: `Hi, I was charged twice for order 100245. My card is **** **** **** 1111, exp [CARD EXPIRY REMOVED], CVV [CVV REMOVED]. Please refund one of the charges. Thanks, [NAME_2]`. The tickets session issues 73 placeholders (the first are `[NAME_1]` Maria Gonzalez, `[EMAIL_1]` maria.gonzalez@example.com, `[PHONE_1]` (312) 555-0148, `[NAME_2]` Maria), and the cleaned file contains 102 placeholders, all of which restore. After applying the near miss and marking Dallas and Austin not sensitive: 117 changed, 2 kept by you, export allowed. Setting the Agent column to Skip leaves 95 findings (NAME 38). Adding the term `SPRING25` (TERM) gives one finding in row 22, and `jdoe84` (ID) one in row 4. The email thread repeated 600 times (645,600 characters) has 11,400 findings. A 24,000-row file made of 1,000 copies of the 24 ticket rows has 119,000 findings: 2,000 left for review and 1,000 that must be decided.

## Edge Cases

| # | Situation | Behavior |
|---|---|---|
| EC-1 | Unsupported file (spreadsheet, document, image, media, archive, binary) | Refused with the exact message and a next step; never listed as a file and never reported as "nothing found" |
| EC-2 | Empty file, or only whitespace | `This file is empty.` |
| EC-3 | File over 25 MB | Refused before reading, with its size; files of 5 MB or more show the large-file note during the scan |
| EC-4 | CSV with an unclosed quote, or invalid JSON | Error with line (and column) and an "Open as plain text" button that loads the same bytes as text |
| EC-5 | Not UTF-8 | Read as windows-1252 with a warning; the cleaned file is UTF-8; a byte order mark is kept when the input had one |
| EC-6 | Ragged CSV rows or text after a closing quote | Warning with the first row number; rows keep their own field counts in the export |
| EC-7 | Header row guessed wrong | The person toggles "First row is a header"; the file is rescanned |
| EC-8 | Delimiter guessed wrong | The person picks the delimiter; the file is reparsed and rescanned |
| EC-9 | A header that lies (`notes` full of emails) | Columns without a type are still scanned as text, so values are found anyway; a header can never hide values |
| EC-10 | A column holding mostly emails with one odd value | Value-only classification needs 80% coverage; otherwise the column is scanned as text |
| EC-11 | Long number that looks like a card but fails Luhn | Not flagged unless "card", "visa", or similar comes right before it; then it is a low-confidence card that must be decided |
| EC-12 | Gift card number that is also Luhn-valid | GIFT_CARD wins over CARD_NUMBER (catalog priority) |
| EC-13 | The same value in different forms (`JANE@EXAMPLE.COM`, `jane@example.com`; `+1 312 555 0148`, `(312) 555-0148`) | Same placeholder (normalization) |
| EC-14 | Input already contains text like `[NAME_1]` | That number is never issued in this tab, so restoring cannot corrupt it |
| EC-15 | Empty and placeholder cells (`n/a`, `-`, `unknown`) | Never findings, never changed |
| EC-16 | Leading zeros, dates, and long numbers | Values are text from start to finish; `02108` stays `02108`; a 20-digit JSON number keeps every digit |
| EC-17 | Restored value contains a comma or quotes inside a CSV or JSON file | Restore works per cell or per string literal, so the file stays valid |
| EC-18 | Text in another language | Language warning on Review, Export, and in the report; scanning still runs |
| EC-19 | Names in lowercase or all caps in free text | Not found unless the same name is in a name column of the file (stated in what is not checked) |
| EC-20 | A name that is also a word ("Will", "May", "Mark") | Ignored at the start of a sentence; low confidence mid-sentence; found with confidence after a cue ("spoke with Mark") or as a known name |
| EC-21 | Place names that contain first names ("San Antonio", "St Louis") | A first name right after San, Fort, St, New, and similar words is not a name |
| EC-22 | Very long cell (1 MB) or text (25 MB) | Linear-time patterns; text is scanned in chunks with overlap so findings at chunk edges are not lost |
| EC-23 | Cancel during a scan | Stops after the current slice; nothing from that file is kept |
| EC-24 | Two files in one tab | Same values share placeholders across both; findings, decisions, and column modes are per file; terms and "not sensitive anywhere" apply to all |
| EC-25 | A file removed from the list | Its placeholders stay in the tab so earlier AI replies can still be restored |
| EC-26 | Restore text containing placeholders from another session | Reported as not found; nothing is guessed |
| EC-27 | Wrong passphrase or wrong file for a restore key | Clear message; nothing changes |
| EC-28 | Page opened from disk (`file://`) | Works the same; the "Download this page" link is hidden |
| EC-29 | Clipboard API unavailable | Falls back to `execCommand('copy')`; the toast still confirms |
| EC-30 | Reload or closing the tab | All data and placeholders are gone; only settings remain |

## Non-Functional Requirements

- **NFR-1 Locality.** No network requests after load; the CSP blocks them even if code tried. Verified by Playwright request logs and by a deliberate blocked fetch.
- **NFR-2 No persistence of data.** Only the four `localStorage` keys; none ever contains a detected value or a custom term (except in a rules file the person exports on purpose).
- **NFR-3 Performance.** The sample files scan in under 1 second. A 24,000-row, 4.7 MB CSV scans in under 60 seconds in the test container (about 5 seconds on a typical laptop). No single task blocks the page for more than 200 ms during a scan; a click during a scan gets a response within 1 second.
- **NFR-4 Size.** `dist/index.html` is under 1.5 MB.
- **NFR-5 Determinism.** The same file and choices always give the same findings, numbers, placeholders, and output; only the report time, hashes of different content, and restore-key salt and IV differ.
- **NFR-6 Fidelity.** Values without an applied finding are unchanged; row order, column order, delimiter, line endings, trailing newline, and byte order mark are kept; JSON keeps every unchanged byte.
- **NFR-7 Security.** Restore keys use PBKDF2-SHA-256 with 600,000 iterations and AES-256-GCM through WebCrypto; passphrases of at least 12 characters; restricted values never enter a key, a report, or storage.
- **NFR-8 Accessibility.** Every control is reachable by keyboard and has an accessible name; dialogs trap focus and have labels; highlights are focusable with labels; text contrast is at least 4.5:1 and body text at least 7:1 in both themes; color is never the only signal (labels and patterns accompany it).
- **NFR-9 Browsers.** Current Chrome, Edge, Firefox, and Safari. Tests run in Chromium.
- **NFR-10 Honesty in copy.** No screen says data is "safe" or "anonymized"; copy says "cleaned" and states what is not checked.
- **NFR-11 Maintainability.** Detection patterns, lists, and notice texts live in `rules-v1.json`; engine modules are pure and tested in Node against `reference-values.json`.

## Dependencies & Integrations

- **Runtime:** none. The page uses only browser APIs (DOM, `File`, `Blob`, `TextDecoder`, `TextEncoder`, `crypto.subtle`, `crypto.getRandomValues`, `navigator.clipboard`, `localStorage`).
- **Build and test:** Node.js 22; `esbuild` 0.28.2 (exact); `@playwright/test` 1.56.1 (exact), which installs its own Chromium.
- **Integrations:** none. No AI vendor, cloud storage, identity provider, analytics, or update check.
- **Data sources (shipped, public domain or permissive):** US Social Security Administration baby names and US Census Bureau surnames (public domain); SCOWL common English words (permissive notice in `fixtures/README.md`).

**Prerequisites**

- Tools: Node.js 22 (build, local server, tests) — needed by all; Chromium (headless browser installed by @playwright/test 1.56.1) — needed by all.
- Environment: `PORT` (config) — port for the local server, default 4111 — used by all. No secrets.

## Milestones & Timeline

No calendar dates; sequence and exit criteria are the contract. Each phase ends with a demonstrable result.

1. **Foundation:** INFRA-E1 (scaffold, single-file build, CSP, shell), CORE-E1 (reading files and CSV), CORE-E2 (JSON), CORE-E3 (rules and pattern detectors), CORE-E4 (names), CORE-E5 (columns and scanning), CORE-E6 (treatments, placeholders, restore, report).
2. **Review experience:** UI-E1 (Add step, notice, samples, errors), UI-E2 (findings panel and table), UI-E3 (document view and details), UI-E4 (Check these, terms, export gate).
3. **Export and restore:** UI-E5 (export and reports), UI-E6 (restore screen), AUTH-E1 (encrypted restore key).
4. **Polish:** UI-E7 (remembered choices and team rules), UI-E8 (About & safety, privacy check, tour).
5. **Hardening:** INT-E1 (large files, progress, cancel), INT-E2 (end-to-end, accessibility, README).

## Risks & Mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | A person trusts the output and shares something that was missed | High | Highlights with reasons, Check these, export gate for card and bank details, "what isn't checked" on Review, Export, About, and every report, and the work-use notice |
| R2 | Name rules miss names or flag ordinary words | Medium | Cues, sign-offs, titles, known names from the same file, an ambiguous-word list, place-name guard, low-confidence review, terms for anything missed; behavior fixed by reference vectors |
| R3 | A hidden network call undermines the trust claim | High | CSP `connect-src 'none'` and friends, request-log tests, a visible privacy check, no dependencies at runtime |
| R4 | Restore keys become a re-identification risk | Medium | Optional, encrypted with a passphrase (no recovery), restricted values never included, clear warning on restore |
| R5 | Big files freeze the page | Medium | Sliced scanning with yields, progress and cancel, paging and text truncation in the preview, 25 MB limit |
| R6 | Drift between the spec and the build | High | Patterns and lists ship as data; reference values generated by a reference implementation; tests compare against them |
| R7 | Restored values break the file format | Medium | Structure-aware restore for CSV and JSON |
| R8 | Card numbers kept in memory longer than needed | Low | Data lives only in the tab; restricted types have no placeholders; nothing is stored |
| R9 | Users read "nothing found" as "nothing there" | High | Fixed warning wherever there are no findings, and in every report |
| R10 | The page is used at work without approval | Medium | First-visit notice that must be acknowledged, reminder on Export, checklist of what to send legal or security, notice in every report |

## Open Questions

None outstanding. Decisions made in this revision:

| Decision | Resolution |
|---|---|
| Architecture | One self-contained HTML page, vanilla JS bundled by esbuild, served locally or opened from disk; replaces the earlier Tauri and Rust plan, which the build pipeline's container cannot compile and its reviewer cannot screenshot |
| Name detection | Deterministic rules plus a public-domain name list and known names from the file's own columns; no bundled ML model in v1 |
| Storage | No projects, vault, or retention machinery: nothing is stored, so there is nothing to clean up |
| Reversibility | Placeholders in the tab, plus an optional encrypted restore key |
| Clipboard | Copying cleaned text is allowed (it is the handoff to AI tools) and goes through the export gate |
| Government IDs | US SSN and UK National Insurance numbers are detected (remove by default); other ID types are listed as not checked |
| Files | CSV, TSV, JSON, JSON Lines, text, up to 25 MB; spreadsheets refused with "save as CSV" guidance |
| Work-use notice | First-visit notice, Export reminder, About section with checklist, and every report |

**Deferred to v2:** Excel import, more languages, an optional local name-recognition model, passport, driver's license, and other national ID numbers, organization names, PDF and OCR input, multi-file export as one zip.

## Glossary & Domain Terms

| Term | Meaning |
|---|---|
| PII | Personally identifiable information: data that identifies a person alone or combined with other data |
| Finding (detection) | One value the rules flagged, with a type, a location, a confidence, and the rule that found it |
| Type | One of the 21 catalog kinds of information, such as Email address or Card number |
| Treatment | What happens to a type's findings on export: placeholder, mask, remove, or keep |
| Placeholder | A numbered token such as `[NAME_1]` that stands for one value everywhere in the tab and can be swapped back |
| Mask | Partial replacement that keeps a small, useful part (last four digits, ZIP region, birth year, initials) |
| Restricted type | Card, CVV, PIN, gift card, IBAN, bank account, SSN, NI number, and secrets: mask or remove only, never a placeholder, and uncertain ones must be decided |
| Confidence | High, Medium, or Low from the rules, or "Your term" for terms the person added |
| Check these | The list of low-confidence findings for the person to decide on |
| Column mode | How a column or JSON field is handled: a type, scanned as text, or skipped |
| Known names | Values from the file's name columns, used to find the same names in its free text |
| Term | A word or phrase the person adds that is always treated as a chosen type |
| Session | Everything held in the browser tab; gone when the tab closes |
| Restore key | An encrypted file of the session's placeholders, unlocked with a passphrase |
| Report | The JSON or Markdown summary of an export, without any personal value |
| CSP | Content Security Policy: rules in the page that tell the browser what it may load or connect to |
| Test mode | `?test=1`: no notice or tour, and a fixed report time from `?now=` |

## Enhancement Round 1: UI flow, feedback and large files

Added 2026-12-10 after an independent UI audit of the finished build (33 findings, U-01 to U-33). The first build's engine and outputs are kept. This round changes how a first-time operations user moves through the page. Where this section and an earlier section disagree about a label, a layout or a button's behaviour, this section wins. Everything else in this document still holds: one offline page, the strict Content Security Policy, no network requests, no personal values at rest, the shipped `fixtures/` folder unchanged, and cleaned output and reports byte-identical to the first build's for the same input and settings.

| ID | Requirement | Phase | Audit |
|---|---|---|---|
| ER1-1 | Scanning never blocks the page for more than a frame or two: every scan stage yields within 16 ms of work on the main thread (no Web Worker, CSP unchanged), a 6 MB CSV finishes in under 60 seconds, progress shows within 1 second, Cancel always works. | CORE-E7 | U-01 |
| ER1-2 | One obvious path to the cleaned file: a working primary `Next: Export` button on Review, Download and Copy at the top of Export with the summary collapsed, and the reason beside every disabled control. | UI-E9 | U-02, U-03, U-12 |
| ER1-3 | Check these tells the truth: items that must be decided are separate from optional ones, one must-decide number is used everywhere, the finished panel offers the download, focus stays in the panel, and the shortcuts are shown. | UI-E10 | U-04, U-05, U-28, U-30, U-31 |
| ER1-4 | A readable Review table: full width, two-line rows, sticky header and first column, panels above the table with no inner scrolling, a text type tag on every highlight (display only, never in any output), and a visibly skipped column. | UI-E11 | U-08, U-20, U-21, U-22, U-24, U-32 |
| ER1-5 | Feedback and undo: confirmation before clearing saved data, Undo toasts for removed files, treatment changes and skipped columns, match counts on custom terms, Mark as personal prefilled and added only on Add, a leave warning while a file is loaded. | UI-E12 | U-07, U-09, U-10, U-11, U-16, U-17, U-19 |
| ER1-6 | Wayfinding: Restore explains itself and will not run with nothing to restore from, the active file is named on Review and Export, load errors appear under the drop zone in plain words, file pickers are styled, and rules export is off until there is something to export. | UI-E13 | U-06, U-13, U-15, U-18, U-29, U-33 |
| ER1-7 | Plain language, labelled header icons with 4.5:1 contrast in both themes, and tour cards anchored to the controls they describe. | UI-E14 | U-14, U-23, U-25, U-26, U-27 |
| ER1-8 | Round check: sample to cleaned file in four clicks with no scrolling, all samples end to end, outputs unchanged, zero network requests, both themes, README updated. | INT-E3 | all |

Rules for every phase in this round:

- The exact labels, `data-testid` names and messages are the ones in the phase's Exit Criteria in `roadmap.md`. A `data-testid` named there that does not exist yet is added; existing ones keep their names.
- Light and dark themes are both in scope for every change, at 900, 1280 and 1440 pixels wide.
- A spec from the first build that asserts a label, count or layout this round replaces is updated in the same phase. No spec is deleted or skipped to make the suite pass, and no assertion about detection, cleaned output, reports, restore, storage or network requests is weakened.
- New icons are inline SVG. No new dependency, font or external file.
- Test mode (`?test=1`) keeps hiding the first-visit notice and tour, and the leave warning is off in test mode unless the URL also has `unload=1`.
## Rules Update 2026.12.2

Made 2026-12-10 by the owner, from the independent review's leak test (558 planted values in five synthetic files): rules 2026.12.1 caught 512, rules 2026.12.2 catch 548. Of the ten left: two Luhn-invalid card numbers wait for a decision and block export; one email used as a JSON field name is CORE-E10's; four names in lowercase or capitals and one uncommon name with no cue are listed under "What it doesn't check"; and two are found but were counted as missed because the same value also appears, correctly unchanged, as a decoy. The fixtures, the engine changes and their tests ship together, and every earlier reference case still passes unchanged.

| Gap in 2026.12.1 | Change in 2026.12.2 |
|---|---|
| A date of birth a few words after its cue ("Your DOB on file is 1/18/1960") was missed | `dob` allows up to four words on the same line between the cue and the date |
| A US phone number broken by a line break or a trailing hyphen ("410-469-↵2930", "983-833- 8916") was missed | `phone-us` separators also accept a line break with an optional hyphen or dot on either side, or a hyphen or dot followed by spaces |
| Email addresses written as "name [at] example [dot] com" or "name at example dot com" were missed | Patterns `email-obfuscated-bracket` (`high`) and `email-obfuscated-words` (`medium`; needs a common ending, and not after words such as "me", "look", or "meet") |
| Links to a person's profile or blog were missed | New type URL "Personal web link" (placeholder `[URL_n]`; mask keeps only the site). Patterns `url-profile` (`high`: profile paths such as /u/, /in/, /@name, and handles on GitHub, GitLab, X, Instagram, Facebook, TikTok, Medium, Threads, Bluesky) and `url-person` (`medium`, validator `personalUrl`). URL columns from headers such as Homepage, Website, LinkedIn, Blog |
| Accented names were cut at the accent ("Zoë" read as "Zo"), and names split by a tab were not joined | Tokens use any letter, keys fold accents for the lexicon, and a tab joins name parts. NAME columns accept accented values |
| "Thanks Hope!" without a comma found no name | Cue group `thanks` ("thanks", "thank you", "many thanks", "thx" followed by a space), method `names:signoff`, accepted only when the next word is a lexicon first name or a known name part, `high` |
| City names that are also given names were found as person names (London in a City column) | Columns and JSON fields whose header holds a word from `columns.placeHeaders` (city, town, country, state, region, location, and others) are scanned without person-name detection. 18 more place names join `ambiguous` |
| A 15-digit reference number column was read as phone numbers | A bare run of digits is a phone value only with 10 digits, or 11 starting with 1 or 0. A card value must also pass Luhn |

`classify` adds `place: true|false` to each column. `notices.notChecked` gains one line about links and disguised emails that are still not found. Email addresses used as JSON field names are covered by CORE-E10.
## Cleanup Round 2: findings from the independent review

Added 2026-12-10 from the independent review of the finished build (`R-01` to `R-16`). The detection gaps it found (`R-05`, `R-07`, `R-11`) were closed in the fixtures by rules 2026.12.2 (see Rules Update 2026.12.2). This round fixes the rest in the engine and the page. Everything in Enhancement Round 1's rules for every phase still holds.

| ID | Requirement | Phase | Review |
|---|---|---|---|
| CR2-1 | Files up to 25 MB scan to completion (no spread of row arrays into a call); a failed scan says so in plain words and the page recovers; Cancel then rescan works on a large file. | CORE-E8 | R-01 |
| CR2-2 | A placeholder already present in the input is never issued again, so Restore never puts another person's value into it; Restore gives back each occurrence's original letter case, in the tab and through a restore key. | CORE-E9 | R-02, R-12 |
| CR2-3 | A JSON field name holding a detection is cleaned in the output and restored; field names holding personal values are redacted in the reports and kept out of saved choices and the rules file; `__pii.output()` applies the export gate; the API accepts a dataset id. | CORE-E10 | R-03, R-04, R-06, R-14, R-07 (email as a field name) |
| CR2-4 | Restore is byte-identical: byte order marks, JSON escapes and JSON number types survive. | CORE-E11 | R-09, R-10 |
| CR2-5 | Columns that share a name are labelled apart; header-only files load as empty; non-text bytes are refused whatever the extension; restore keys are validated before key derivation; the build check no longer rewrites `dist/`. | CORE-E12 | R-08, R-13, R-15, R-16 |
| CR2-6 | Round check: a seeded leak test across every kind of file finds no planted value of a covered type in any output, report, storage or rules file, changes no decoy, and restores every file byte for byte. | INT-E4 | all |
## Redesign Round 3: one screen, the data first

Added 2026-12-15 after three independent audits of the build that finished Cleanup Round 2: a first-time operations user, an expert heuristic and accessibility review, and a functional test of every workflow (`audits/` beside this file in the hand-off folder). The engine works and its outputs are correct, but the page buries them: at 1440 × 900 the data starts about 1,300 px down, 28 native dropdowns come before the first decision, the free-text column sits off-screen, Export shows warnings instead of the result, and the screens contradict each other on counts. The functional test also found four defects that can put a real value where it should not be (`F-01`, `F-02`, `F-04`, `F-08`).

This round fixes those defects first, then rebuilds the page around one idea: **the person's data is the screen, and every control orbits it.** The reference design is in `design/`: `design/ref/*.html` are static, self-contained pages of each screen and `design/ref/*.png` their screenshots. Where this section and an earlier section of this document disagree about the look, a layout, a label or a screen's structure, this section wins; where a label in `design/ref/` differs from this section or a phase's Exit Criteria, the text here wins. Everything else still holds: one offline page, no network requests, no personal values at rest, the shipped `fixtures/` folder unchanged, and cleaned output and reports byte-identical to Cleanup Round 2's for the same input and settings. Placeholder issuance and numbering do not change. Giving one person one placeholder (a first name alone linked to the full name in the same record) would change the pinned reference values, so it waits for an owner fixtures update and is not in this round.

### What changes, in one view

| Today | After this round |
|---|---|
| A blocking legal modal on first visit, then a five-step tour | An inline "Before you start" card on the start screen until "I understand"; no tour |
| An empty "Your files" sidebar | A file switcher in the action bar once a file is loaded |
| Three steps (Add data, Review, Export) | Two views: Start, then one workspace. Download lives in the action bar |
| 17 treatment dropdowns and an 11-row column panel above the data | A left rail: one line per type, a segmented choice on the open row, columns behind "Column settings" |
| A Check these drawer that shows the value alone | A "needs you" card above the data with the sentence around the value |
| The table at 1,300 px down, cut off at Subject | The table under the action bar, the columns with findings first, free text given room |
| Export: disclaimers, a stats table, no preview | Download from the workspace, then a "Saved" panel with three short checks and the restore key |
| Restore: two primaries, a contradictory source line | Two live panes, one named source, unrecognised placeholders called out |
| System font, native controls, 8 control heights | IBM Plex Sans and Plex Mono, one button system, two control heights |

### Visual system

**Type.** IBM Plex Sans for everything, IBM Plex Mono for placeholders, masked values and code. The five WOFF2 files in `design/fonts/` (Sans 400, 500, 600; Mono 400, 500; SIL Open Font License, `design/fonts/OFL.txt`) are copied to `src/fonts/` and inlined by `scripts/build.mjs` as `data:font/woff2;base64,…` `@font-face` sources, with fallbacks `system-ui, "Segoe UI", sans-serif` and `ui-monospace, Consolas, monospace`. The Content Security Policy is unchanged: it already allows `font-src data:`. Scale: 44 px / 600 start headline, 34 px / 600 page titles, 18 px / 600 section titles, 15 px / 400 body (line height 1.5), 14 px secondary, 13 px captions. No all-caps labels.

**Tokens** on `:root[data-theme="light"]` and `:root[data-theme="dark"]`. They replace the Web UI section's table:

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#F3F4F1` | `#101319` | page background |
| `--surface` | `#FFFFFF` | `#171B23` | cards, bars, table |
| `--raised` | `#F7F8F6` | `#1C212B` | table header, pressed segments |
| `--ink` | `#172033` | `#E9ECF1` | text, primary button fill |
| `--ink-2` | `#4B5567` | `#B4BCC9` | secondary text |
| `--muted` | `#5F6675` | `#9AA3B2` | captions |
| `--line` | `#D9DCE1` | `#2A303C` | dividers and card edges only |
| `--edge` | `#808894` | `#6B7486` | the edge of every control |
| `--mark` | `#FFE36E` | `#5C4B0E` | a found value in the Original view; its text is `--ink` in light and `#FFE89A` in dark |
| `--tok-bg` / `--tok` | `#E4EAFF` / `#233A8B` | `#1F2B55` / `#C3CEFF` | placeholder and masked-value chips |
| `--safe` | `#17734F` | `#5ED39E` | ready states |
| `--attn` / `--attn-bg` | `#B4361A` / `#FDF1EC` | `#FF8A65` / `#2A1A14` | anything that needs the person |

These pairs reach 4.5:1 in both themes: `--ink`, `--ink-2` and `--muted` on `--paper`, `--surface` and `--raised`; `--tok` on `--tok-bg`; `--attn` on `--attn-bg` and `--surface`; `--safe` on `--surface` and `--paper`; mark text on `--mark`. `--edge` reaches 3:1 on `--surface` and `--paper`. A found value is `--mark` and a changed value a `--tok` chip; the type is always in words (the chip text, the rail, or the popover), never colour alone. Catalog colours are no longer used.

**Components.** One button with three looks: primary (`--ink` fill, `--surface` text), secondary (`--surface` fill, `--edge` border), quiet (no fill or border, underline on hover). Two heights: 44 px for actions, 36 px for compact controls; 10 px radius on buttons and cards, 8 px on segments and chips. A segmented control (a `role="group"` of buttons with `aria-pressed`) replaces every select with four options or fewer. Other selects are styled (`appearance: none`, `--edge` border, a drawn chevron); checkboxes keep the native box with `accent-color: var(--ink)`. Focus ring: 2 px `--tok` outline at 2 px offset on everything focusable. Icons are inline stroke SVG at 18 to 20 px: a recognisable gear, and a sun with rays (not a dot). No gradients, no shadows except the pressed segment's 1 px shadow, no animation except a 150 ms fade when the needs-you card changes (none under `prefers-reduced-motion`).

**Breakpoints.** Wide (≥ 1180 px): rail beside the preview. Medium (760 to 1179 px): the rail collapses to `rail-summary`, a full-width button above the preview reading `119 details found, 118 handled` (handled = found − must-decide), which opens the rail as a sheet. Narrow (< 760 px): the header's nav collapses into `nav-menu` (aria-label `Menu`), table rows become cards, and Download moves to a bar fixed to the bottom. Nothing scrolls sideways from 320 px up, except a wide table inside its own box at medium width.

### Screens

**Header** `app-header`: the logo mark (a rounded square with two bars, inline SVG) and `app-name` "Simple PII"; nav `nav-clean` "Clean a file", `nav-restore` "Put values back", `nav-about` "About and safety"; on the right `privacy-badge` (check icon and "Works offline. Nothing leaves this tab.", opens About at the privacy section), `theme-toggle` and `settings-open`. The footer text and `footer-work-link` do not change.

**Start** (`screen-clean` with no file loaded; `add-step` stays its container): `start-headline` "Make a file safe to give to AI.", `start-sub` "Simple PII finds names, emails, card numbers and other personal details and swaps them out, right here in your browser. You check every change before you download.", `dropzone` ("Drop a file here", `choose-file` "Choose a file" primary, `paste-open` "Paste text instead" secondary, "CSV, TSV, JSON, JSON Lines or plain text, up to 25 MB"), "No file handy? Try one of ours:" and the four sample chips (`sample-tickets`, `sample-customers`, `sample-email`, `sample-chats`, each its name and kind), `load-error` under the drop zone (one line per file it could not load), `trust-strip`, and on a first visit `notice-card` ("Before you start", the short notice, `notice-what-link` "What it doesn't check", `notice-ack` "I understand"). At 1180 px and wider `demo-card` "What you get back" sits beside it, showing one sentence before and after. The notice no longer blocks the page; it stays until acknowledged, and a short form of it appears on the Saved panel. The tour is retired; `simple-pii:tour:v1` is no longer read or written.

**Workspace** (`screen-clean` with a file loaded; `review-step` stays its container), top to bottom:

- `action-bar`, sticky under the header: `file-switcher` (file icon, name, `24 rows`, chevron), which opens `file-menu` with each `file-item` (`file-remove`), `add-another` "Add another file", and `file-details` for the active file (kind, encoding, and for CSV and TSV `delimiter-select` and `header-toggle`); `view-switch`, a segmented control with `view-clean` "Cleaned" (the default) and `view-original` "Original", plus `view-split` "Side by side" for text and JSON; on the right `status-line` with either `status-blocked` (`1 item needs you before you download`, `--attn`) and `go-to-decision` "Go to it", or `status-ready` (`Ready. 117 details changed.`, `--safe`), then `copy-clean` "Copy text" and `download-clean` "Download cleaned file" (primary). While blocked, `download-clean` stays in place, disabled, with `aria-describedby` pointing at `status-blocked`.
- `rail` (wide) or `rail-summary` (medium and narrow): `rail-intro` (`We found 119 personal details in 24 rows. Everything below is already handled with safe defaults.`), then `rail-people` "People and contact details": one `rail-type` row (`data-type`) per type with a catalog `prefix` that has findings, in catalog order, with the catalog label, count, and an example chip of its current result; one row open at a time, the open row showing `treatment-seg` with the type's allowed treatments (`aria-pressed` on the current one) and `treatment-note` for the current one. Then `rail-numbers` "Numbers and secrets" with the caption `These are never swapped for placeholders.` and one `rail-chip` (`data-type`) per type without a prefix that has findings, reading `<catalog label> <count>, masked` (or `removed`, `kept`); a chip whose type allows more than one treatment opens a `treatment-seg` with those, and one that allows only one does nothing. Then `rail-tools`: `term-open` "Add a word to always remove" with the hint "Or select any text in your data and choose Remove this.", and for CSV, TSV and JSON `columns-open` "Column settings", which opens `columns-sheet` with the existing column rows.
- `preview`: first `needs-you` (below); then the file notes as lines (`file-warnings`, `language-warning`, `saved-choices-note`, `coverage-note`); then `preview-note` with `filter-changed` "Only rows with personal details", the column line (`Showing the 5 columns with personal details, plus Ticket ID.` and `show-all-columns` "Show all 11 columns"), and, when optional items exist, `optional-note` with the first value underlined and `check-optional` "Check 2 like this"; then the table or document, then the pager (`page-prev`, `page-info`, `page-next`).

**Needs you** `needs-you` (`role="region"`, label "Needs your decision"), shown while anything must be decided, or while the person walks optional items: `needs-you-question` by type group (`Is this a card number?` for card, gift card and expiry; `Is this a bank number?` for IBAN, bank account and routing; `Is this a password or key?`; `Is this an ID number?` for SSN, NI and ID; `Is this a person's name?`; otherwise `Is this personal?`), `needs-you-context` (`Row 13, Description: "My card number 4111 1111 1111 1112 was declined again."`: the location in words and up to 60 characters either side, the value in a `<mark>`), `needs-you-reason` (the plain reason), `needs-you-progress` (`1 of 3`, hidden for one item), `decide-change` labelled with the type's current treatment as a verb (`Swap it`, `Mask it`, `Remove it`) and `decide-keep` "Keep it". Keys while focus is in the card: `c` changes, `k` keeps, Escape returns focus to the preview. After a decision the card shows the next undecided item in the same order, focus moves to its `decide-change`, and `decide-undo` "Undo" reverts that decision; after the last required item the card shows `needs-you-done` (`All decided. Your file is ready.`) with `decide-undo` still available, and focus moves to `download-clean`.

**One count.** "Needs you" counts must-decide items only; "worth a look" counts optional low-confidence items. The status line, `needs-you-progress`, the rail and `__pii.canExport()` use the same numbers, and no screen says an item "still needs your decision" unless it blocks the download.

**Preview.** The table shows the first column and the columns with at least one finding, in file order, and hides the rest behind `show-all-columns`; a free-text column (average value longer than 40 characters) gets at least 30 % of the width. Cells clamp to three lines. In the Cleaned view a changed value is a `--tok` chip (`data-testid="out"`, `data-type`); in the Original view a found value is a `--mark` highlight (`data-testid="hl"`) with the type in its `aria-label`. `grid` (and `doc`) is one Tab stop: Up and Down move between rows, Enter on a row opens `row-detail` (a sheet with every field in full, selectable for "Remove this"); Left and Right move between the `hl` or `out` values in the row, Enter on one opens `det-popover`; Escape returns focus to `grid`. JSON Lines show one record per block, pretty-printed with two spaces; each block parses to the same value as its line of the cleaned output. A chip never wraps away from its value.

**Saved** (`done-panel` in `screen-clean`, shown after `download-clean`): `done-back` "Back to support-tickets.csv", `done-title` `Saved support-tickets-clean.csv`, `done-summary` (`117 personal details were changed and 2 were left as they were.`), `done-check` "Before you paste it" with three items (skim the free-text columns; what it doesn't look for, with `done-skips-link` "See everything it skips"; the work reminder, with "What to ask your team"), `done-key` "Want the real names back in the AI's answer?" (`This tab remembers what [NAME_1] stands for, and 69 more, until you close it.`), `save-key-open` "Save a restore key" (primary) and `done-restore` "Put values back now", and `download-report-md` "Download report" with `download-report-json` "JSON" beside it and the line "It lists what changed, never the values themselves." The full "What it doesn't check" list appears only on About; elsewhere links point to it.

**Put values back** (`screen-restore`): `restore-heading` "Put real values back", the one-line explainer, `restore-source` (`Using 70 placeholders from support-tickets.csv, cleaned in this tab at 10:42.`), `restore-source-select` when the tab has more than one source, `restore-key-link` "Use a saved restore key instead" (opens `key-unlock-dialog` with `key-file`, `key-pass`, `key-unlock`, `key-status`, and `key-use` "Use this key"), then two panes: `restore-input` "The AI's answer" and `restore-output` "With real values", updated as the person types, with `restore-stats` (`6 filled, 1 not recognised`), `restore-unknown`, `restore-normalized`, `restore-mismatch`, `restore-collision`, `restore-copy` "Copy" (primary) and the warning `This text holds real personal details again. Handle it like the original.` Under the panes `restore-pick` "Restore a file", disabled with its reason until a source exists, and its own `restore-file-status`.

### Rules for every phase in this round

- Exact labels and `data-testid` names are the ones in this section and in the phase's Exit Criteria. Test ids not mentioned as removed keep their names and meaning.
- Every change holds in light and dark, at 390, 1024, 1280 and 1440 px wide. `design/ref/` is the target look; a phase that builds a screen compares its own screenshot with the reference in its review, and `INT-E5` saves the full set.
- A spec from an earlier round that asserts a label, layout, step, drawer or default this round replaces is rewritten in the same phase to assert the new one. No spec is deleted or skipped to make the suite pass, and no assertion about detection, cleaned output, reports, restore, storage or network requests is weakened.
- New icons are inline SVG. The only new asset files are the five fonts and their licence. No new dependency.
- Dates in file names come from the page's clock (`now` in test mode). No new `localStorage` key is added.
- Test mode (`?test=1`) hides `notice-card`.

| ID | Requirement | Phase | Audit |
|---|---|---|---|
| RD3-1 | Restore engine: only placeholders that appear in an output enter a source; replies are matched when the AI rewrote a placeholder, and flagged when they seem to come from another file. File restore stays exact. | CORE-E13 | F-08, first-time 5 |
| RD3-2 | Restore sources: one per cleaned file that survives removing the file, plus unlocked keys, each labelled; never switched silently; collisions flagged. | CORE-E14 | F-02, F-04, first-time 1 |
| RD3-3 | The language note looks only at free text. | CORE-E15 | first-time 6 |
| RD3-4 | Every action after loading a 6 MB file answers within a second or shows progress with Cancel. | CORE-E16 | F-03, F-16 |
| RD3-5 | Fonts and tokens. | UI-E15 | VS-1, A-3 |
| RD3-6 | One button system, segmented controls, icons and the responsive header. | UI-E16 | VS-1 to VS-5, A-4, R-1 |
| RD3-7 | The start screen, the inline notice, the tour retired. | UI-E17 | IA-4, IA-7, first-time 1, 2 |
| RD3-8 | The steps, the Export step and go-export retired; Download in the action bar; the Saved panel's structure. | UI-E18 | IA-5, F-11 |
| RD3-9 | The workspace layout: file switcher, view switch, status, rail placement, Cleaned by default, data above the fold. | UI-E19 | IA-1, IA-7 |
| RD3-10 | The findings rail. | UI-E20 | VS-3, C-1, C-5 |
| RD3-11 | Decisions in context, one count, a safe keyboard path, Undo for the last change only. | UI-E21 | IA-3, F-01, F-05, F-12, C-3, C-4 |
| RD3-12 | The table preview: columns with findings first, room for free text, row detail, one Tab stop. | UI-E22 | IA-2, A-2, F-14 |
| RD3-13 | The document views: the JSON view equal to the download, readable JSON Lines. | UI-E23 | F-07, R-2 |
| RD3-14 | The Saved panel's content and the restore key promoted. | UI-E24 | C-6, first-time 2, 3 |
| RD3-15 | Put values back: two panes, named source, the key behind a button, honest results. | UI-E25 | IA-6, F-09, F-13 |
| RD3-16 | Settings and dialogs: remember that persists, team rules any time, focus trapped and returned, refused files named, an empty paste box. | UI-E26 | A-1, C-2, F-06, F-10, F-15, first-time 8 |
| RD3-17 | The phone layout and the About page. | UI-E27 | R-1, R-2 |
| RD3-18 | Round check against the references. | INT-E5 | all |
## Polish Round 4: one home, one meaning per colour, find what you click

Added 2026-12-17 after the owner used the Round 3 build and after a screen-by-screen check of it in light and dark at 1440, 1280 and 390 px, then proofread against the code. Round 3 delivered the layout, but six things still make it feel unfinished:

1. **No way home.** The logo does nothing. The start screen can only be reached through the file menu's "Add another file", and "Clean a file" shows the workspace, so there is no obvious way to add a second file.
2. **The settings gear is a lumpy blob, and the theme has its own icon.** The settings dialog's team-rules controls are out of line.
3. **Yellow means three different things.** In the Original view every found value is yellow. In the Cleaned view only undecided values are. On Put values back, restored values are yellow. After "Not sensitive", the value loses its colour but keeps a type tag, while the other found values in the Original view stay yellow, so the page seems to keep asking for attention.
4. **Clicking a type in the rail does not show where it is.** A row opens its treatment control and nothing else. A removed type cannot be clicked at all.
5. **The table is hard to read.** Free text is set in the code font. Placeholder chips break in the middle (`[NAME_1` / `]`). Headers break mid-word (`custome` / `r_id`). The Original view puts a type tag inside every value, so values wrap.
6. **Leftovers.** A visible "Skip to table" button, a "What Simple PII doesn't check" disclosure above the data, a tiny checkbox filter, an Undo in the needs-you card that undoes other actions, toasts that cover buttons, two copies of the restore warning, a broken source line on Put values back, and stray spaces in the start screen's example.

Where this section disagrees with an earlier section, this section wins. Cleaned output, reports, restore results, notice texts from the rules file, storage keys and network behaviour do not change, except that `simple-pii:theme` may also hold `system`.

### Navigation

- The shield mark and `app-name` "Simple PII" become one link, `<a id="app-name" data-testid="app-name" href="#/">`, on every screen and at every width.
- `#/` is **Home** and `#/files` is the **workspace**. Both render `screen-clean`: `#/` shows `add-step` (the start layout) and `#/files` shows `review-step`. `#/files` with no file loaded redirects to `#/`. Redirects (an empty hash to `#/`, and `#/files` with no file to `#/`) use `history.replaceState`, so browser Back never lands on a redirect.
- When files are loaded, Home also shows `home-files` "Your files" under the sample chips, replacing `back-to-review`, which is removed. Each `home-file` card shows the file name, then `<kind> · <the file-switcher-meta text>` (for example `CSV · 24 rows · 11 columns`), then its status: `1 item needs you` or `<n> items need you` in `--attn` when `canExport().mustDecide` is above 0, otherwise `Ready` in `--safe`. Each card has `home-file-open` "Open" and `home-file-remove` (aria-label `Remove <file name>`). Opening a file makes it active and goes to `#/files`.
- Loading a file, a paste or a sample, through the page or through `window.__pii.loadSample`, `loadText` or `select`, makes that file active and goes to `#/files`. `window.__pii.reset()` goes to `#/`.
- The nav link `nav-clean` reads "Your files". It points to `#/files` when a file is loaded and to `#/` otherwise, and has `aria-current="page"` on `#/files`.
- The action bar gains `add-file` "Add a file" (`btn-secondary`, a plus icon) right of `file-switcher`, which goes to `#/`. Below 760 px it shows only its plus icon, with aria-label `Add a file`. `add-another` in `file-menu` also goes to `#/`.
- Removing the last file from the workspace replaces `#/files` with `#/`. The `Removed <name>.` toast stays, and its Undo restores the file and returns to `#/files`.
- Browser Back and Forward move between Home and the workspace with the same view and decisions. The Saved panel shows inside the workspace at `#/files` and has no route of its own. Put values back stays at `#/restore` and About at `#/about`.

### Header and Settings

- `theme-toggle` is removed from the header. The header's right side holds `privacy-badge` and `settings-open` only. Below 760 px the header shows the logo, `nav-menu`, `privacy-badge` (icon only) and `settings-open`.
- `settings-open` draws a standard cog at 20 × 20 px in `viewBox="0 0 24 24"`, with `fill="none"`, `stroke="currentColor"` and `stroke-width="1.75"`: one `<path>` for the ring and eight square teeth (tooth tips at radius 10, ring outer radius 7.5, one tooth centred at 12 o'clock and one every 45°), and one `<circle cx="12" cy="12" r="3">`.
- `settings-dialog` is laid out on one grid: section headings at 18 px, 16 px between fields, and each section's buttons in one row under the fields they act on. A text field's label sits above it; a checkbox keeps its label to its right, vertically centred. Sections, in order:
  - **Appearance**: `theme-seg` with `theme-light` "Light", `theme-dark` "Dark" and `theme-system` "Match my computer".
  - **Your settings**: `remember-toggle` with its label "Remember my settings on this computer", and under it the sentence `Your settings are remembered on this computer. Your data never is.`
  - **Team rules**: `rules-name` with its label above it, `rules-include-terms` under it, then one row with `rules-export` "Export team rules" (`btn-primary`) and `rules-pick` relabelled "Import team rules" (`btn-secondary`; it still opens the hidden file input `rules-import`), then `rules-status`.
  - **Saved data**: `clear-saved` and the sentence `Removes your remembered choices, your light or dark choice and the notice flag from this browser.`
  - `settings-close` "Close" closes the dialog.
- `<html data-theme>` is always `light` or `dark`. `system` resolves through `prefers-color-scheme` and follows it live. With nothing stored the page uses `system` and writes nothing. `simple-pii:theme` is written (`light`, `dark` or `system`) only when the person presses an option, whether or not `remember-toggle` is on. `clear-saved` also removes it, and `theme-seg` then shows Match my computer.

### One meaning per colour

| What you see | Meaning | Cleaned view | Original view | Put values back |
|---|---|---|---|---|
| Blue (`--tok-bg` fill, `--tok` text) | Simple PII changed this | the replacement as a chip (`out`) | the original value (`hl`, `data-status="applied"`) with a `--tok-bg` fill and a 2 px `--tok` underline | each restored value (`mark.restore-hit`) |
| Yellow (`--mark` fill, dashed `--attn` underline, `?` after) | Needs a look | an undecided or optional value (`hl`, `data-status="pending"`) | the same | not used |
| Plain text, dotted `--muted` underline | Found and kept as it is | a value marked not sensitive (`data-status="ignored"`) or under a Keep treatment (`data-status="kept"`) | the same | not used |
| Dashed `--attn` outline | Could not be filled | not used | not used | an unknown placeholder (`.restore-left-as-is`) |

- Exact styles: every `out` has `data-status="applied"`, `title` `<type label>` and `aria-label` `<type label>, changed`. An applied `hl` has `background: var(--tok-bg); color: var(--tok); text-decoration: underline solid 2px var(--tok)`. A pending `hl` keeps today's look (`background: var(--mark)`, text `--ink` in light and `#FFE89A` in dark, a dashed 2 px `--attn` bottom border and a `?` after it). An `ignored` or `kept` `hl` has a transparent background, inherited colour, no border and `text-decoration: underline dotted 1px var(--muted)`. `.restore-left-as-is` has `outline: 1.5px dashed var(--attn)`.
- There are no type tags inside values: `.hl::before` and `data-tag` are removed. No `hl` or `out` has `::before` content, and only a pending `hl` has `::after` content (`?`). The type stays in each value's `aria-label` and `title`, in `det-popover` and in the rail.
- `color-legend` in `preview-note` shows three small swatches with the words "Changed", "Needs a look" and "Kept as is".
- "Not sensitive" (`det-ignore`) turns that one value plain and shows the toast `Marked as not sensitive.` with Undo. "Not sensitive anywhere" (`det-ignore-all`) turns every value with the same text and type plain and shows `Marked <n> values not sensitive.` with Undo. "Change it" (`det-apply`) shows `Changed it.` with Undo.
- `rail-count` reads `<n> found`, or `<n> found, <k> kept` when k is above 0, where k is that type's values with status `ignored` plus, under a Keep treatment, all its values. A Numbers and secrets row reads `<label> <rail-count text>, <rule word>` (for example `Card number 2 found, masked`).

### Finding what you click in the rail

- A Numbers and secrets row is a `<button data-testid="rail-chip" data-type>` holding `rail-label`, `rail-count` and `rail-rule` (the rule word: `masked`, `removed` or `kept`). It is styled like a People and contact details row, has no `rail-type` wrapper and no `rail-type-head` id, and is a button for every type, including types with one allowed treatment.
- Clicking a `rail-type-head` or `rail-chip` **selects its type**: it gets `aria-pressed="true"`, every value of that type has a 2 px `--ink` outline in both views, and the first one scrolls into view. `type-filter` in `preview-note` names what is shown, with `type-filter-clear` "Show all rows".
  - For CSV and TSV the preview shows only rows holding that type, and `type-filter` reads `Showing <n> rows with <type label>` (for example `Showing 8 rows with Phone number`).
  - For plain text the document renders only the lines holding that type, each as `<div data-testid="doc-line" data-line="<1-based line>">`, in both panes of Side by side, and `type-filter` reads `Showing <n> lines with <type label>`.
  - For JSON Lines only the `doc-block`s holding that type show, and it reads `Showing <n> records with <type label>`.
  - A single JSON document is not filtered: values are outlined, the first scrolls into view, and it reads `<n> values of <type label> outlined`.
  - Singular forms are `1 row`, `1 line`, `1 record` and `1 value`.
- Clicking the selected row again, `type-filter-clear`, or Escape while focus is in the rail or the preview and no popover, dialog or sheet is open clears the selection. Selecting another type replaces it. The selection also clears on a file switch, and `go-to-decision` clears it when the item's row is hidden. Below 1180 px, selecting a row closes the rail sheet.
- The pager and the changed-rows filter apply together with a selected type. Selecting a type on a 6 MB file answers within a second.
- A selected row whose type allows more than one treatment also shows its `treatment-seg`, as before. A type with one allowed treatment selects and filters only.
- `term-open` and `columns-open` become `btn-secondary btn-sm` with a plus icon and a columns icon.

### Reading the data

- Table cells and plain-text documents use IBM Plex Sans. IBM Plex Mono is used only for chips (`out`), masked values and JSON and JSON Lines documents. Plain text keeps its line breaks (`white-space: pre-wrap`).
- A chip never breaks inside itself (`white-space: nowrap`). A header breaks only at spaces and after underscores (a `<wbr>` after each `_`, `word-break: normal`, `overflow-wrap: normal`), never inside a word.
- From 760 px up, each column's minimum width is the largest of its widest `out` chip in the Cleaned view, its longest header segment and `10ch`, the same in both views. A column whose average value is longer than 40 characters gets at least 30 % of the table width. When the columns need more room than the box has, the table scrolls sideways inside its box, and the first column stays in place (`position: sticky; left: 0`, opaque background). The page itself never scrolls sideways.

### Leftovers

- `skip-to-table` is visually hidden (clip pattern) until it has keyboard focus, then appears at the top left of `preview`.
- `coverage-note` (the disclosure) is removed. `coverage-link` moves to the end of `preview-note` as a quiet link "What it doesn't check" to About's `not-checked` section.
- The changed-rows checkbox becomes a two-option `seg`, keeping `data-testid="filter-changed"` on its `role="group"` element: `rows-all` "All rows" (pressed by default) and `rows-changed` "Rows with personal details". It applies together with a selected rail type.
- `decide-undo` shows in `needs-you` only while the latest change in the tab is a decision made in the card (`decide-change`, `decide-keep`, or the keys `c` and `k`), and undoes it. Any later change (popover, rail, terms, columns, files) hides it and is undone from its own toast. This keeps Round 3's single undo slot.
- `toast` is `position: fixed`, 16 px from the left and bottom of the viewport (above `mobile-bar` below 760 px), and at most 360 px wide, so it never covers `action-bar`, `download-clean`, `restore-copy` or `restore-pick`. Plain toasts close after 4 seconds and toasts with Undo after 8 seconds. Going to another route closes them, except the redirect after removing the last file. An open dialog hides the toast, as today.
- Put values back: one warning line, `restore-warning` (its text stays `notices.restoreWarning` from the rules file), in a row beside `restore-copy`, vertically centred; the boxed copy above the panes is removed. `restore-source-bar` is one row at 1024 px and wider: the check icon, `restore-source` (the sentence), then `restore-key-link` at its end; below 1024 px the link wraps under the sentence. `restore-key-link` stays visible when `restore-source` is hidden. `restore-normalized`, `restore-unknown` and `restore-mismatch` become `li` items of one `restore-results` list under the output, mismatch first, each with an icon and no box of its own; the list is hidden when empty. `restore-collision` stays above the panes.
- Home: in `demo-card`, the "Your file" sentence marks Maria Gonzalez, (312) 555-0148 and 4111 1111 1111 1111 with the applied `hl` style, and "What you give the AI" shows `[NAME_1]`, `[PHONE_1]` and `**** 1111` as `out` chips. Demo values use the `hl` and `out` classes with `data-status="applied"` but no `data-testid`, and no value wraps inside itself or has a space before punctuation. `trust-strip` reads `Runs in this browser tab. Nothing is uploaded. You check every change before you download.` on one line at 1280 px and wider.

### Rules for every phase in this round

- Labels and `data-testid`s are the ones in this section and in the phase's Exit Criteria. Test ids not named as removed keep their names and meaning; `nav-clean`, `filter-changed`, `rail-chip`, `coverage-link` and `restore-warning` keep their ids with the new behaviour described here.
- Every change holds in light and dark, at 390, 1024, 1280 and 1440 px.
- Specs from earlier rounds that click `theme-toggle`, expect type tags or yellow on every found value, expect the workspace at `#/`, or assert a replaced label or layout are rewritten in the phase that changes the behaviour, using `tests/helpers/ui.js` for shared steps. No assertion about detection, outputs, reports, restore results, notice texts, storage or network is weakened, the page itself still never scrolls sideways, and no spec is skipped or deleted.
- No new dependency and no new asset file.

| ID | Requirement | Phase |
|---|---|---|
| RD4-1 | Home and Your files: the logo goes home, Home lists loaded files, the workspace at `#/files`, Add a file in the action bar, `__pii` loads go to the workspace | UI-E28 |
| RD4-2 | Header and Settings: a proper cog, the theme moved into Settings with Match my computer, and a settings dialog on one grid | UI-E29 |
| RD4-3 | One meaning per colour, no inline type tags, a legend, toasts for popover actions, and kept counts | UI-E30 |
| RD4-4 | Rail rows that select and filter their type in tables, the same row style for both groups, and tool buttons | UI-E31 |
| RD4-5 | Selecting a type in text, JSON Lines and JSON documents | UI-E32 |
| RD4-6 | Readable table and text: Sans cells, unbroken chips and headers, column widths with sideways scroll and a fixed first column | UI-E33 |
| RD4-7 | Workspace leftovers: skip link, disclosure, row switch, needs-you Undo, toasts | UI-E34 |
| RD4-8 | Put values back tidy-up | UI-E35 |
| RD4-9 | Home polish: demo card and trust line | UI-E36 |
| RD4-10 | Round check | INT-E6 |

## Polish Round 5: nothing that looks like a link unless it is one

Added 2026-12-18 after a check of the Round 4 build in light and dark at 1440, 1280 and 390 px. Three things still look unfinished:

1. **The logo looks like a web link.** `app-name` became a link in Round 4 but kept the browser's link style, so "Simple PII" shows blue and underlined in the header.
2. **Numbers and secrets rows wrap badly.** Each row reads `3 found ,` on the first line and `removed` alone on the second, because the separator text sits in the row's grid as its own cell.
3. **Changed values in the Original view look like links.** Round 4 gave applied values a blue fill and a 2 px blue underline; on a white table the underline dominates, so every changed value reads as a hyperlink. Long values such as emails also still break in the middle of a word in narrow columns (`maria.gonzalez@ex` / `ample.com`), because table cells allow a break anywhere.

Where this section disagrees with an earlier section, this section wins; in particular it replaces Round 4's applied-value underline. Cleaned output, reports, restore results, storage and network behaviour do not change, and visible text and `data-testid`s stay as they are unless named here.

### Header wordmark

- `#app-name` is styled as the product's wordmark, not a link: `display: inline-flex; align-items: center; gap: 8px; color: var(--ink); font-weight: 600; text-decoration: none` at rest, on hover and when visited. The shield inside it stays `--tok`-coloured. Keyboard focus shows the standard `:focus-visible` ring. Below 760 px the name may truncate with an ellipsis as today.

### Numbers and secrets rows

- Each `rail-chip` holds two grid cells: `rail-label` on the left, and on the right one `<span class="rail-meta">` holding `rail-count`, the text `, ` and `rail-rule`. The row's grid is `minmax(0, 1fr) auto`, `rail-meta` has `white-space: nowrap` and `--muted` colour, and the row is one line whenever the label fits beside the meta. A label too long for the space wraps under itself; the meta stays on the first line (`align-items: start`).
- The row's text content is unchanged (for example `Card number 2 found, masked`).

### Changed values without underlines

- An applied `hl` (Original view, text and JSON documents, the Home demo card) and a restored value (`mark.restore-hit` on Put values back) have `background: var(--tok-bg); color: var(--tok); text-decoration: none; border-radius: 3px; padding: 0 2px; box-decoration-break: clone; -webkit-box-decoration-break: clone`. Nothing else on the colour table changes: pending stays yellow with its dashed underline and `?`, kept stays plain with a dotted underline, unknown placeholders keep the dashed outline.
- The legend's "Changed" swatch matches: a filled `--tok-bg` square with no underline.

### No breaks inside a word in table cells

- `#grid td` uses `overflow-wrap: break-word; word-break: normal` in place of `overflow-wrap: anywhere`.
- Inside each `hl` in a table cell, a `<wbr>` follows every `@`, `.`, `/` and `_`, so an email or web address breaks only after one of those characters or at a space. `<wbr>` adds no text, so `textContent` and `innerText` of values are unchanged.
- `columnMinimums` also counts each column's longest unbreakable segment of found values (the value's text split at spaces and after `@`, `.`, `/` and `_`), measured in IBM Plex Sans 13 px and capped at 200 px. The minimum stays the same in both views.

### Rules for every phase in this round

- Every change holds in light and dark, at 390, 1024, 1280 and 1440 px.
- Specs from earlier rounds that assert the applied underline, the restored-value underline or `overflow-wrap: anywhere` on table cells are updated in the phase that changes the behaviour. No assertion about detection, outputs, reports, restore results, storage or network is weakened, and no spec is skipped or deleted.
- No new dependency and no new asset file.

| ID | Requirement | Phase |
|---|---|---|
| RD5-1 | Wordmark header link and one-line Numbers and secrets rows | UI-E37 |
| RD5-2 | Changed values filled, never underlined | UI-E38 |
| RD5-3 | No breaks inside a word in table cells, and the Round 5 screenshot set | UI-E39 |

## Ship Round 6: keys in place, answers that talk back, kept means risk, ready to post

Added 2026-12-18 after the owner used the Round 5 build to clean files and put values back, and after a code check of the restore key and of what it takes to publish.

1. **The key picker is broken.** "Use a saved restore key instead" opens a panel that has no styles: it sits full width under the footer, its buttons are out of line, and it stays on every screen after you leave Put values back. Unlocking takes two buttons (Unlock, then Use this key), and nothing on the page says whether a key is loaded.
2. **Put values back goes quiet.** When the pasted text holds no placeholders, or no file or key is loaded, nothing on the page says so.
3. **Kept values look safe.** A type set to Keep, or a value marked Not sensitive, goes to the AI as written but looks almost like plain text. The rail row of a kept type shows the real value as its example and overflows the rail. Nothing near Copy or Download says how many details are being sent as written.
4. **Not ready to post.** The README is written for the build, not for a person who wants to use the tool. There is no licence, no release file, no screenshots, and a few stray probe scripts at the top of the repository.

Code check, for the record: the restore key uses AES-256-GCM with a 256-bit key from PBKDF2-SHA-256 at 600,000 rounds, a random 16-byte salt and 12-byte IV per key, the round count pinned on read, a 12-character minimum passphrase with a confirm field, and nothing about the key stored. The page's Content Security Policy is `default-src 'none'` with the script pinned by hash and `connect-src 'none'`, and only settings are kept in `localStorage`. These stay as they are. This round makes the key's sensitivity clear on screen instead.

Where this section disagrees with an earlier section, this section wins. Cleaned output, reports, restore results, key file format, storage keys and network behaviour do not change.

### Put values back: the key picker in place

- The floating unlock panel and its backdrop are removed from `document.body`. The key picker is a panel inside the source card, under `restore-source-bar`, and exists only in `screen-restore`. It keeps `data-testid="key-unlock-dialog"` and `restore-key-link` opens and closes it.
- The panel holds, in order: the sentence `A restore key holds the real values. Keep it as safe as the original file.`; `key-choose` "Choose key file" (`btn-secondary`; opens the hidden `key-file` input) with `key-file-name` beside it showing the chosen file name or `No file chosen`; the `key-pass` field with its label "Passphrase" above it; a row with `key-unlock` "Unlock and use" (`btn-primary`, enabled once a file is chosen and the passphrase is not empty) and `key-panel-cancel` "Cancel" (`btn-quiet`); and `key-status`.
- Pressing `key-unlock` (or Enter in `key-pass`) shows `Unlocking…` in `key-status`, decrypts, and on success selects the key as the source, closes the panel, clears the passphrase field and moves focus to the answer box. `restore-source` then reads `Using restore key <file name>: <n> placeholders, saved <date>.` `key-use` is removed.
- Failures stay in the panel, in `--attn`, and keep the file chosen: `That passphrase doesn't unlock this key.` (the passphrase field is cleared and focused), `This isn't a restore key we can read.` and `That file couldn't be read.`
- Leaving `#/restore`, `key-panel-cancel` or Escape inside the panel closes it and clears the passphrase. The panel is laid out on the page grid: labels above fields, buttons in one row, nothing wider than the source card.
- The save dialog (`key-dialog`) gains the same sensitivity sentence under its heading, and the hint `At least 12 characters.` under `key-pass-1` before anything is typed.

### Put values back: always say what happened

`restore-stats` sits directly under the two panes and is always visible on `#/restore`:

| Situation | `restore-stats` reads |
|---|---|
| No file cleaned in this tab and no key | `Clean a file in this tab or use a saved restore key first. Then paste the AI's answer.` |
| Source ready, answer box empty | `Paste the AI's answer. Placeholders like [NAME_1] turn back into real values.` |
| Text pasted, no placeholders in it | `No placeholders found in this text. Paste the AI's answer that still has [NAME_1]-style placeholders.` in `--attn` |
| Placeholders found | `<filled> of <found> placeholders put back.`, plus ` <k> not recognised.` in `--attn` when k > 0 |

`restore-results` (normalised, unknown, mismatch) stays as Round 4 set it, under `restore-stats`. The copy toast on Put values back reads `Copied. This text holds real personal details.`

### Kept means risk

- A value kept as written (`data-status="ignored"`, or `data-status="kept"` under a Keep treatment) has `text-decoration: underline dotted 2px var(--attn)` and `title` `<type label>, kept as written`. Applied and pending styles do not change. The legend's third item reads `Kept as written` with a matching swatch.
- A People and contact details row whose type is under Keep shows `rail-kept` (a small `--attn` badge with a warning icon reading `kept as written`) in place of `rail-example`, and never shows a real value in the rail. Its `rail-count` (`<n> found, <k> kept`) uses `--attn` for the kept part. A Numbers and secrets row under Keep shows `rail-rule` `kept` in `--attn`. No rail row grows wider than the rail: the label truncates with an ellipsis and the count and badge never wrap.
- When a type is under Keep because of remembered settings (not chosen in this tab), its badge reads `kept as written (saved setting)`. Choosing a treatment for that type in this tab removes the note.
- When `summarize().keptByYou` is above 0, `status-ready` keeps its text (`Ready. <changed> details changed.`) and is followed, as its sibling in the status line, by `kept-summary`, a `btn-quiet` button in `--attn` reading `<k> kept as written`. Pressing it selects that type in the rail when one type holds kept values; otherwise it opens `kept-list`, a small menu listing each type with kept values as `<type label> (<k>)` buttons that select that type.
- The Copy text toast reads `Cleaned text copied. Paste it into your AI tool.` and, when kept values exist, has the detail `<k> details are kept as written.`. On the Saved panel the `were kept by you` part of the summary uses `--attn`.

### Ready to post

- `README.md` is the owner's text, committed with this round. Phases do not reword it; they only make what it promises true (the commands, screenshot files and licence it names).
- `LICENSE` is the MIT licence, `Copyright (c) 2026 Simple PII contributors`.
- `npm run release` builds and writes `release/simple-pii.html` (byte-identical to `dist/index.html`) and `release/SHA256SUMS.txt` (`<sha256>  simple-pii.html`). `release/` is ignored by git.
- `npm run screenshots` uses `@playwright/test`'s Chromium to save, at 1440x900 in light: `docs/screenshots/workspace.png` (tickets sample, Cleaned view), `docs/screenshots/put-values-back.png` (tickets cleaned, then `Hi [NAME_1], thanks for your patience. We refunded the order and sent the receipt to [EMAIL_1].` pasted as the answer) and `docs/screenshots/home.png`. The PNGs are committed.
- `probe-e31.mjs`, `probe2.mjs`, `probe3.mjs`, `probe4.mjs` and `scripts/smoke-ui-e11.mjs` are removed if nothing in `package.json`, `scripts/` or `tests/` uses them.

### Rules for every phase in this round

- Every change holds in light and dark, at 390, 1024, 1280 and 1440 px.
- Specs from earlier rounds that click `key-use`, expect the unlock panel outside `screen-restore`, assert the old `restore-stats` silence, the kept underline colour or the old status text are updated in the phase that changes the behaviour, using `tests/helpers/ui.js` (add `unlockKey(page, filePath, passphrase)`). No assertion about detection, outputs, reports, restore results, key format, storage or network is weakened, and no spec is skipped or deleted.
- No new runtime dependency and no new asset file in the page.

| ID | Requirement | Phase |
|---|---|---|
| RD6-1 | Key picker in the source card, one-step unlock, clear states, never outside Put values back | UI-E40 |
| RD6-2 | Put values back always says what happened | UI-E41 |
| RD6-3 | Kept values marked as risk in the table, rail, status and copy | UI-E42 |
| RD6-4 | Licence, release file with checksum, screenshots, clean repository, round check | INT-E7 |

## Polish Round 7: confirm before sending real values, one place for what needs a look, two matching view switches

Added 2026-12-18 after the owner used the Round 6 build.

1. **Kept values can leave without a pause.** Round 6 counts kept values beside Download, but Download and Copy text go ahead without asking. The owner wants a confirm step that names what is going to the AI as written.
2. **The optional items sit in the wrong place.** "2 more could be personal details, like Dallas. Check 2 like this" sits in the row of switches under the needs-you card, so it reads as part of the toolbar and is easy to miss once the card says "All decided". It belongs in the card. The card's Undo also has no border in light mode.
3. **Two switches that work differently.** Rows use a two-option switch ("All rows" / "Rows with personal details"); columns use a sentence plus a text button ("Showing the 9 columns with personal details. Show all 14 columns"). Both should be switches, side by side, on the right under the card. The colour legend stays on the left.

Where this section disagrees with an earlier section, this section wins. Cleaned output, reports, restore results, storage keys and network behaviour do not change.

### Confirm before sending real values

- When `summarize().keptByYou` is above 0 and the person presses `download-clean` or `copy-clean` (in the action bar or `mobile-bar`), the export waits and `kept-confirm` opens: an `overlay` with `role="dialog"`, `aria-modal="true"` and `aria-labelledby` on its heading, styled like `key-dialog`.
- Heading `kept-confirm-title`: `Send <k> details as written?` (`Send 1 detail as written?` when k is 1). Under it: `These go to the AI exactly as they are in your file.` Then `kept-confirm-list`, one item per type with kept values, in rail order: `<type label> (<k>)`, then up to three of that type's kept values in the order they appear in the file, separated by commas, and `and <m> more` when there are more. Values are shown in full; nothing leaves the page.
- Buttons in one row: `kept-confirm-go` (`btn-primary`) reading `Download anyway` or `Copy anyway`, `kept-confirm-review` "Review kept details" (`btn-secondary`), and `kept-confirm-cancel` "Cancel" (`btn-quiet`). Focus starts on `kept-confirm-cancel`. Escape or a click on the backdrop cancels. Focus stays inside the dialog while it is open and returns to the pressed button when it closes.
- `kept-confirm-go` runs the export exactly as before (same file, same toast). `kept-confirm-review` closes the dialog and does what `kept-summary` does. Cancel exports nothing.
- The dialog asks once per kept set: after the person confirms for a file, it does not open again for that file in this tab until the set of kept values changes (a value or type is kept or un-kept). With no kept values it never opens.
- Must-decide items still block the export first, as today; the dialog opens only when the export is otherwise allowed.

### Optional items in the needs-you card

- `optional-note` and `check-optional` move from `preview-note` into the `needs-you` card. They no longer appear in `preview-note`.
- While must-decide items remain, the card ends with `optional-note` in `--muted`: `Also: <n> more could be personal details, like <value>. You can check them after this.` with no button.
- When every must-decide item is decided, the card shows `needs-you-done` "All decided. Your file is ready." and under it `optional-note` in `--ink` with an info icon: `<n> more could be personal details, like <value>. They're left as they are unless you check them.` Its action row holds `check-optional` "Check <n> like this" (`btn-secondary btn-sm`) and, when available, `decide-undo`.
- When a file never had must-decide items but has optional ones, the card appears with `needs-you-done` reading `Nothing needs you. Your file is ready.` and the same note and button.
- `check-optional` starts the optional walk as today. When the optional items are all checked or skipped, the note and button go.
- `decide-undo` becomes `btn-secondary btn-sm`: a full border in light and dark.

### Two matching view switches

- `preview-note` has two groups. Left: `skip-to-table`, `color-legend`, then `type-filter` and `type-filter-clear` when a type is selected, then `coverage-link`. Right: `view-filters`, right-aligned so its right edge lines up with the right edge of the `needs-you` card (and of `preview`), holding the row switch then the column switch with 12 px between them.
- The row switch is `filter-changed` as today.
- The column switch is `column-filter`, a `seg` with `role="group"` and `aria-label="Columns"`, shown only for tables with columns that hold no personal details: `cols-personal` "Columns with personal details" (pressed by default) and `show-all-columns` "All <n> columns" (`aria-pressed` true when every column shows). Pressing the option that is already pressed does nothing. `column-line` and the old text button are removed.
- Below 1024 px `view-filters` wraps under the legend and stays right-aligned; below 760 px both switches go full width, stacked.

### Rules for every phase in this round

- Every change holds in light and dark, at 390, 1024, 1280 and 1440 px.
- Specs from earlier rounds that download or copy with kept values, look for `optional-note` or `check-optional` in `preview-note`, assert the Undo style, or use the old column text button are updated in the phase that changes the behaviour, using `tests/helpers/ui.js` (add `confirmKept(page)`, which presses `kept-confirm-go` if the dialog is open). No assertion about detection, outputs, reports, restore results, storage or network is weakened, and no spec is skipped or deleted.
- No new dependency and no new asset file.

| ID | Requirement | Phase |
|---|---|---|
| RD7-1 | Confirm dialog naming kept values before Download or Copy, once per kept set | UI-E43 |
| RD7-2 | Optional items and their button in the needs-you card; bordered Undo | UI-E44 |
| RD7-3 | Row and column switches side by side on the right, legend on the left, and the round's screenshots | UI-E45 |

## Ship Round 8: clear choices, nothing sent by surprise, room to work, ready to share

Added 2026-12-19 after the owner used the Round 7 build and three independent reviewers tested it: a first-time operations user, a data analyst, and a layout reviewer who swept 33 states at 5 widths in both themes. This is the last round before the tool is shared. Their findings, ranked:

1. **The choices aren't explained.** The Mask note ("the last few characters stay") is wrong for emails, names, postcodes, dates of birth and IP addresses. Nothing says that Mask and Remove can merge different people, so an AI count of repeat customers comes out wrong, or that masked and removed values can't be put back. In the tickets sample, Mask turns three different emails into `j***@example.com`. The rail rows hide which treatment is in use.
2. **Two ways to send real values without a warning.** A column set to "Skip" goes out as written without the confirm dialog, and the default column view hides it. The confirm dialog asks only once per set of kept values. Answering "Keep it" to an optional "Is this a person's name?" for a city counts the city as a kept person name.
3. **Placeholders only match inside one tab**, but the copy says "everywhere". A restore key named after one file holds every file in the tab.
4. **Put values back** makes you pick one file even when the answer draws on two. It truncates its source line ("…cleaned i…", "Use a save"), its panes are 346 px wide at any screen size, and one placeholder can come back with two spellings in the same answer.
5. **Layout.**
   - The workspace stops at 1400 px, so at 1920 there are 300 px of empty margin while the table scrolls sideways.
   - Rail labels truncate as soon as a type is kept.
   - On phones, the file switcher shrinks to 0 px and the findings drawer has no close button.
   - Long file names push the restore-key link out of its card.
   - The type highlight draws boxes over unrelated text.
   - The toast's Undo has 2.2:1 contrast and the toast covers the rail.
   - Focus rings on switches are clipped.
6. **About and safety** is one 2,900 px column. It never explains the four choices and buries the proof that nothing leaves the tab.
7. **Repository.** Build-time folders sit at the top level (`design/`, `audits/`), the fonts are duplicated, an unused `.env.example` remains, and `package.json` has no description or licence.

The reviewers' full reports are kept with the owner's working files for this round, outside the repository; everything a phase needs is in this section.

Where this section disagrees with an earlier section, this section wins. Detection, placeholder numbering, mask and remove outputs, reports, the key file format, storage keys and network behaviour do not change, except where a phase below says otherwise. The exceptions are the new "Leave out of the download" column option and one spelling per placeholder on restore.

### Choosing what happens to each type

- Every rail row (both groups) has two lines:
  - Line 1: `rail-label`, which is never truncated and wraps if needed, and `rail-count` on the right.
  - Line 2: on the left, `rail-example` for People and contact details, or nothing for Numbers and secrets. On the right, `rail-treatment` names the current treatment in sentence case ("Placeholder", "Masked", "Removed", "Kept as written") with a chevron.
  - A type under Keep shows `rail-kept` on line 2 (warning icon and `kept as written` in `--attn`) in place of the example. The `rail-treatment` word for Keep is then hidden, so it isn't said twice.
  - The `rail-meta` span from Round 5 is removed.
- Clicking a row selects its type (filter and outline, as in Round 4) and opens `treatment-panel` under it. The panel opens only for types with more than one allowed treatment, and `rail-treatment` shows its chevron only then.
- Below 1180 px the drawer stays open when a row is clicked. Whenever a type is selected, a `rail-show-rows` button "Show these rows" sits at the foot of the drawer and closes it; from 1180 px it isn't rendered. The drawer gets a sticky header, `rail-head`, with the title "What we found" and a `rail-close` × button.
- `treatment-panel` is a radio group (keeps `data-testid="treatment-seg"`). Each allowed treatment is a `treatment-opt` card (`role="radio"`, `aria-checked`, `data-value`) with three parts:
  - **Name:** Placeholder, Mask, Remove or Keep.
  - **`treatment-preview`:** in mono, what this type's first value in the active file becomes under that treatment. For tickets' Email: `[EMAIL_1]`, `m***@example.com`, `[EMAIL REMOVED]`, `maria.gonzalez@example.com`.
  - **`treatment-effect`:** one line.
    - Placeholder: `Each different value gets its own label, the same in every file you clean in this tab. The AI can count and compare them, and you can put them back.`
    - Mask: `Hides most of it, as shown. Different values can end up looking the same. Can't be put back.`
    - Remove: `Every value becomes the same marker. The AI can't tell them apart. Can't be put back.`
    - Keep: `Goes to the AI as written. You'll be asked to confirm before you copy or download.`
- `treatment-note` is removed. Once About's `choices` section exists (UI-E56), the panel gains `treatment-help`, a link "Which should I use?" that opens it.
- The Numbers and secrets caption reads `Card, bank, password, Social Security and National Insurance numbers never get placeholders, so they can never come back into an AI answer. Masked numbers keep the last 4 digits.`
- **Merge warning.** After the active file's type is set to Mask, the panel shows `merge-warning` (`--attn`, warning icon) when the masked values are fewer than the distinct original values: `<m> different values now look the same as another one, like <masked> (<k> values). The AI will count them as one. Use Placeholder to keep them apart.` Distinct originals are counted with `normalizeValue(type, value, R)` (`src/engine/treat.js`) over the type's applied values in the active file. Masked results come from `maskValue` and are compared as exact strings. m = max(0, originals − masked results), and the example is the masked result shared by the most originals. Under Remove the warning reads `All <n> values now read <marker>. The AI can't tell them apart.`, where n is the number of distinct originals and n > 1. For tickets' Email under Mask the text is `5 different values now look the same as another one, like j***@example.com (3 values). The AI will count them as one. Use Placeholder to keep them apart.`
- **Treatment toast.** When the treatment is changed in the rail with 2 or more files loaded, the toast reads `<Type label> now uses <Treatment> in all <f> files (<n> values).`, where n counts that type's values across the loaded files. With one file it keeps today's text. `window.__pii.setTreatment` shows no toast, as today.

### Nothing sent by surprise

- **The confirm dialog opens on every** Download and Copy while anything is kept or a column isn't checked. The once-per-set rule from Round 7 is removed.
- **Column options.** In Column settings, options are grouped in three `optgroup`s. A `column-help` line under the sheet title reads `Auto finds details for you. Send as written skips the column and asks you to confirm each export. Leave out drops it from the download.` Column chips read `Found: <type label>`, `Scanned as text`, `Not checked` or `Left out`.
  - Find details automatically: `Auto (recommended)`, `Scan as free text`.
  - Treat the whole column as: one option per type.
  - Don't change this column:
    - `Send as written (not checked)`, which is the old Skip and keeps the value `SKIP`.
    - `Leave out of the download`, a new value `OMIT`, offered only for CSV and TSV.
- **Send as written.** A `SKIP` column stays visible in "Columns with personal details". Its header shows `Not checked` in `--attn`.
  - Each such column adds a `<column> column (<rows> rows, not checked)` item to `kept-confirm-list`.
  - `kept-summary` and the dialog heading count it:
    - Details only: `Send <k> details as written?` (as in Round 7).
    - Columns only: `Send <c> unchecked column as written?` (`columns` when c > 1).
    - Both: `Send <k> details and <c> unchecked columns as written?` (`detail` and `column` in the singular).
    - `kept-summary` reads `<k> kept as written`, `<c> column not checked` (`columns` when c > 1), or both joined by `, `.
    - For JSON and JSON Lines fields, the dialog item reads `<field> field (<records> records, not checked)`.
- **Leave out.** An `OMIT` column is dropped from the download, Copy text and the report's column list, for both CSV and TSV. It shows only in "All columns", with its header struck through and the label `Left out`. Its cells are not scanned.
  - `OMIT` is handled wherever `SKIP` is: scanning (`src/engine/scan.js`), the report's column list and handling (`src/engine/report.js`), and stored or imported choices (`validColumnMode` in `src/ui/store.js`).
  - Output drops `OMIT` columns in every caller of `renderDataset` (export in `store.js`, `output()` in `main.js`, the preview in `review.js`), through an optional omit argument, so calls without it are unchanged.
  - A saved or imported `OMIT` on a JSON field is treated as Auto, and `setColumnMode(…, 'OMIT')` on a JSON dataset returns an error.
- **Optional review.** While walking optional items, `needs-you` has the class `is-optional`: `--surface` background, `--edge` border and an `--ink` heading.
  - The heading reads `Optional: ` + the question.
  - During the optional walk only: `decide-change` reads `Yes, mask it` when the type's current treatment is Mask, `Yes, remove it` for Remove, otherwise `Yes, replace it`. `decide-keep` reads `No, leave it`. The progress shows `<i> of <n>`, with n fixed when the walk starts. The must-decide card keeps its Round 7 labels and progress.
  - An **optional No** is a detection with status `ignored`, confidence `low` and a type that isn't restricted, whether it came from the walk or the popover. It isn't personal: kept-risk counts (`rail-count-kept`, `rail-kept`, `kept-summary`, `kept-confirm`) leave it out through a new UI helper, and it renders without the kept underline. `summarize()`, `window.__pii.summary().keptByYou`, the report and the Saved panel are unchanged.
  - `check-optional` reads `Review these <n>`.
  - `decide-undo` reads `Undo last answer`.
  - In `needs-you-context`, every other detected value in the quote shows its cleaned form. Only the value being asked about is shown as written. A value cut by the quote's 60-character window is widened to the whole value before it is cleaned.
  - The `optional-note` sentence is one inline element: no flex gaps and no space before the period.
- **Value popover.** `det-popover` shows `det-original`: `<value> → <current output>`. `det-ignore` reads `Leave just this one` (for card and bank types it keeps `Not a real card or bank number`). `det-ignore-all` reads `Leave all <n> in this tab`, where n counts values of that type with the same normalized text in every loaded file, matching what `ignoreEverywhereOn` does.

### Placeholders across files and keys

- **Files cleaned in this tab** means the file restore sources (`state.restoreSources` of kind `file`), including files since removed. The All source, the Saved-panel count, `join-note` and the key all use them.
- **Saved panel.** When 2 or more files have been cleaned, it adds `join-note`: `Joining files? Clean them together in one tab. Files cleaned in another tab or on another day get different numbers.` Its count sentence then reads `This tab remembers what <token> stands for, and <n−1> more across <f> files, until you close it.`, with n the distinct placeholders in the tab. The one-file text is unchanged.
- **Save-key dialog.** With 2 or more files, it adds `This key holds the real values for all <f> files cleaned in this tab: <names> (<n> placeholders).`, with n the distinct placeholders, and the key downloads as `simple-pii-restore-key-<f>-files-<date>.json`. With one file, the name is unchanged.

### Put values back

- **Source.** With 2 or more files cleaned in this tab, `restore-source-select` starts on a new first option, `All files in this tab (<n> placeholders)`, which restores from every file in the tab. `window.__pii.sources()` lists it first with id `all`; the other entries' labels are unchanged. With All selected, `restore-source` reads `Using <n> placeholders from all <f> files cleaned in this tab.`
  - Options read `<name> · <n> placeholders`, with the clean time in `title`.
  - The select is `flex: 1 1 240px; max-width: 420px` and truncates its own text, so `restore-key-link` "Use a restore key" never leaves the card.
  - `restore-source` wraps instead of truncating.
  - The mismatch warning names the data file, never the key file name: `Some placeholders aren't from <file>. If the answer is about another file, choose it above or use that file's restore key.`
- **One spelling per code, in pasted answers only.** In `restoreReply` and `restore-output`, every occurrence of one code becomes the same original: the first one recorded for that code. `restoreText`, `restoreDocument` (Restore a file) and `window.__pii.restore` keep per-occurrence originals, so files round-trip byte for byte.
- **Clean result notes.** A code that isn't recognised appears only in `restore-unknown`, never also as the example in `restore-normalized`.
- **Partial forms.** A new `partialForms(text, R)` in `src/engine/restore.js` finds a known prefix plus digits, as a whole word and case-insensitive, either bracketed with extra characters before `]` (`[NAME_1's]`, `[NAME_1x]`) or unbracketed with no separator (`NAME1`). The UI adds them to the found and not-recognised counts and to `restore-unknown`. The return value of `restoreReply()` is unchanged.
- **Restore a file.** Its result line adds ` <k> weren't recognised and were left as written: <codes>.` when k > 1, and ` 1 wasn't recognised and was left as written: <code>.` when k = 1.
- **Layout.** `#screen-restore` is up to 1280 px wide, with the panes side by side from 1024 px. There is 16 px above the Copy row.

### Filters and the table

- **Type filter.** While a type is selected, `filter-changed` gains a pressed third option, `type-filter-clear`, reading `<type label> ×`. `rows-all` and `rows-changed` are then unpressed. Pressing `rows-all`, `rows-changed` or `type-filter-clear` clears the type. `type-filter` keeps its text as a visually hidden live status.
- **Type highlight.** Selected-type values use `box-shadow: 0 0 0 2px var(--ink); border-radius: 3px; box-decoration-break: clone` instead of an outline with an offset.
- **Sideways scroll.** When the table scrolls sideways, `grid-wrap` shows edge shadows and `more-columns` (`<n> more columns →`) at its top right until scrolled to the end.
- **Column switch caption.** It gets the `title` `View only. Downloads include every column that isn't left out.`
- **Legend.** `color-legend` shows real samples: a mini `out` chip, a yellow mark with its dashed underline, and a word with the red dotted underline.

### Width and responsive layout

- **Gutters.** A `--gutter` token: 16 px, 24 px from 760 px, 32 px from 1280 px and 48 px from 1680 px. The header, footer and every screen use it, so content starts at the same x on every tab.
- **Widths.** The workspace has no max width below 2400 px. The rail is `clamp(300px, 20vw, 380px)` from 1180 px. Put values back is up to 1280 px. Home and the Saved panel keep their reading widths, and About follows its own section. Screens with a max width (Home, the Saved panel, Put values back, About) are left-aligned at `--gutter`, not centred, so every screen's content starts at the same x as `app-name`.
- **Phones (below 760 px).**
  - `action-bar` wraps, with the view switch on its own row.
  - The file switcher keeps at least 120 px, truncates its name with a `title`, and never overlaps `add-file`.
  - `file-menu` stays inside the viewport.
  - The Saved panel truncates long names, and `done-back` reads `Back to file`.
- **Long names on desktop.** The file switcher is `max-width: clamp(200px, 28vw, 420px)` and truncates. `action-controls` keeps Copy and Download right-aligned.
- **Toasts** sit at the bottom right from 760 px. The toast's Undo uses the toast's text colour with a 1 px border (4.5:1 or better), and the Downloaded toast is skipped when the Saved panel opens.
- **Focus and spacing.**
  - A focused `seg` option shows a full 2 px ring inside the switch.
  - There is 16 px between `action-bar` and `done-panel`, and 6 px above field hints.
  - `kept-confirm` items stack name over values, and its buttons stack full-width below 760 px.
  - Headings use `text-wrap: balance`.
  - The footer sits at the bottom of short pages.

### About and safety

`#/about` is rebuilt in this order:

1. **Heading and lede.** H1 `About and safety`, then one lede line.
2. **Promise cards:** three `promise-card`s.
   - `Nothing leaves this tab`, holding the test-request proof and its result as a status pill.
   - `You check every change`.
   - `It can miss things`.
3. **How it works:** three steps.
4. **What each choice does** (`id="choices"`): a table with the columns Choice · Example (email) · AI can tell people apart? · Can be put back? · Use when.
   - Placeholder: `[EMAIL_1]` · Yes · Yes · counting, joining, follow-ups.
   - Mask: `m***@example.com` · Not reliably · No · readability matters, identity doesn't.
   - Remove: `[EMAIL REMOVED]` · No · No · the value is never needed.
   - Keep: as written · Yes · Not needed · the value isn't personal.
   - Then the Numbers and secrets caption.
5. **What it finds:** two tables grouped like the rail (Type · Default · Example output).
6. **What it doesn't check** (`not-checked`): an `--attn` callout with `notices.notChecked` as a list, ending with `notices.noFindingsWarning`, both from the rules file.
7. **Using it at work** (`work`): `notices.notice.paragraphs[1]` and the checklist (`work-checklist`). `notices.workReminder` isn't repeated here.
8. **What stays on this computer:**
   - It starts `Never stored: your files, the values found, or the list of swaps.`
   - Then a table of the stored settings: item, why, how to clear.
9. **For security teams:** in `<details>`, the Content Security Policy, what each part blocks, and the encryption facts.
10. **Version line.** The HTTP note is hidden on `file:`.

The column of text is at most 68ch, at 16 px body text. From 1180 px, a sticky table of contents (`about-toc`) sits on the left, and the About grid starts at `--gutter`. Promise-card titles are h3.

- These ids stay: `privacy` (the first promise card, the target of the privacy badge), `privacy-test`, `privacy-result`, `work`, `work-checklist`, `not-checked`, `not-checked-list`, `security`, `csp-text`, `version` and `download-app`. New ids: `choices`, `storage` and `about-toc`.
- In the What it finds tables, the example output is `[<PREFIX>_1]` for types that default to Placeholder, `removeText(type)` for Remove, and `maskValue(type, <fixed example in about.js>)` for Mask.
- The panel's `treatment-help` link (see Choosing what happens to each type) is added in this phase.

### Small copy fixes

- The Home demo card heading reads `What the AI sees`.
- Settings' Team rules section adds `Share how your team treats each type: export a rules file and send it to colleagues, who import it here.`

### Rules for every phase in this round

- Every change holds in light and dark, at 390, 1024, 1280, 1440 and 1920 px.
- Specs from earlier rounds whose labels, structure or behaviour change here are updated in the phase that changes them, using `tests/helpers/` for shared steps. No assertion about detection, placeholder numbering, mask and remove outputs, reports, restore of exact codes, key format, storage or network is weakened, and no spec is skipped or deleted.
- No new dependency and no new asset file in the page.

| ID | Requirement | Phase |
|---|---|---|
| RD8-1 | Two-line rail rows with the current treatment, drawer header and close | UI-E46 |
| RD8-2 | Treatment cards with previews and effects, merge warnings, cross-file toast | UI-E47 |
| RD8-3 | Column options grouped, Send as written counted and kept visible, confirm on every export | UI-E48 |
| RD8-4 | Leave out of the download (CSV and TSV) | UI-E49 |
| RD8-5 | Optional review neutral with Yes/No and no false kept risk, clearer popover, cleaned context quote | UI-E50 |
| RD8-6 | Placeholders across files and keys: join note, counts, key coverage and name | UI-E51 |
| RD8-7 | Put values back: all-files source, one spelling per code in pasted answers, partial forms, file-restore unknowns, layout | UI-E52 |
| RD8-8 | Filters and table: one filter state, highlight, scroll affordance, legend samples | UI-E53 |
| RD8-9 | Gutters, widths, left-aligned screens, toasts, footer | UI-E54 |
| RD8-10 | Phone layout, Saved panel, dialog stacking, focus rings, spacing | UI-E55 |
| RD8-11 | About and safety rebuilt, Home and Settings copy, treatment help link | UI-E56 |
| RD8-12 | Truncation sweep across every screen, width and theme | UI-E57 |
| RD8-13 | Repository tidy, README check, screenshots, release | INT-E8 |

## Revision History

| Turn | Date | Change |
|---|---|---|
| 1–6 | 2026-12-09 | Earlier draft: Tauri 2 desktop app with a Rust core, bundled ONNX name model, projects with an encrypted vault, retention cleanup, 100 MB files |
| 7 | 2026-12-09 | Rework for a build that the pipeline can complete and verify: one offline HTML page with a strict CSP; deterministic detection driven by shipped rules and a public-domain name list; reference implementation and reference values for every rule; no stored data; placeholders with an optional encrypted restore key; four samples, guided tour, and an About & safety page; work-use notice in the first visit, export, About page, and every report; US SSN and UK NI numbers added; Excel and other binary files refused with guidance; 25 MB limit |
| 8 | 2026-12-10 | Enhancement Round 1 added after an independent UI audit: UI flow, feedback and large files (CORE-E7, UI-E9 to UI-E14, INT-E3) |
| 9 | 2026-12-10 | Rules 2026.12.2 and lexicon 2026.12.2: personal web links, disguised emails, split phone numbers, distant date-of-birth cues, accented names, "Thanks Name", place columns, long reference numbers |
| 10 | 2026-12-10 | Cleanup Round 2 added from the independent review: large files, placeholders already in the input, JSON field names, byte-identical restore, safer reading (CORE-E8 to CORE-E12, INT-E4) |
| 11 | 2026-12-15 | Redesign Round 3 added after three audits (first-time user, expert heuristics and accessibility, functional workflows) and a proofread: restore engine and sources, the language note, large-file actions, then fonts and tokens, controls, start screen, download from the workspace, layout, rail, decisions in context, table and document previews, Saved panel, Put values back, settings and dialogs, phone layout, and a round check against design references in `design/` (CORE-E13 to CORE-E16, UI-E15 to UI-E27, INT-E5) |
| 12 | 2026-12-17 | Polish Round 4 added after the owner used the Round 3 build, a screen-by-screen check and a proofread against the code: Home and Your files, a proper settings cog with the theme moved into Settings, one meaning per colour, rail rows that find their type in tables and documents, readable tables, workspace leftovers, Put values back tidy-up, Home polish, and a round check (UI-E28 to UI-E36, INT-E6) |
| 13 | 2026-12-18 | Polish Round 5 added after a check of the Round 4 build: the header link styled as the wordmark, one-line Numbers and secrets rows, changed values filled instead of underlined, and no breaks inside a word in table cells (UI-E37 to UI-E39) |
| 14 | 2026-12-18 | Ship Round 6 added after the owner used Put values back and asked what it takes to post the tool: the key picker in place with one-step unlock, a restore status line that always speaks, kept values marked as risk, and a licence, release file, screenshots and owner-written README (UI-E40 to UI-E42, INT-E7) |
| 15 | 2026-12-18 | Polish Round 7 added after the owner used the Round 6 build: a confirm dialog naming kept values before Download or Copy, optional items moved into the needs-you card with a bordered Undo, and matching row and column switches (UI-E43 to UI-E45) |
| 16 | 2026-12-19 | Ship Round 8 added after the owner's use of Round 7, three independent reviews (first-time user, analyst, layout) and a proofread against the code: clear treatment choices with previews and merge warnings, nothing sent without confirmation (unchecked columns, every export, optional answers), Leave out of the download, placeholders across files and keys, restore for real answers, one filter state, full-width layout and phone fixes, About rebuilt, a truncation sweep, and a tidy repository (UI-E46 to UI-E57, INT-E8) |

> ✅ PRD CONVERSION-READY
