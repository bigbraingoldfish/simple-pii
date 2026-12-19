# Simple PII Roadmap

- [x] `INFRA-E1` | CRITICAL | Scaffold: single-file build with a locked-down Content Security Policy, local server, app shell with tabs and themes, control surface, and Playwright harness (branch: `phase/infra-e1`)

  > Test: Run `npm start`, open http://localhost:4111/ in Chrome, and confirm the header shows Simple PII with the Clean data, Restore, and About & safety tabs while the DevTools Network panel lists only the page itself.

  **Entry Criteria:**
  Empty project directory apart from `prd.md`, `roadmap.md`, `verification.md`, and the shipped `fixtures/` folder.

  **Exit Criteria:**
  `package.json`, `playwright.config.js`, `.gitignore`, `scripts/build.mjs`, and `scripts/serve.mjs` match the PRD sections Deliverable and Runtime and Build and Server exactly: `esbuild` 0.28.2 and `@playwright/test` 1.56.1 pinned exactly as the only devDependencies, scripts `build`, `start`, and `test`, and no `dependencies`. `npm run build` bundles `src/main.js` with esbuild, inlines `src/styles.css` and the bundle into `dist/index.html` from the `src/index.html` template, writes the exact PRD Content Security Policy with the base64 SHA-256 of the inline script, escapes `</script` and `<!--`, refuses external `src` or `href` values, and produces identical bytes on every run. `npm start` builds and then serves the page on `PORT` (default 4111) with the PRD headers and a 404 for every other path. `src/main.js` imports `fixtures/rules-v1.json` and `fixtures/lexicon-en.json` and renders the shell: the header with the logo, `app-name`, the links `nav-clean`, `nav-restore`, and `nav-about`, `privacy-badge`, and `theme-toggle`; hash routing that shows exactly one of `screen-clean`, `screen-restore`, and `screen-about` (for now each holds its heading: Clean data, Restore, About & safety); and `app-footer` with the PRD text. `src/styles.css` defines every PRD color token for both themes; the theme starts from `prefers-color-scheme`, toggles, and is saved in `simple-pii:theme`. `window.__pii` exposes `ready`, `version` (`1.0.0`), `rulesVersion` (from the rules file), `lastViolation` (recorded from `securitypolicyviolation` events), and `lastCopied` (null). The page makes no network requests.

  **TDD Requirements:**
  - `tests/infra-e1-shell.spec.js`: Runs `node scripts/build.mjs` twice with `child_process` and asserts the two `dist/index.html` files are byte-identical. Imports `esbuild`, bundles `src/main.js` with the PRD options, applies the PRD escaping, and asserts the result equals the text between `<script>` and `</script>` in the built file. Reads the file and asserts exactly one `<script` occurrence with no `src` attribute, that no `src=` or `href=` value starts with `http:`, `https:`, or `//`, that the Content-Security-Policy meta content equals the PRD policy with `<hash>` replaced by the base64 SHA-256 of the text between `<script>` and `</script>`, and that the file is under 1.5 MB. `GET /` returns 200 with a `content-type` starting with `text/html` and `cache-control` `no-store`; `GET /nope` returns 404. In the browser the test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error; asserts exactly one request was made (the document), `__pii.ready` is true, `__pii.version` is `1.0.0`, `__pii.rulesVersion` is `2026.12.1`, `app-name` reads `Simple PII`, `privacy-badge` reads `Offline · nothing leaves this tab`, and `app-footer` contains `Simple PII 1.0.0` and `rules 2026.12.1`. Clicking `nav-restore`, `nav-about`, and `nav-clean` sets `location.hash` to `#/restore`, `#/about`, and `#/` and shows only `screen-restore`, `screen-about`, and `screen-clean` respectively, with `aria-current="page"` on the clicked link; opening `/?test=1#/about` directly shows `screen-about`. Theme: in a context with `colorScheme: 'light'` the root `data-theme` is `light`; clicking `theme-toggle` makes it `dark` and its aria-label `Switch to light theme`; after a reload it is still `dark` and `localStorage['simple-pii:theme']` is `dark`; a fresh context with `colorScheme: 'dark'` starts `dark`. Network: `page.evaluate` of `fetch('https://example.com/simple-pii-test')` rejects, `__pii.lastViolation.directive` is `connect-src`, and the request count is still 1; only in this check are console errors allowed, and only those containing `Content Security Policy` (Chromium logs two for one refused request).

  **Done Criteria:**
  - [ ] `package.json` with the exact pins and scripts, `playwright.config.js`, and `.gitignore` as in the PRD
  - [ ] Deterministic single-file build with the exact CSP and script hash
  - [ ] Static server with the PRD headers and 404s
  - [ ] Header, three tabs with hash routing, and the footer
  - [ ] Light and dark themes from the PRD tokens, saved in `simple-pii:theme`
  - [ ] `window.__pii` with `ready`, `version`, `rulesVersion`, `lastViolation`, and `lastCopied`
  - [ ] No network requests after load
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Opening Simple PII shows its header, three tabs, and a light or dark theme, and the page cannot reach the internet.
  - **How we'll check:** run `npx playwright test tests/infra-e1-shell.spec.js`, expect exit code 0; the test builds twice and compares the bytes, inspects the single inline script and the exact CSP, checks the server's headers and 404, loads the page and asserts only the document was requested, switches tabs and themes including after a reload, and asserts that a test fetch to example.com is refused by the CSP.
  - **If this fails, the user sees:** The page does not open, the tabs or the theme switch do nothing, or the page can reach the internet.

- [x] `CORE-E1` | CRITICAL | Reading files: kind detection, decoding, delimiter detection, and RFC 4180 CSV parsing and writing (branch: `phase/core-e1`)

  > Test: In a Node shell, import `src/engine/csv.js` and confirm `parseCsv('a,b\r\n"x, y",2\r\n', ',').rows` equals `[["a","b"],["x, y","2"]]`.

  **Entry Criteria:**
  `INFRA-E1` complete

  **Exit Criteria:**
  `src/engine/text.js` exports `MAX_BYTES`, `WARN_BYTES`, `extensionOf`, `detectKind`, `decodeBytes`, `encodeText`, and `lineEndingOf`, and `src/engine/csv.js` exports `detectDelimiter`, `parseCsv`, `needsQuotes`, and `serializeCsv`, each behaving exactly as the PRD section Reading Files states. Both modules are pure: no DOM, `window`, storage, network, or imports from `fixtures/`.

  **TDD Requirements:**
  - `tests/core-e1-reading.spec.js`: The test runs in Node without a browser page, imports the modules it needs from `src/engine/` directly, and reads the fixtures it needs with `fs`. `detectKind` returns `SPREADSHEET`, `DOCUMENT`, `IMAGE`, `MEDIA`, and `ARCHIVE` for `budget.xlsx`, `scan.pdf`, `photo.png`, `clip.mp4`, and `files.zip` with 3 bytes of content; `EMPTY` for `a.csv` with 0 bytes; `TOO_LARGE` for `a.csv` with 26,214,401 bytes of the letter a; kinds `csv`, `tsv`, `jsonl`, `json`, and `text` for `A.CSV`, `x.tab`, `x.ndjson`, `x.json`, and `notes` (no extension, text bytes); and `BINARY` for `blob.bin` whose bytes include a zero byte. `decodeBytes` gives `{ text: 'a,b', encoding: 'utf-8', bom: true }` for `EF BB BF 61 2C 62`, `hi` with `utf-16le` for `FF FE 68 00 69 00`, and `café` with `windows-1252` and warning `NOT_UTF8` for `63 61 66 E9`. `encodeText('é', true)` gives the bytes `EF BB BF C3 A9`. `lineEndingOf` returns `\r\n`, `\n`, `\r`, and `\n` for `a\r\nb`, `a\nb`, `a\rb`, and `ab`. For every entry of `csv` in `fixtures/reference-values.json`, `detectDelimiter` of its `text` without a leading byte order mark equals `delimiter`, `parseCsv` gives exactly `rows`, `lineEnding`, `trailingNewline`, `warnings`, and `error` (an absent error matching null), and when `error` is null `serializeCsv` gives `serialized`. Both sample CSVs round trip exactly through `parseCsv` and `serializeCsv` with their own delimiter, line ending, and trailing newline, and a generated 2,000-row CSV whose values contain commas, quotes, and line breaks round trips. `MAX_BYTES` is 26214400 and `WARN_BYTES` is 5242880. No file under `src/engine/` contains `document.`, `window.`, `localStorage`, `fetch(`, or `fixtures/`.

  **Done Criteria:**
  - [ ] `detectKind` with refusals, size limits, and kinds
  - [ ] `decodeBytes` with byte order marks and the windows-1252 fallback
  - [ ] `encodeText` and `lineEndingOf`
  - [ ] `detectDelimiter`
  - [ ] `parseCsv` with quotes, line breaks, warnings, and the unclosed-quote error
  - [ ] `serializeCsv` with minimal quoting and exact round trips
  - [ ] Pure engine modules
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Simple PII knows which files it can read, decodes them correctly, and reads and writes CSV files without changing any value.
  - **How we'll check:** run `npx playwright test tests/core-e1-reading.spec.js`, expect exit code 0; the test runs the reading functions in Node on fixed inputs, every CSV case from the reference values, and both sample CSVs, and asserts exact results and exact round trips.
  - **If this fails, the user sees:** A file is read with values split or merged wrongly, an unreadable file is not recognized, or writing a CSV changes values that should be untouched.

- [x] `CORE-E2` | CRITICAL | JSON and JSON Lines: literal tokenizer with field paths, record numbers, and error positions, and a byte-preserving writer (branch: `phase/core-e2`)

  > Test: In a Node shell, import `src/engine/json.js` and confirm `parseJsonLiterals('[{"a":{"b":"x"}}]', 'json').literals[0].path` is `a.b`.

  **Entry Criteria:**
  `CORE-E1` complete

  **Exit Criteria:**
  `src/engine/json.js` exports `parseJsonLiterals`, `writeJson`, and `fieldHeader` exactly as the PRD section Reading Files states, including record numbering, paths, number text kept exactly, the listed error messages with 1-based line and column, and replacing only the changed literals. The module is pure.

  **TDD Requirements:**
  - `tests/core-e2-json.spec.js`: The test runs in Node without a browser page, imports the modules it needs from `src/engine/` directly, and reads the fixtures it needs with `fs`. Every entry of `json` in `fixtures/reference-values.json` gives exactly its `expect` (`toEqual`). For the `jsonWrite` entry, parsing its `text` and calling `writeJson` with its `replacements` as a `Map` gives its `expect`. `writeJson` with an empty map returns the chat sample unchanged. Parsing `fixtures/samples/chat-transcripts.jsonl` as `jsonl` gives 5 records, record numbers 1 to 5, and distinct paths in first-appearance order `chat_id`, `started`, `customer.name`, `customer.email`, `customer.ip`, `agent`, `messages[].from`, `messages[].text`. A number literal `12345678901234567890` keeps that exact text. `fieldHeader('customer.email')` is `customer email` and `fieldHeader('messages[].text')` is `messages text`. A JSON array of 5,000 small objects parses in under 2 seconds.

  **Done Criteria:**
  - [ ] Strict tokenizer recording string and number literals with their offsets
  - [ ] Records for top-level arrays, single documents, and JSON Lines
  - [ ] Field paths with `.` and `[]`
  - [ ] Error codes and messages with line and column
  - [ ] `writeJson` that changes only replaced literals
  - [ ] `fieldHeader`
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** JSON and JSON Lines files are read value by value, broken files get a clear error, and writing a file back changes only the cleaned values.
  - **How we'll check:** run `npx playwright test tests/core-e2-json.spec.js`, expect exit code 0; the test parses every JSON case from the reference values and the chat sample in Node and asserts the exact literals, paths, records, error positions, and rewritten text.
  - **If this fails, the user sees:** A valid JSON file is reported as broken, an error points to the wrong place, or writing the file back loses numbers or changes values that should be untouched.

- [x] `CORE-E3` | CRITICAL | Detection rules: load the shipped rules and lexicon, pattern detectors with checksum validators, custom terms, and overlap resolution (branch: `phase/core-e3`)

  > Test: In a Node shell, compile the shipped rules and confirm `detectText('Card 4111 1111 1111 1111', { R })` returns one CARD_NUMBER finding with confidence `high`.

  **Entry Criteria:**
  `CORE-E2` complete

  **Exit Criteria:**
  `src/engine/rules.js` exports `CONF_RANK` and `compileRules`, and `src/engine/detect.js` exports `luhnValid`, `cardBrand`, `ibanMod97`, `abaValid`, `detectPatterns`, `detectTerms`, `resolveOverlaps`, `detectText`, and `looksNonEnglish`, each exactly as the PRD section Detection states. Every regular expression comes from `fixtures/rules-v1.json` through `new RegExp(source, flags)`, and every validator named there is implemented. `src/engine/names.js` exists and exports `detectNames(text, R, knownNames)`, which returns an empty list until CORE-E4; `detectText` already includes its results.

  **TDD Requirements:**
  - `tests/core-e3-patterns.spec.js`: The test runs in Node without a browser page, imports the modules it needs from `src/engine/` directly, and reads the fixtures it needs with `fs`. `compileRules` on the shipped files gives `version` `2026.12.1`, 20 catalog entries in file order with `priority` 0 to 19, 35 compiled patterns, and lexicon sets of 3,033, 5,003, 111, and 10,713 entries; it throws for `{}`. `luhnValid('4111111111111111')` is true and `luhnValid('4111111111111112')` is false; `cardBrand` gives `Visa` for `4111111111111111`, `American Express` for `378282246310005`, `Mastercard` for `2221000000000009`, and null for `1234567890123452`; `ibanMod97('GB82WEST12345698765432')` is true and `ibanMod97('GB00WEST12345698765432')` is false; `abaValid('021000021')` is true and `abaValid('123456789')` is false. Every entry of `detect` in `fixtures/reference-values.json` gives exactly its `expect` from `detectText(text, { R })` (type, value, start, end, and confidence, in order), and every entry of `terms` gives its `expect` from `detectText(text, { R, terms })`. From three overlapping candidates, `resolveOverlaps` keeps the one with higher confidence, then the longer one, then the earlier catalog type. `detectPatterns` on a 1 MB string of digits, spaces, and dashes returns in under 5 seconds. `looksNonEnglish('', R)` is false.

  **Done Criteria:**
  - [ ] `compileRules` building every pattern from the rules file
  - [ ] Validators `nanp`, `ukphone`, `ipv6`, `card`, `cardNearMiss`, `iban`, `aba`, `ssn`, `password`, `passwordIs`, and `address`
  - [ ] `detectPatterns` with capture-group spans and validators
  - [ ] `detectTerms` with whole-phrase, case-insensitive matching
  - [ ] `resolveOverlaps` with the PRD ordering
  - [ ] `detectText` and `looksNonEnglish`
  - [ ] `detectNames` placeholder wired into `detectText`
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Simple PII finds emails, phone numbers, card and bank numbers, government IDs, passwords and keys, addresses, and dates of birth in text, and checks card and bank numbers with their checksums.
  - **How we'll check:** run `npx playwright test tests/core-e3-patterns.spec.js`, expect exit code 0; the test compiles the shipped rules in Node, checks the checksum helpers, runs every detection and term case from the reference values, and asserts exact types, values, offsets, and confidences.
  - **If this fails, the user sees:** Card numbers, emails, or other sensitive values are missed, or ordinary numbers such as order IDs are flagged as card numbers.

- [x] `CORE-E4` | CRITICAL | Person names: tokens, cue phrases, sign-off lines, known names from name columns, and lexicon pairs with the place-name guard (branch: `phase/core-e4`)

  > Test: In a Node shell, confirm `detectText('Hi Jane, thanks.', { R })` returns one NAME finding `Jane` with confidence `high`.

  **Entry Criteria:**
  `CORE-E3` complete

  **Exit Criteria:**
  `src/engine/names.js` exports `tokenize`, `isTitle`, `knownNameSets`, and `detectNames`, implementing the four rules of the PRD section Person Names exactly, with the methods and labels it lists. `detectText` includes the name candidates in overlap resolution.

  **TDD Requirements:**
  - `tests/core-e4-names.spec.js`: The test runs in Node without a browser page, imports the modules it needs from `src/engine/` directly, and reads the fixtures it needs with `fs`. `tokenize("Jane's O'Brien McDonald Jean-Luc")` gives the tokens `Jane` (offsets 0 to 4), `O'Brien`, `McDonald`, and `Jean-Luc` with keys `jane`, `obrien`, `mcdonald`, and `jeanluc`; `isTitle` is true for `O'Brien` and false for `JANE` and `J`. Every entry of `names` in `fixtures/reference-values.json` gives exactly its `expect` from the NAME findings of `detectText(text, { R })`, and every entry of `known` gives its `expect` from `detectText(text, { R, knownNames: known })`. Every entry of `detect` still gives its `expect`, so the name rules add no false names there. Running `detectText` on the text of `fixtures/samples/support-tickets.csv` 100 times takes under 3 seconds.

  **Done Criteria:**
  - [ ] Tokenizer with possessives and keys
  - [ ] Cue-phrase rule with its six groups and their confidences
  - [ ] Sign-off line rule
  - [ ] Known-name rule with full names in any case and risky parts
  - [ ] Lexicon pair and single rules with the place-name guard
  - [ ] Name methods and labels as listed in the PRD
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Simple PII finds people's names in free text from greetings, sign-offs, titles, phrases such as "spoke to", common first names, and names already listed in the file, without flagging words like "Will" at the start of a sentence.
  - **How we'll check:** run `npx playwright test tests/core-e4-names.spec.js`, expect exit code 0; the test runs the tokenizer and every name and known-name case from the reference values in Node, asserts exact spans and confidences, and re-runs the detection cases to show no new false names.
  - **If this fails, the user sees:** Names in greetings or signatures are missed, or ordinary words and place names are flagged as names.

- [x] `CORE-E5` | CRITICAL | Columns and scanning: header and value classification, header-row guess, datasets of every kind, chunked text, decisions, and sliced scanning with cancel (branch: `phase/core-e5`)

  > Test: In a Node shell, load `fixtures/samples/support-tickets.csv` with `loadDataset` and confirm `scanDataset` reports 119 findings.

  **Entry Criteria:**
  `CORE-E4` complete

  **Exit Criteria:**
  `src/engine/columns.js` exports `normalizeHeader`, `isEmptyValue`, `matchHeader`, `nameShape`, `coveredBy`, `sampleValues`, `classifyColumn`, and `guessHeader`, and `src/engine/scan.js` exports `loadDataset`, `tableShape`, `classify`, `decisionKey`, `textChunks`, `scanDataset`, and `scanAsync`, exactly as the PRD sections Columns and Fields and Scanning state.

  **TDD Requirements:**
  - `tests/core-e5-scan.spec.js`: The test runs in Node without a browser page, imports the modules it needs from `src/engine/` directly, and reads the fixtures it needs with `fs`. Every entry of `header`, `columns`, and `language` in `fixtures/reference-values.json` gives its expected result from `guessHeader`, `classifyColumn` (mode and confidence), and `looksNonEnglish`. For each of the four samples, `loadDataset` gives the PRD kind and `scanDataset(ds, {}, R)` gives the values in `samples.<key>`: column names and modes, findings per type (`counts`), and the pending list (id, type, value, row, col) in order. For tickets, `modes: { 8: 'SKIP' }` gives 95 findings with 38 NAME; `terms: [{ text: 'SPRING25', type: 'TERM' }, { text: 'jdoe84', type: 'ID' }]` gives the term findings ID `jdoe84` (row 4, col 7) and TERM `SPRING25` (row 22, col 7) with confidence `manual`; `decisions` keyed by `decisionKey` that apply the near-miss card and ignore `Dallas`, plus `ignored` holding `NAME` + `\u0000` + `austin`, give those three the statuses `applied`, `ignored`, and `ignored`. The email sample repeated 600 times (645,600 characters, 3 chunks from `textChunks`) gives 11,400 findings. `loadDataset` returns the error `UNCLOSED_QUOTE` with line 2 for `a,b\n"open,1\n` and `BAD_JSON` with line 1 and column 7 for `{"a": }` (as `x.json`), each with the decoded text. `scanAsync` with `sliceRows: 5` and `sliceLiterals: 7` gives the same ids, types, offsets, rows, columns, and statuses as `scanDataset` for every sample, calls `onProgress` with increasing fractions ending at 1, and rejects with `code` `CANCELLED` when its signal is aborted after the first progress call.

  **Done Criteria:**
  - [ ] Header matching with strong, weak, and excluded phrases
  - [ ] Value tests and value-only classification
  - [ ] `guessHeader`
  - [ ] `loadDataset` for CSV, TSV, JSON, JSON Lines, and text, with errors and warnings
  - [ ] Table, JSON, and chunked text scanning with known names and terms
  - [ ] Statuses from confidence, decisions, and the ignored set
  - [ ] `scanAsync` with slices, progress, and cancel
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Simple PII decides which columns hold names, emails, phone numbers, and other personal data, scans everything else as text, and checks big files in slices that can be cancelled.
  - **How we'll check:** run `npx playwright test tests/core-e5-scan.spec.js`, expect exit code 0; the test runs the classification and language cases from the reference values and scans all four samples in Node, asserting exact column modes, counts by type, and pending items, plus the skip, term, decision, chunking, error, and cancel cases.
  - **If this fails, the user sees:** Columns are classified wrongly, findings are missing or duplicated, or a big scan cannot be stopped.

- [x] `CORE-E6` | CRITICAL | Treatments, placeholders, cleaned output, restore, report, and the export gate (branch: `phase/core-e6`)

  > Test: In a Node shell, clean the tickets sample with default treatments and confirm row 1's Description ends with `Thanks, [NAME_2]`.

  **Entry Criteria:**
  `CORE-E5` complete

  **Exit Criteria:**
  `src/engine/treat.js` exports `normalizeValue`, `createSession`, `reserveFrom`, `placeholderFor`, `assignPlaceholders`, `keepLast4`, `maskValue`, `removeText`, `replacementFor`, `treatmentOf`, `renderString`, and `renderDataset`; `src/engine/restore.js` exports `restoreText` and `restoreDocument`; and `src/engine/report.js` exports `sha256Hex`, `baseName`, `cleanName`, `reportName`, `summarize`, `canExport`, `countsByType`, `buildReport`, and `reportMarkdown`; all exactly as the PRD sections Types and Treatments, Review Rules, Export and Report, and Restore and Restore Key state.

  **TDD Requirements:**
  - `tests/core-e6-treat.spec.js`: The test runs in Node without a browser page, imports the modules it needs from `src/engine/` directly, and reads the fixtures it needs with `fs`. Every entry of `masks`, `normalize`, `render`, `restore`, and `restoreDocument` in `fixtures/reference-values.json` gives its `expect`; the `placeholders` entry, with its `reserved` tokens added to a new session first, gives each `expect` in order (null for CARD_NUMBER). For each sample, `reserveFrom`, `scanDataset`, `assignPlaceholders`, and `renderDataset` with default treatments in a new session give: for the CSV samples, the rows in `samples.<key>.cleanedRows` at their indexes (parsing the output with `parseCsv`); for the text and JSON Lines samples, exactly `cleanedText`; the first 12 session placeholders equal to `placeholders`; `placeholdersIssued` placeholders in the session and `placeholdersInOutput` in the output; `summarize` equal to `summary`; and `restoreDocument` of the output with the session's map restoring `placeholdersInOutput` with no unknown tokens. `treatmentOf('CARD_NUMBER', { CARD_NUMBER: 'placeholder' }, R)` is `mask`. Tickets cleaned with `{ NAME: 'keep' }` keep every name. `canExport` for tickets is `{ ok: false, mustDecide: 1 }`, and `{ ok: true, mustDecide: 0 }` once the near-miss card is applied. `buildReport` for tickets (now `2026-03-02T09:00:00.000Z`, hashes from `sha256Hex`) has every PRD field, `summary` equal to the sample summary, `types` in catalog order, 11 `columns`, and `notChecked` and `notice` from the rules file, and `JSON.stringify` of it contains no detected value of 4 or more characters; `reportMarkdown` of it starts with `# Simple PII report: support-tickets.csv` and contains `## Files`, `## Summary`, `## By type`, `## Columns`, `## Not checked`, and `## Before you share`. `sha256Hex('abc')` is `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`, `cleanName('a.b.csv')` is `a.b-clean.csv`, `cleanName('notes')` is `notes-clean.txt`, and `reportName('support-tickets.csv', 'md')` is `support-tickets-report.md`.

  **Done Criteria:**
  - [ ] Normalization and a session placeholder registry that skips reserved tokens
  - [ ] Masks, remove texts, and allowed-treatment enforcement
  - [ ] `renderString` and `renderDataset` for every kind
  - [ ] `restoreText` and structure-aware `restoreDocument`
  - [ ] `summarize`, `canExport`, and `countsByType`
  - [ ] `buildReport` and `reportMarkdown` with no personal values
  - [ ] Hashing and file naming
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Every finding can become a placeholder, a mask, a removal note, or stay as it is, the cleaned files and the report match the reference values, and placeholders can be put back.
  - **How we'll check:** run `npx playwright test tests/core-e6-treat.spec.js`, expect exit code 0; the test runs every treatment, render, and restore case from the reference values in Node, cleans all four samples and compares them with the published rows and text, and checks the report fields, the export gate, hashing, and file names.
  - **If this fails, the user sees:** The cleaned file changes the wrong values, the same person gets different placeholders, placeholders cannot be put back, or the report includes personal data.

- [x] `UI-E1` | HIGH | Clean data, part 1: first-visit notice, file list, stepper, drop zone, file picker, paste dialog, four samples, load errors and warnings, scan progress, and the data control surface (branch: `phase/ui-e1`)

  > Test: Open http://localhost:4111/ in a fresh browser profile, acknowledge the notice, click the Support tickets sample, and confirm the file shows under Your files and the Review step opens.

  **Entry Criteria:**
  `CORE-E6` complete

  **Exit Criteria:**
  The Clean data screen and its dialogs from the PRD section Web UI exist with their test ids and exact copy: `notice-modal` (not in test mode), `file-list` with `file-item`, `file-remove`, and `add-another`, the `stepper` with `check-badge`, the Add step (`dropzone`, `choose-file`, the hidden `file-input` with multiple selection, `paste-open`, the four sample cards, `trust-strip`, `load-error`, `open-as-text`, and `load-note`), `paste-dialog`, the scan progress overlay, and the Review step's `file-bar` with the shape, encoding, and `file-warnings` (the rest of Review comes in UI-E2). Files load through `loadDataset` and `scanAsync` and get placeholders from the tab's session; errors and warnings show the exact PRD messages; a successful load selects the file and opens Review. `window.__pii` gains `reset`, `loadText`, `loadSample`, `datasets`, `active`, `select`, `summary`, `detections`, `columns`, and `placeholders`.

  **TDD Requirements:**
  - `tests/ui-e1-add.spec.js`: Notice: a fresh context opening `http://localhost:4111/` (no test parameter) shows `notice-modal` with the title and the three paragraphs of `notices.notice` in order; pressing Tab six times keeps focus inside it; Escape leaves it open; `notice-ack` closes it and sets `localStorage['simple-pii:notice:v1']` to `1`; after a reload it does not show. Everything else opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error. The Add step shows `dropzone`, `choose-file`, `paste-open`, the four sample cards with their PRD titles, and `trust-strip` with its three exact lines. Clicking `sample-tickets` produces a `file-item` named `support-tickets.csv` within 10 seconds, `step-review` gets `aria-current="step"`, `file-bar` contains `support-tickets.csv` and `24 rows · 11 columns`, `__pii.datasets()` equals `[{ id: 'f1', name: 'support-tickets.csv', kind: 'csv', rows: 24, columns: 11 }]`, `__pii.summary().detected` is 119, and `__pii.summary().byType.EMAIL` is 26. `setInputFiles` on `file-input` with the customer sample's bytes named `customer-list.csv` adds a second `file-item` and makes it active (`__pii.summary().detected` 102), and clicking the first `file-item` makes tickets active again (119). `paste-open` opens `paste-dialog` with `paste-submit` disabled; after typing `Hi Jane, call me at 312-555-0148.` and clicking `paste-submit`, a text file `pasted-text.txt` loads with the findings NAME `Jane` and PHONE `312-555-0148`. Through `file-input`, `budget.xlsx`, `scan.pdf`, `photo.png`, `clip.mp4`, and `files.zip` (3 bytes each), an empty `empty.csv`, and a 26,214,401-byte `big.csv` each show their exact PRD message in `load-error` (the size as `25.0 MB`) and add no file; `broken.csv` with `a,b\n"open,1\n` shows the UNCLOSED_QUOTE message for line 2 with `open-as-text`, which loads it as a text file; `broken.json` with `{"a": }` shows the BAD_JSON message containing `Unexpected character "}" (line 1, column 7)`; and `latin.csv` with the bytes `6E 61 6D 65 0A 63 61 66 E9 0A` loads with the NOT_UTF8 message in `file-warnings`. `file-remove` on a file removes it. `__pii.reset()` empties `file-list` and shows the Add step, after which `__pii.loadText('x.csv', 'a,b\n1,2\n')` resolves to `{ id: 'f1', kind: 'csv', rows: 1, columns: 2 }`. At a 900×800 viewport the Add step does not scroll sideways (`scrollWidth` at most `clientWidth`), and pressing `x`, `F2`, and Escape on the Add step changes nothing.

  **Done Criteria:**
  - [ ] First-visit notice with focus trap and the stored acknowledgement
  - [ ] File list with selection and removal
  - [ ] Stepper with the pending-count badge
  - [ ] Drop zone, file picker with multiple files, and paste dialog
  - [ ] Four sample cards and the trust strip
  - [ ] Exact load errors, warnings, and the open-as-plain-text fallback
  - [ ] Scan progress overlay and the file bar
  - [ ] `window.__pii` data methods
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A visitor sees a short notice about using the tool at work, then drops a file, picks one, pastes text, or opens one of four samples, and gets a clear message for files the tool can't read.
  - **How we'll check:** run `npx playwright test tests/ui-e1-add.spec.js`, expect exit code 0; the test acknowledges the first-visit notice in a fresh context, loads samples, uploads files and pasted text, triggers every load error and warning, and asserts the exact messages, the file list, the Review step, and the values `window.__pii` reports.
  - **If this fails, the user sees:** The notice never shows or never goes away, a sample or file does not load, or an unreadable file shows no message.

- [x] `UI-E2` | HIGH | Review, part 1: findings panel with treatments, columns panel, table preview with highlights, original and cleaned views, paging, row filter, and header and delimiter controls (branch: `phase/ui-e2`)

  > Test: Load the Support tickets sample, switch the Email address treatment to Mask, and confirm the Requester Email cells read like `m***@example.com` in the Cleaned view.

  **Entry Criteria:**
  `UI-E1` complete

  **Exit Criteria:**
  The Review step shows the PRD `file-bar` controls (`delimiter-select`, `header-toggle`, `language-warning`), `findings-panel` (`findings-summary`, one `type-row` per type with `type-count`, `treatment-select` limited to allowed options, `type-lock` on restricted types, and `type-example`, or `no-findings`), `columns-panel` with `column-row`, `column-chip`, and `column-mode`, `coverage-note`, the toolbar (`view-original`, `view-clean`, `filter-changed`, `go-export`), and the `grid` table with highlights (`hl`) and cleaned chips (`out`), 50 rows per page with `page-prev`, `page-next`, and `page-info`. Treatment, column-mode, header, and delimiter changes update the findings, the preview, and `window.__pii`, which gains `treatments`, `setTreatment`, `setColumnMode`, and `output`.

  **TDD Requirements:**
  - `tests/ui-e2-review-table.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error and loads the tickets sample with `__pii.loadSample('tickets')`. `findings-summary` reads `119 items in 17 types`; the `type-row` elements list the types of `samples.tickets.counts` in catalog order with those counts in `type-count`; CARD_NUMBER's `treatment-select` offers exactly Mask and Remove and its row shows `type-lock`; EMAIL's `type-example` reads `maria.gonzalez@example.com → [EMAIL_1]`. In the Original view `grid` shows 24 data rows, `page-info` reads `Rows 1–24 of 24`, there are 119 `hl` marks of which 3 have `data-status="pending"`, and the cell with `data-row="1"` and `data-col="7"` holds marks with `data-type` CARD_NUMBER, CARD_EXPIRY, CARD_CVV, and NAME. After `view-clean` that cell's text equals `samples.tickets.cleanedRows['1'][7]`; choosing Mask in EMAIL's `treatment-select` makes cell (1, 4) read `m***@example.com` and `__pii.treatments().EMAIL` `mask`, and Placeholder makes it `[EMAIL_1]` again. `columns-panel` lists 11 `column-row` entries whose `column-chip` reads `Person name` for Requester and Agent, `Email address` for Requester Email, `Phone number` for Phone, and `Scanned as text` for the rest; setting Agent's `column-mode` to Skip makes `__pii.summary().detected` 95 with no `hl` in column 8, and Automatic brings back 119. `__pii.loadText('f.csv', 'id,note\n1,hello\n2,call 312-555-0148\n3,fine\n')` with `filter-changed` checked leaves 1 visible row. A 120-row CSV loaded with `loadText` shows `Rows 1–50 of 120`, then `Rows 51–100 of 120` and `Rows 101–120 of 120` after `page-next`, which is then disabled. `jane@example.com,Jane\nbob@example.com,Bob\n` loads with `header-toggle` unchecked and 4 findings (2 EMAIL, 2 NAME), and checking `header-toggle` leaves 1 row. `a;b\n1;2\n` loads with Semicolon in `delimiter-select`, and choosing Comma leaves 1 column. Every `hl` has `tabindex="0"` and `role="button"`. At 1280×800 the findings panel's left edge is left of the grid's, and at 900×800 the page does not scroll sideways.

  **Done Criteria:**
  - [ ] File bar with the delimiter and header controls and the language warning
  - [ ] Findings panel with counts, allowed treatments, locks, and examples
  - [ ] Columns panel with chips and modes
  - [ ] Coverage note
  - [ ] Table preview with highlights, the cleaned view, paging, and the row filter
  - [ ] `window.__pii` treatment, column, and output methods
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** After a file loads, the person sees every finding highlighted in the table and listed by type, picks how each type changes, sets how each column is handled, and switches to the cleaned view.
  - **How we'll check:** run `npx playwright test tests/ui-e2-review-table.spec.js`, expect exit code 0; the test loads the tickets sample and small CSVs through `window.__pii`, reads the findings panel, columns panel, grid marks, and cleaned cells, changes treatments, column modes, the header setting, and the delimiter, pages through a 120-row file, and asserts exact counts, texts, and layout positions.
  - **If this fails, the user sees:** Findings are missing from the table or the panel, changing a treatment does not change the cleaned view, or the table cannot be paged.

- [x] `UI-E3` | HIGH | Review, part 2: document preview for text and JSON, side-by-side view, finding details popover, and not-sensitive decisions (branch: `phase/ui-e3`)

  > Test: Load the Email thread sample, open Side by side, and click the highlighted card number to confirm a details popover explains why it was flagged.

  **Entry Criteria:**
  `UI-E2` complete

  **Exit Criteria:**
  Text, JSON, and JSON Lines files show in the `doc` preview with marks in the right places (inside JSON string literals as displayed), `view-split` shows `doc-original` and `doc-clean`, and clicking any mark or pressing Enter on it opens `det-popover` with `det-type`, `det-method`, `det-confidence`, `det-becomes`, `det-apply`, `det-ignore` (with the restricted wording for restricted types), `det-ignore-all`, and `det-close`, as the PRD describes. Decisions update statuses, the findings panel, the preview, and the summary; `window.__pii` gains `decide` and `ignoreEverywhere`.

  **TDD Requirements:**
  - `tests/ui-e3-review-doc.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error. With the email sample loaded, `doc` contains the whole file text and 19 `hl` marks; `view-split` shows `doc-original` and `doc-clean`, and the text of `doc-clean` equals `samples.email.cleanedText`. With the chats sample, `doc` shows the JSON Lines text with 37 marks, the mark for `Laura Chen` has exactly that text, and the cleaned view's text equals `samples.chats.cleanedText`. With tickets, clicking the `Dallas` mark opens `det-popover` with `det-type` `Person name`, `det-method` `Found by: common first name that is also an ordinary word`, `det-confidence` `Confidence: Low`, and `det-becomes` `Not changed unless you choose Change it`; `det-ignore` sets that finding's status to `ignored` and makes `__pii.summary()` report `keptByYou` 1 and `leftForReview` 1; reopening it and choosing `det-apply` sets it to `applied`. The near-miss card's popover shows `det-ignore` reading `Not a real card or bank number`. Pressing `x` with a popover open changes nothing, and Escape closes it. After `__pii.loadText('e.txt', 'Email a@example.com or A@EXAMPLE.COM again a@example.com')`, `det-ignore-all` on the first mark sets all three findings to `ignored` and `__pii.output()` equals the input. Focusing a mark with the keyboard and pressing Enter opens its popover.

  **Done Criteria:**
  - [ ] Document preview for text and JSON with marks in the right places
  - [ ] Side-by-side original and cleaned text
  - [ ] Details popover with method, confidence, and outcome
  - [ ] Change it, Not sensitive, and Not sensitive anywhere
  - [ ] Keyboard opening and closing of the popover
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Text and JSON files show with their findings highlighted in place, the person can compare the original and cleaned text side by side, and clicking a highlight explains why it was flagged and lets them mark it not sensitive.
  - **How we'll check:** run `npx playwright test tests/ui-e3-review-doc.spec.js`, expect exit code 0; the test loads the email, chat, and tickets samples, compares the document and cleaned texts with the reference values, opens the details popover on specific findings, marks findings not sensitive once and everywhere, and asserts statuses and the summary through `window.__pii`.
  - **If this fails, the user sees:** Highlights land in the wrong places in text or JSON, the details popover does not open, or marking something not sensitive does not change the cleaned output.

- [x] `UI-E4` | HIGH | Review, part 3: Check these drawer with keyboard decisions, custom terms with Mark as personal, and the export gate (branch: `phase/ui-e4`)

  > Test: Load the Support tickets sample, open Check these, press A on the card number, and confirm the Export step no longer asks for a decision.

  **Entry Criteria:**
  `UI-E3` complete

  **Exit Criteria:**
  `check-open` with `check-count`, the `check-panel` drawer with `check-item`, `check-type`, `must-decide`, `check-snippet`, `check-where`, `check-reason`, `check-apply`, `check-ignore`, and `check-empty`, keyboard handling (ArrowUp, ArrowDown, a, n, Escape), the `term-dialog` with `term-text`, `term-type`, `term-add`, `term-list`, `term-item`, `term-remove`, and `term-close`, `mark-selection` for selections in the document preview or inside one table cell, and the Export step's gate message `export-blocked` with `export-open-check` while `canExport` is false (the rest of the Export step comes in UI-E5). Terms rescan every file. `window.__pii` gains `addTerm`, `removeTerm`, `terms`, `canExport`, and `exportCleaned`, which rejects with code `EXPORT_BLOCKED` while blocked.

  **TDD Requirements:**
  - `tests/ui-e4-check.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error and loads the tickets sample. `check-count` and `check-badge` read `3`; `check-open` opens `check-panel` with 3 `check-item` entries, the first being the near-miss card with `must-decide` reading `Must decide`, a `check-snippet` that contains `4111 1111 1111 1112`, and `check-where` `Row 13 · Description`. `__pii.canExport()` is `{ ok: false, mustDecide: 1 }`, `__pii.exportCleaned()` rejects with code `EXPORT_BLOCKED`, and on the Export step `export-blocked` reads `Decide on 1 item before exporting.` and `export-open-check` opens `check-panel`. With the first item focused, pressing `x` and `F2` changes nothing; pressing `a` applies the card (`__pii.canExport().ok` becomes true and `export-blocked` is hidden), then `n` twice marks `Dallas` and `Austin` not sensitive, after which `check-empty` reads `Nothing left to check.` and `check-badge` is hidden; Escape closes the drawer. Terms: `term-open`, typing `SPRING25` with type Other, and `term-add` list it in `term-list` and add one TERM finding in row 22 whose cleaned text contains `[TERM_1]`; adding `jdoe84` as Customer or account ID gives an ID finding with placeholder `[ID_1]`; `term-remove` on `SPRING25` removes its finding. With the email sample loaded, selecting the text `Northwind Traders` inside `doc` (a DOM Range set with `page.evaluate`) shows `mark-selection`, and clicking it opens `term-dialog` with `term-text` set to `Northwind Traders`. A term added while two files are loaded applies to both.

  **Done Criteria:**
  - [ ] Check these drawer with restricted items first
  - [ ] Keyboard decisions and focus movement
  - [ ] Export gate message and `EXPORT_BLOCKED`
  - [ ] Term dialog with types, list, and removal
  - [ ] Mark as personal from a selection
  - [ ] Terms rescan every file
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person works through the findings the tool wasn't sure about with the keyboard, adds words that must always be hidden, and cannot export until uncertain card or bank numbers are decided.
  - **How we'll check:** run `npx playwright test tests/ui-e4-check.spec.js`, expect exit code 0; the test loads the tickets and email samples, works the Check these drawer with keyboard keys, asserts the export gate through `window.__pii` and the Export step message, adds and removes terms, and selects text to start a term, checking exact counts, texts, and placeholders.
  - **If this fails, the user sees:** Uncertain card numbers can be exported without a decision, the Check these list ignores the keyboard, or added terms are not hidden.

- [x] `UI-E5` | HIGH | Export: summary, kept items, before-you-share box, work reminder, cleaned download and copy, JSON and Markdown reports, and toasts (branch: `phase/ui-e5`)

  > Test: Load the Customer list sample, open Export, download the cleaned file, and confirm it is named `customer-list-clean.csv` and the report downloads next to it.

  **Entry Criteria:**
  `UI-E4` complete

  **Exit Criteria:**
  The Export step shows `export-summary` with `export-type` rows, `export-kept`, `residual-risk`, `work-reminder`, `download-clean`, `copy-clean`, `download-report-json`, `download-report-md`, `report-preview`, and `toast`, with the PRD copy. Downloads use `exportCleaned`, `encodeText` (keeping a byte order mark), `cleanName`, `buildReport`, `reportMarkdown`, and `reportName`; the report time comes from `now` in test mode. Copying uses the clipboard with the `execCommand` fallback and sets `window.__pii.lastCopied`. The export buttons are disabled while export is blocked. `window.__pii` gains `report`.

  **TDD Requirements:**
  - `tests/ui-e5-export.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error and loads the tickets sample. While blocked, `download-clean`, `copy-clean`, `download-report-json`, and `download-report-md` are disabled. After `__pii.decide` applies the near-miss card and ignores `Dallas` and `Austin`, `export-summary` starts with `We'll change 117 of 119 items in support-tickets.csv.`, `export-kept` reads `Kept as they are: 2 (0 not sure, 2 you chose to keep).`, `residual-risk` lists every `notices.notChecked` item, and `work-reminder` contains `notices.workReminder`. `download-clean` downloads `support-tickets-clean.csv` whose bytes are the UTF-8 of `__pii.output()`, whose row 13, column 7 reads `My card number **** **** **** 1112 was declined again.`, and in which every cell without an applied finding equals the original cell; `toast` reads `Downloaded support-tickets-clean.csv`. `copy-clean` sets `__pii.lastCopied` to the output and `toast` to `Cleaned text copied.`. `download-report-json` downloads `support-tickets-report.json` with `generatedAt` `2026-03-02T09:00:00.000Z`, `input.sha256` equal to the SHA-256 of the fixture file, `output.name` `support-tickets-clean.csv`, `output.sha256` equal to the SHA-256 of the downloaded cleaned bytes, `summary` `{ detected: 119, changed: 117, keptByYou: 2, leftForReview: 0, mustDecide: 0, terms: 0 }`, and none of `Maria Gonzalez`, `maria.gonzalez@example.com`, `4111 1111 1111 1111`, `Summer2024!`, or `123-45-6789` in its text; `download-report-md` downloads `support-tickets-report.md` starting with `# Simple PII report: support-tickets.csv` and containing `## Not checked` and every notice paragraph. The chats sample (one item left for review, nothing to decide) exports `chat-transcripts-clean.jsonl` equal to `samples.chats.cleanedText`. A CSV loaded with a UTF-8 byte order mark downloads with one. Pasting the text of the first `language` entry of the reference values shows `notices.languageWarning` in `language-warning`, in `residual-risk`, and in the JSON report's `warnings`. Only the document request is made during the whole test.

  **Done Criteria:**
  - [ ] Export summary and kept-items line
  - [ ] Before-you-share box and work reminder
  - [ ] Cleaned-file download through `exportCleaned`, with byte order marks kept
  - [ ] Copy with fallback and `lastCopied`
  - [ ] JSON and Markdown report downloads with the PRD names
  - [ ] Report preview and toasts
  - [ ] Buttons disabled while blocked
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person sees exactly what will change, downloads the cleaned file or copies it for an AI tool, and gets a report without any personal data in it.
  - **How we'll check:** run `npx playwright test tests/ui-e5-export.spec.js`, expect exit code 0; the test decides the pending tickets through `window.__pii`, reads the Export step's summary and notices, captures the cleaned-file and report downloads and the copied text, and asserts exact file names, contents, hashes, and the absence of personal values in the reports.
  - **If this fails, the user sees:** The cleaned file differs from what Review showed, the report includes personal data or wrong counts, or the Export buttons work while a decision is pending.

- [x] `UI-E6` | HIGH | Restore screen: placeholders from this tab, pasted text and files, unknown placeholders, warning, and copy (branch: `phase/ui-e6`)

  > Test: Load the Email thread sample, go to Restore, paste `Hi [NAME_2]`, and confirm it becomes `Hi Priya`.

  **Entry Criteria:**
  `UI-E5` complete

  **Exit Criteria:**
  `screen-restore` shows the PRD explanation, `restore-warning`, `map-session` with the tab's count, `restore-input`, `restore-run`, `restore-output`, `restore-stats`, `restore-unknown`, `restore-copy`, and `restore-file`, whose restored file downloads as `<base>-restored.<ext>` through `restoreDocument`. The key controls (`map-key`, `key-file`, `key-pass`, `key-unlock`, `key-status`) come in AUTH-E1. `window.__pii` gains `restore`.

  **TDD Requirements:**
  - `tests/ui-e6-restore.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error. With no files loaded, `map-session` reads `This tab: 0 placeholders`, and restoring `Hello [NAME_1]` leaves it unchanged with `restore-unknown` reading `Not found: [NAME_1]`. After loading the email sample, `map-session` reads `This tab: 10 placeholders`; restoring `Hi [NAME_2], we refunded the card. Call [PHONE_1]. [NAME_9]` gives `restore-output` text `Hi Priya, we refunded the card. Call +44 7700 900123. [NAME_9]`, `restore-stats` `Restored 2 placeholders.`, and `restore-unknown` `Not found: [NAME_9]`, the same text as `__pii.restore(...)`; `restore-warning` equals `notices.restoreWarning`; and `restore-copy` sets `__pii.lastCopied` to the restored text. After also loading the tickets sample, giving `restore-file` the tickets output (`__pii.output` of that file) named `support-tickets-clean.csv` downloads `support-tickets-clean-restored.csv` whose row 1 has Requester `Maria Gonzalez`, Requester Email `maria.gonzalez@example.com`, and a Description ending with `Thanks, Maria`, and which has as many rows as the original; restoring the chats sample's cleaned output as `chat-transcripts-clean.jsonl` gives a file in which every line is valid JSON and line 1 has `customer.name` `Laura Chen`.

  **Done Criteria:**
  - [ ] Restore screen with explanation and warning
  - [ ] Session map count
  - [ ] Pasted-text restore with stats and unknown placeholders
  - [ ] Structure-aware file restore and download
  - [ ] Copy of the restored text
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person pastes an AI's reply that uses placeholders, or adds a cleaned file, and gets the original names and details back, with a reminder that the result is personal data again.
  - **How we'll check:** run `npx playwright test tests/ui-e6-restore.spec.js`, expect exit code 0; the test loads samples, restores pasted text and cleaned CSV and JSON Lines files on the Restore screen, and asserts the exact restored text, counts, unknown placeholders, and downloaded file contents.
  - **If this fails, the user sees:** Placeholders are not replaced, unknown placeholders are not reported, or a restored file is no longer valid CSV or JSON.

- [x] `AUTH-E1` | HIGH | Encrypted restore key: PBKDF2 and AES-GCM in the engine, the Save restore key dialog, and unlocking a key on the Restore screen (branch: `phase/auth-e1`)

  > Test: Load a sample, save a restore key with a 12-character passphrase, open a new private window, unlock the key on the Restore screen, and confirm a pasted `[NAME_1]` is restored.

  **Entry Criteria:**
  `UI-E6` complete

  **Exit Criteria:**
  `src/engine/keyfile.js` exports `encryptKey` and `decryptKey` exactly as the PRD section Restore and Restore Key states, using only WebCrypto. The Export step's `save-key-open` opens `key-dialog` (`key-pass-1`, `key-pass-2`, `key-error`, `key-save`, `key-cancel`), which downloads `simple-pii-restore-key.json` and marks the session so later reports have `restoreKeySaved: true`. The Restore screen gains `map-key`, `key-file`, `key-pass`, `key-unlock`, and `key-status` with the PRD messages; an unlocked key becomes the selected map.

  **TDD Requirements:**
  - `tests/auth-e1-key.spec.js`: In Node, `encryptKey([['[NAME_1]', 'Jane Doe']], 'correct horse battery', { iterations: 1000, now: '2026-03-02T09:00:00.000Z' })` gives JSON with `format`, `version` 1, `createdAt`, `kdf` (`PBKDF2`, `SHA-256`, 1000, and a base64 salt of 16 bytes), `cipher` (`AES-GCM` and a base64 IV of 12 bytes), and `data`, and the text does not contain `Jane Doe`; `decryptKey` with the same passphrase returns the entries; a wrong passphrase rejects with code `BAD_PASSPHRASE`; `'{"x":1}'` and `'nope'` reject with `NOT_A_KEY`; two encryptions of the same entries differ. In the browser the test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error, loads the tickets sample, and decides its three pending items. On the Export step `save-key-open` opens `key-dialog`; with `key-pass-1` set to `short`, `key-error` reads `Use at least 12 characters.` and `key-save` is disabled; with `correct horse battery` and a different `key-pass-2` it reads `The passphrases don't match.`; with both equal, `key-save` downloads `simple-pii-restore-key.json` within 20 seconds, `toast` reads `Restore key saved.`, the file decrypts in Node with that passphrase to entries equal to `__pii.placeholders()` (73 entries, none for a restricted type), and `__pii.report()` then has `restoreKeySaved` true. In a second, fresh context the test opens the Restore screen: `map-key` is disabled; `key-file` with the downloaded key and a wrong `key-pass` gives `key-status` `That passphrase doesn't unlock this key.`; the right one gives `Unlocked 73 placeholders from simple-pii-restore-key.json.` and selects `map-key`; restoring `Thanks [NAME_1]` gives `Thanks Maria Gonzalez`; and a file `rules.json` containing `{}` gives `This isn't a Simple PII restore key.`

  **Done Criteria:**
  - [ ] `encryptKey` and `decryptKey` with PBKDF2-SHA-256 and AES-256-GCM
  - [ ] Save restore key dialog with passphrase rules
  - [ ] `restoreKeySaved` in later reports
  - [ ] Unlocking a key on the Restore screen with clear messages
  - [ ] Choosing between the tab's map and an unlocked key
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person saves an encrypted restore key with a passphrase and uses it in a later session to put original values back.
  - **How we'll check:** run `npx playwright test tests/auth-e1-key.spec.js`, expect exit code 0; the test round trips keys in Node with right and wrong passphrases, saves a key through the dialog after checking its validation messages, decrypts the downloaded file, and unlocks it in a fresh browser context to restore a placeholder.
  - **If this fails, the user sees:** A restore key cannot be saved, a saved key does not unlock with the right passphrase, or a key opens with a wrong one.

- [x] `UI-E7` | MEDIUM | Remembered choices and team rules: settings dialog, saved treatments and column modes, rules file export and import, and clearing saved data (branch: `phase/ui-e7`)

  > Test: Change the Email address treatment to Mask, reload the page, and confirm Email address is still set to Mask.

  **Entry Criteria:**
  `AUTH-E1` complete

  **Exit Criteria:**
  The header's `settings-open` opens `settings-dialog` with `remember-toggle` (on by default), `rules-export`, `rules-include-terms`, `rules-import`, `rules-status`, `clear-saved`, and `settings-close`. While remembering is on, treatment and column-mode changes are saved to `simple-pii:choices:v1` without any values; saved treatments apply on load, and saved column modes apply to matching normalized column names with `saved-choices-note`. Exporting and importing the team rules file and clearing saved data work as the PRD section Remembered Choices and Team Rules states.

  **TDD Requirements:**
  - `tests/ui-e7-settings.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error. `settings-open` opens `settings-dialog` with `remember-toggle` checked. After loading tickets, setting EMAIL to Mask, and setting the Agent column to Skip, `localStorage['simple-pii:choices:v1']` parses to `{ treatments: { EMAIL: 'mask' }, columns: { agent: 'SKIP' } }` and contains none of the sample's values; after a reload `__pii.treatments().EMAIL` is `mask`, and loading tickets again sets Agent's mode to `SKIP` and shows `saved-choices-note` `Used your saved choices for 1 column.`. With `remember-toggle` unchecked, setting PHONE to Remove is not kept after a reload. `rules-export` downloads `simple-pii-rules.json` equal to `{ format: 'simple-pii-team-rules', version: 1, treatments: { EMAIL: 'mask' }, columns: { agent: 'SKIP' } }`; with `rules-include-terms` checked and the term `SPRING25` added, it also has `terms: [{ text: 'SPRING25', type: 'TERM' }]`. Importing a rules file with treatments `{ NAME: 'mask', CARD_NUMBER: 'placeholder' }`, columns `{ phone: 'SKIP' }`, and terms `[{ text: 'Acme', type: 'TERM' }]` shows `rules-status` `Loaded rules: 1 treatment, 1 column, 1 term.`, makes NAME `mask`, and leaves CARD_NUMBER `mask`; importing `{}` shows `That file isn't a Simple PII rules file.`. `clear-saved` removes every `simple-pii:` key, and opening `/` without the test parameter afterwards shows `notice-modal` again.

  **Done Criteria:**
  - [ ] Settings dialog in the header
  - [ ] Remembered treatments and column modes without values
  - [ ] Saved-choices note on load
  - [ ] Team rules export with optional terms
  - [ ] Team rules import with validation and the status line
  - [ ] Clearing everything saved
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person's choices are remembered on their computer without any of their data, and a team can share one rules file so everyone handles data the same way.
  - **How we'll check:** run `npx playwright test tests/ui-e7-settings.spec.js`, expect exit code 0; the test changes treatments and column modes, reloads, reads them back from the page and from `localStorage`, exports and imports rules files including invalid ones, and clears saved data, asserting exact stored objects and messages.
  - **If this fails, the user sees:** Choices are lost after a reload, personal data ends up in browser storage, or a rules file cannot be shared.

- [x] `UI-E8` | MEDIUM | About & safety, privacy check, and guided tour: what it checks and doesn't, the work checklist, security facts, version, and the five-step tour (branch: `phase/ui-e8`)

  > Test: Open About & safety, click Try to send a test request, and confirm it reports that the request was blocked.

  **Entry Criteria:**
  `UI-E7` complete

  **Exit Criteria:**
  `screen-about` has the PRD sections `how`, `checks`, `not-checked`, `work`, `security`, `privacy`, and `version`, with their content from the rules file and the PRD; `privacy-test` makes the deliberate blocked request and shows `privacy-result`; `privacy-badge` and `footer-work-link` open the right sections; `download-app` shows only over HTTP. The tour runs once after the first sample load outside test mode, with the PRD steps and texts, and stores `simple-pii:tour:v1` when finished or skipped.

  **TDD Requirements:**
  - `tests/ui-e8-about.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error and opens `#/about`. The sections `how`, `checks`, `not-checked`, `work`, `security`, `privacy`, and `version` exist; `not-checked` lists exactly `notices.notChecked` and shows `notices.noFindingsWarning`; `work` contains the three `notices.notice.paragraphs` and the five `notices.workChecklist` items; `checks` lists all 20 catalog labels; `security` contains the page's exact CSP text; `version` contains `1.0.0`, `2026.12.1`, and `lexicon-2026.12.1`; and `download-app` has `download="simple-pii.html"`. `privacy-test` shows `privacy-result` `Blocked. This page isn't allowed to connect to the internet.`, `__pii.lastViolation.directive` is `connect-src` (only in this check are console errors allowed, and only those containing `Content Security Policy`), and the request count stays 1. `privacy-badge` opens `#/about` with the `privacy` section in the viewport, and `footer-work-link` does the same for `work`. Tour: in a fresh context without the test parameter, after `notice-ack`, clicking `sample-tickets` shows `tour` with `tour-count` `1 of 5` and the first text; `tour-next` four times reaches `5 of 5`, whose button reads `Done` and closes the tour; `localStorage['simple-pii:tour:v1']` is `done`; after a reload loading a sample shows no tour; in another fresh context `tour-skip` closes it and stores `done`; and with `?test=1` loading a sample shows no tour.

  **Done Criteria:**
  - [ ] About sections with the notices, checklist, catalog, and security facts
  - [ ] Privacy check that proves the CSP blocks requests
  - [ ] Badge and footer links to the right sections
  - [ ] Offline download link over HTTP
  - [ ] Five-step tour shown once and skippable
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person reads what the tool checks and doesn't, what to send their legal or security team, and how to confirm the page can't reach the internet, and first-time visitors get a short guided tour.
  - **How we'll check:** run `npx playwright test tests/ui-e8-about.spec.js`, expect exit code 0; the test reads every About section against the rules file, runs the privacy check and asserts the CSP blocked it, follows the badge and footer links, and steps through and skips the tour in fresh contexts.
  - **If this fails, the user sees:** The About page is missing the notices or the work checklist, the privacy check reports the wrong result, or the tour never shows or keeps coming back.

- [x] `INT-E1` | HIGH | Large files: sliced scanning with progress and cancel, the large-file note, a responsive page during scans, and the truncated text preview (branch: `phase/int-e1`)

  > Test: Load a CSV of about 5 MB and confirm a progress bar fills while it is checked, the page still responds to clicks, and Cancel stops a second load.

  **Entry Criteria:**
  `UI-E8` complete

  **Exit Criteria:**
  Loading uses `scanAsync` so the page stays responsive: `scan-progress` with `aria-valuenow` and `scan-progress-text` updates after each slice, `scan-large-note` shows for files of at least 5 MB, `scan-cancel` aborts and shows `load-note`, the grid stays at 50 rows per page, and text longer than 200,000 characters shows only its first 200,000 characters in the preview with `doc-truncated`, while the export still covers the whole file.

  **TDD Requirements:**
  - `tests/int-e1-large.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error. It builds a CSV from the tickets sample's header and 1,000 copies of its 24 data rows (24,000 rows, about 4.7 MB) and loads it through `file-input`: `scan-progress` shows, its `aria-valuenow` takes at least 3 distinct values, a click on `theme-toggle` during the scan changes the root `data-theme` within 1 second, and the scan finishes within 60 seconds; then `__pii.summary()` reports `detected` 119000, `leftForReview` 2000, and `mustDecide` 1000, `page-info` reads `Rows 1–50 of 24,000`, and the grid has 50 rows. Loading the same file again and clicking `scan-cancel` after the first progress update removes `scan-progress` within 2 seconds, adds no file, and shows `load-note` `Stopped. Nothing from that file was kept.`. A generated 5,300,000-byte CSV shows `scan-large-note` `This is a large file. Checking it may take a minute.` while it loads. The email sample repeated 600 times, loaded with `__pii.loadText('long.txt', ...)`, shows `doc-truncated` `Showing the first 200,000 characters of 645,600. The whole file is cleaned when you export.`, `__pii.summary().detected` is 11400, and `__pii.output()` is as long as the full cleaned text. A CSV with a single 1 MB free-text cell finishes scanning within 20 seconds.

  **Done Criteria:**
  - [ ] Progress overlay that updates after each slice
  - [ ] Large-file note at 5 MB and above
  - [ ] Cancel that discards the file
  - [ ] Page stays responsive during scans
  - [ ] Paged grid and truncated text preview for big files
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Files of several megabytes load with a progress bar, the page keeps responding, and the person can cancel a load at any time.
  - **How we'll check:** run `npx playwright test tests/int-e1-large.spec.js`, expect exit code 0; the test loads a generated 24,000-row CSV and long texts, records the progress values, clicks during the scan, cancels a second load, and asserts the time limits, exact finding counts, the paging text, and the truncation note.
  - **If this fails, the user sees:** The page freezes on a large file, the progress bar never moves, or Cancel does not stop the load.

- [x] `INT-E2` | HIGH | End to end: full flows on every sample with zero network requests and no stored personal data, accessibility checks in both themes, resize checks, and the README (branch: `phase/int-e2`)

  > Test: Run `npm test` and confirm every Playwright test passes, then open the page, clean the Support tickets sample end to end, and restore the cleaned file.

  **Entry Criteria:**
  `INT-E1` complete

  **Exit Criteria:**
  Every sample can be loaded, reviewed, decided, exported, and restored through the UI alone, with only the document ever requested and no personal value in `localStorage`; every visible control on every screen and dialog has an accessible name; dialogs have `role="dialog"`, `aria-modal`, and a label; text contrast meets NFR-8 in both themes; the page does not scroll sideways at 900 or 1440 pixels wide; and `README.md` explains what Simple PII is, how to run it (`npm install`, `npm start`, `http://localhost:4111`, or opening `dist/index.html`), the work-use notice word for word, what it does not check, how to confirm it is offline, and how to run the tests.

  **TDD Requirements:**
  - `tests/int-e2-e2e.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request and every page and console error, and fails on any console error. Tickets through the UI only: `sample-tickets`, then `check-open` with `a` on the card and `n` on `Dallas` and `Austin`, then `step-export`, `download-clean`, and `download-report-json`; then `nav-restore`, pasting the downloaded cleaned text into `restore-input`, and `restore-run` give `restore-stats` `Restored 102 placeholders.` with `restore-unknown` hidden. The customers, email, and chats samples complete the same load, export, and restore flow with `Restored 75 placeholders.`, `Restored 15 placeholders.`, and `Restored 31 placeholders.`. Over the whole flow only the document request is made, there are no console errors, `localStorage` holds only `simple-pii:` keys, and none of its values contains `maria.gonzalez@example.com`, `Maria Gonzalez`, `4111 1111 1111 1111`, `Summer2024!`, `GB82 WEST`, or `123-45-6789`. Accessibility, on the Add step, Review with tickets (also with `det-popover`, `check-panel`, and `term-dialog` open), Export, Restore, About, and `settings-dialog`: every visible `button`, `input`, `select`, `textarea`, and `[role=button]` has a non-empty accessible name (`aria-label`, `aria-labelledby`, an associated `label`, or text), every visible `svg` has `aria-hidden="true"` or a `title`, and every open dialog has `role="dialog"`, `aria-modal="true"`, and `aria-labelledby`. In both themes, computed colors give a contrast of at least 7:1 for body text on the page background and at least 4.5:1 for `--text-2` and `--muted` on `--surface` and for the primary button's text on its background. Keyboard: from the top of the page, Tab reaches `sample-tickets`, and Enter loads it. At 900×800 and 1440×900 the Add, Review, and Export steps do not scroll sideways. `README.md` contains `# Simple PII`, `npm install`, `npm start`, `http://localhost:4111`, `dist/index.html`, every `notices.notice.paragraphs` entry word for word, and every `notices.notChecked` item. No file under `src/` contains `reference-values`.

  **Done Criteria:**
  - [ ] Full UI-only flows for all four samples
  - [ ] No network requests and no personal data in storage
  - [ ] Accessible names, dialog roles, and keyboard access
  - [ ] Contrast in both themes
  - [ ] No sideways scrolling at 900 and 1440 pixels
  - [ ] README with the notice and what is not checked
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** From any sample, the person reviews, decides, exports, and restores entirely through the page, by keyboard if they want, in either theme, while nothing leaves the tab and nothing personal is stored.
  - **How we'll check:** run `npx playwright test tests/int-e2-e2e.spec.js`, expect exit code 0; the test runs all four samples through load, decisions, export, and restore using only the UI, logs every request and console message, reads `localStorage`, checks accessible names, dialog roles, contrast, keyboard access, and sideways scrolling, and reads the README.
  - **If this fails, the user sees:** A sample cannot be cleaned and restored end to end, the page makes a network request or stores personal data, or controls cannot be used with a keyboard or screen reader.

- [x] `CORE-E7` | CRITICAL | Scanning that never freezes the page: time-sliced classification and scanning, a 6 MB file done in under a minute, progress within one second, and a Cancel that always works (branch: `phase/core-e7`)

  > Test: Load a generated 6 MB CSV and confirm the progress bar appears within one second, the page keeps responding, Cancel returns to an empty Add screen at once, and a second run finishes in under a minute.

  **Entry Criteria:**
  `INT-E2` complete

  **Exit Criteria:**
  Every stage of a scan in `src/engine/scan.js` and what it calls (column classification, known-name collection, row scanning) gives control back to the page after at most 16 ms of work, on the main thread, with no Web Worker and no change to the Content Security Policy. A seeded 6 MB, 8-column CSV scans to completion in under 60 seconds: find and remove the cause of the slowdown (work that grows with the square of the rows, patterns compiled per cell, per-cell DOM work) instead of only slicing it. `scan-progress` shows the file name and a percentage within 1000 ms of a file being added and changes at least every 1000 ms while scanning; `scan-cancel` answers a click within 1000 ms at any point and leaves no dataset behind. Findings for every shipped sample still match `fixtures/reference-values.json`. Any earlier spec that asserts replaced behaviour is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e7-responsive-scan.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. It builds a seeded synthetic CSV of at least 6 MB in the test (8 columns: name, email, phone, city, order id, date, amount, free-text note) and sets it on `file-input`. It asserts `scan-progress` is visible within 1000 ms, samples `requestAnimationFrame` gaps in the page during the scan and asserts none is longer than 250 ms, clicks `scan-cancel` with a 1000 ms timeout, and asserts `dropzone` is visible and `window.__pii.datasets().length === 0` within 2000 ms. It adds the same file again with the test timeout raised to 180 s, asserts the scan completes within 60 s, and asserts the email finding count equals the number of emails the generator planted. It then loads each of the four samples and asserts the finding counts by type equal those in `fixtures/reference-values.json`.

  **Done Criteria:**
  - [ ] Classification, known-name collection and row scanning all yield within 16 ms of work
  - [ ] The 6 MB file scans in under 60 seconds, with the cause of the slowdown removed
  - [ ] Progress within one second and steady updates
  - [ ] Cancel works at any point and leaves nothing behind
  - [ ] Sample findings unchanged against the reference values
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A normal-sized export file starts showing progress at once, the page stays usable while it is checked, and Cancel works the moment it is pressed.
  - **How we'll check:** run `npx playwright test tests/core-e7-responsive-scan.spec.js`, expect exit code 0; the test loads a generated 6 MB CSV, measures time to the progress bar, the longest frame gap, the Cancel response and the time to finish, and compares sample findings with the reference values.
  - **If this fails, the user sees:** A mid-sized file locks the whole tab for minutes with no progress, and Cancel cannot be clicked.

- [x] `UI-E9` | HIGH | One clear path to the download: a working Next: Export button, Download at the top of Export, and a reason beside every disabled control (branch: `phase/ui-e9`)

  > Test: Open the tickets sample, decide the one required item, press Next: Export, and confirm Download cleaned file is on screen without scrolling.

  **Entry Criteria:**
  `CORE-E7` complete

  **Exit Criteria:**
  `go-export` is enabled whenever a file is loaded and is styled as the primary button. With nothing left that must be decided it reads `Next: Export` and opens the Export step; otherwise it reads `Decide on N items first` (`Decide on 1 item first` for one), where N is the must-decide count from `__pii.canExport()`, and opens the Check these panel. On Export, `download-clean` (primary) and `copy-clean` sit at the top of the step, above the summary. `export-headline` reads `We'll change X of Y items`, and the per-type summary is collapsed behind `export-details-toggle` (`Show details` / `Hide details`). When export is blocked, `export-blocked-reason` sits in the same container as `download-clean`, reads `Decide on N items first`, and holds a button `export-open-check` labelled `Open Check these`. Before any file is loaded, `#step-review` and `#step-export` carry `title` and `aria-description` `Add a file first`, and `stepper-hint` reads `Start by adding a file or trying a sample`. All of it holds in the light and dark themes and at 900, 1280 and 1440 pixels wide. Any earlier spec that asserts the replaced labels or layout is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e9-path.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1280x720, waits for `window.__pii.ready`, and fails on any console error. On the empty page it asserts `#step-review` and `#step-export` have `title` `Add a file first` and `stepper-hint` is visible. It clicks `sample-tickets` and asserts `go-export` is enabled and reads `Decide on 1 item first`; clicking it shows `check-panel`. It decides every must-decide item with the panel's own buttons, closes the panel, and asserts `go-export` reads `Next: Export`; clicking it shows the Export step with `download-clean` enabled and inside the viewport without scrolling, `export-headline` matching `We'll change \d+ of \d+ items`, and the per-type rows hidden until `export-details-toggle` is clicked. In a second fresh context it clicks `sample-tickets` and `#step-export` without deciding: `download-clean` is disabled, `export-blocked-reason` is in the same parent container and reads `Decide on 1 item first`, and `export-open-check` opens `check-panel`. It repeats the in-viewport assertion at 900 and 1440 wide and after switching theme with `theme-toggle`.

  **Done Criteria:**
  - [ ] Next: Export button with both labels and both destinations
  - [ ] Download and Copy at the top of Export
  - [ ] Headline with the summary collapsed behind Show details
  - [ ] Reason and Open Check these beside the disabled Download
  - [ ] Reason on the disabled steps and the stepper hint
  - [ ] Light and dark, at 900, 1280 and 1440 wide
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** After choosing a file the person always sees one obvious next button, and on Export the Download button is the first thing on the page, with the reason next to it whenever it cannot be pressed yet.
  - **How we'll check:** run `npx playwright test tests/ui-e9-path.spec.js`, expect exit code 0; the test walks the tickets sample from load to Export with and without the required decision, and asserts button labels, enabled states, destinations and that the Download button is inside the viewport at three widths in both themes.
  - **If this fails, the user sees:** The most visible next button does nothing, and the Download button is far down the page or greyed out with no explanation beside it.

- [x] `UI-E10` | HIGH | Honest counts and a finished state for Check these: required and optional items split, one number everywhere, a download button when all is decided, focus kept in the panel, and visible key hints (branch: `phase/ui-e10`)

  > Test: Open the tickets sample and confirm the badge and the Export step both say 1 item must be decided; decide it and confirm the panel offers Download cleaned file.

  **Entry Criteria:**
  `UI-E9` complete

  **Exit Criteria:**
  The queue separates items that must be decided before export (uncertain card and bank details) from optional ones. `check-open` shows `check-count-required` (the must-decide number, hidden at 0) and `check-count-optional` (`N worth a look`, hidden at 0); the stepper badge uses the must-decide number; that number equals `__pii.canExport().mustDecide` and the number in `export-blocked-reason` and on `go-export`. In the panel, must-decide `check-item`s come first and carry a `check-required` tag reading `Required`. On card and bank items the two decision buttons read `Remove it` and `Not a card - keep`, each on one line and at most 40 px tall. When no must-decide item remains, `check-empty` reads `All decided. Your file is ready.` with `check-done-download` (primary, `Download cleaned file`, starts the same download as `download-clean`) and `check-done-export` (`Go to Export`); optional items, if any, stay listed below it. While the panel is open, Tab and Shift+Tab stay inside it, and Escape closes it and returns focus to `check-open`. `check-keys` in the panel footer names the existing keyboard shortcuts and what each does. Light and dark themes. Any earlier spec that asserts the replaced labels or counts is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e10-check.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. After `sample-tickets` it reads `__pii.canExport().mustDecide` and asserts the same number in `check-count-required`, in the stepper badge and on `go-export`, and that `check-count-optional` shows the count of the remaining items followed by `worth a look`. It opens the panel and asserts the first `check-item` has a `check-required` tag, exactly `mustDecide` items have one, `check-keys` is visible, and both decision buttons on the card item are at most 40 px tall. It presses Tab 15 times and asserts `document.activeElement` is inside `check-panel` every time, presses Escape and asserts focus is on `check-open`. It reopens the panel, decides the required item, and asserts `check-empty` contains `All decided. Your file is ready.`, that the optional items are still listed, and that clicking `check-done-download` fires a download named `support-tickets-clean.csv` whose bytes equal a download from `download-clean`. In a second context `check-done-export` shows the Export step. The label and tag assertions are repeated in the dark theme.

  **Done Criteria:**
  - [ ] Required and optional counts split, with one must-decide number everywhere
  - [ ] Required tag and required-first order
  - [ ] Short one-line decision labels
  - [ ] All-decided state with Download and Go to Export
  - [ ] Focus stays in the panel and Escape returns it
  - [ ] Key hints in the footer
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The number on the Check these button is the number of things that really block the export, and when the last one is decided the panel itself offers the cleaned file.
  - **How we'll check:** run `npx playwright test tests/ui-e10-check.spec.js`, expect exit code 0; the test compares the must-decide number across the badge, the stepper, the Next button and Export, checks the Required tags and focus handling, and downloads the cleaned file from the finished panel.
  - **If this fails, the user sees:** The badge says 3 while Export says 1, and after the last decision the panel just says there is nothing left, with no way forward.

- [x] `UI-E11` | HIGH | A readable Review table: full width, two-line rows, sticky header and first column, panels that do not scroll inside themselves, type tags on highlights, and a visible Skip (branch: `phase/ui-e11`)

  > Test: Open the tickets sample at 1280 by 720 and confirm at least six table rows are visible, each highlight shows its type as text, and a skipped column is greyed with Not changed under its header.

  **Entry Criteria:**
  `UI-E10` complete

  **Exit Criteria:**
  The table uses the full content width: `findings-panel` and `columns-panel` move above it as collapsible sections with `panel-toggle-findings` and `panel-toggle-columns` (open by default at 1400 wide and above, closed below), and neither scrolls inside itself (`scrollHeight === clientHeight`). `grid` rows are at most 48 px tall with cells clamped to 2 lines; the full text of a clamped cell is reachable by hover and by keyboard focus. The header row and the first column stay in place while the table scrolls. `column-mode` option labels are short enough that none is cut off at 900, 1280 or 1440 wide, with the longer explanation in a `title`; their meaning does not change. Every `hl` shows a short type tag before the value (`NAME`, `EMAIL`, `PHONE`, `CARD` and so on, from the rule's type) at 10 px or larger with 4.5:1 contrast, so types are never told apart by colour alone. The tags are display only: they never appear in the cleaned file, the copied text, the reports or `__pii` results. `type-lock` reads `Always removed` at normal text size. A column set to Skip is greyed in `grid` and its header shows `Not changed`. In Review, `check-open` and `go-export` are reached within 3 Tab presses after the stepper, and `skip-to-table` (`Skip to table`) moves focus to `grid`. For plain text, `columns-panel` is hidden and `check-open` shows no `0`. The page never scrolls sideways at 900, 1280 or 1440 wide. Light and dark themes. Any earlier spec that asserts the replaced layout or labels is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e11-table.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1280x720, waits for `window.__pii.ready`, and fails on any console error. After `sample-tickets` it asserts at least 6 `grid` body rows are inside the viewport, the first row is at most 48 px tall, the header's top and the first column's left do not move after scrolling `grid` down and right, and `findings-panel` and `columns-panel` each have `scrollHeight === clientHeight` when open. It asserts every `hl` has a visible type tag whose text is one of the known type names, that `type-lock` reads `Always removed`, and that the cleaned download and `copy-clean` text contain none of the tag texts added by this phase next to a value (the bytes equal `__pii` export output). It selects Skip in the first `column-mode` and asserts that column's header contains `Not changed`. It focuses `#step-review`, presses Tab at most 3 times and asserts focus reaches `check-open` or `go-export`, and asserts `skip-to-table` moves focus into `grid`. It pastes plain text with `paste-submit` and asserts `columns-panel` is hidden and `check-open` does not contain `0`. It asserts `document.documentElement.scrollWidth <= clientWidth` at 900, 1280 and 1440 wide, and repeats the tag-contrast and row assertions in the dark theme.

  **Done Criteria:**
  - [ ] Full-width table with the two panels above it and no inner scrolling
  - [ ] Two-line rows, sticky header and first column
  - [ ] Short column option labels
  - [ ] Type tags on highlights that never reach any output
  - [ ] Always removed label and visible Skip
  - [ ] Tab order, Skip to table, and the plain-text view
  - [ ] No sideways page scroll at three widths, in both themes
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person can read the table: many rows at once, headings that stay put, each highlight labelled with what it is, and a skipped column that looks skipped.
  - **How we'll check:** run `npx playwright test tests/ui-e11-table.spec.js`, expect exit code 0; the test measures visible rows, row height, sticky positions and panel scrolling on the tickets sample, checks the type tags and that outputs are unchanged, sets a column to Skip, and checks tab order and page width in both themes.
  - **If this fails, the user sees:** Only one row fits on screen in a narrow box that scrolls sideways, highlight types differ only by colour, and skipping a column changes nothing visible.

- [x] `UI-E12` | MEDIUM | Feedback and undo: confirm before clearing saved data, undo for removed files, treatments and skipped columns, match counts on custom terms, a prefilled Mark as personal, and a warning before work is lost (branch: `phase/ui-e12`)

  > Test: Remove a file and bring it back with Undo, change a treatment and see how many items it affects, and confirm Clear saved data asks first and then says it is done.

  **Entry Criteria:**
  `UI-E11` complete

  **Exit Criteria:**
  `clear-saved` opens `confirm-dialog` reading `Forget your saved choices and terms on this computer?` with `confirm-cancel` (`Cancel`) and `confirm-ok` (`Forget`); after Forget, `rules-status` reads `Saved choices cleared.`, storage holds no Simple PII keys, and the Remember toggle shows the real state (off). `file-remove` has `aria-label` and `title` `Remove <file name>`, removes the file at once, and shows `toast` reading `Removed <file name>.` with `toast-undo` (`Undo`) for 8 seconds; Undo restores the file with its findings and decisions. Changing a `treatment-select` shows `toast` reading `N <type> items will now use <treatment>.` with `toast-undo` that restores the previous treatment. Setting a column to Skip shows `toast` reading `<column> will be left as is.` with `toast-undo`. Each term in `term-list` shows `Found N times in this file`, in the warning style when N is 0. `mark-selection` opens the terms dialog with `term-text` filled with the selection and the type picker focused, and adds nothing until `term-add` is pressed. While a file is loaded the page registers `beforeunload` so the browser asks before leaving; in test mode this is on only when the URL also has `unload=1`, so other specs can reload freely. Opening any modal dialog hides a showing `toast`. Light and dark themes. Any earlier spec that asserts the replaced behaviour is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e12-feedback.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. It turns Remember on, changes one treatment, opens `settings-open`, clicks `clear-saved`, asserts `confirm-dialog` with the exact question, clicks `confirm-cancel` and asserts storage is unchanged, then repeats with `confirm-ok` and asserts `rules-status` reads `Saved choices cleared.`, `localStorage` has no Simple PII keys and the Remember toggle is unchecked. After `sample-tickets` and one decision it clicks `file-remove`, asserts `toast` contains `Removed` and the file name, clicks `toast-undo`, and asserts the `file-item` count, the finding counts and the decision are back. It changes the Person name `treatment-select`, asserts `toast` matches `\d+ .+ items will now use .+\.`, clicks `toast-undo` and asserts the select holds its earlier value. It sets a column to Skip and asserts `toast` contains `will be left as is.`. It adds the term `Northwind` and asserts `term-list` contains `Found 0 times in this file`; it selects text in `grid`, clicks `mark-selection`, and asserts `term-text` holds the selection and `term-list` does not contain it until `term-add` is clicked. With `copy-clean` then `save-key-open` it asserts `toast` is hidden. In a context opened with `&unload=1` it loads a sample, calls `page.reload()` with a `dialog` listener and asserts a dialog of type `beforeunload` fired; without `unload=1` no dialog fires.

  **Done Criteria:**
  - [ ] Confirm, result message and true toggle state for Clear saved data
  - [ ] Undo toast for a removed file, restoring decisions
  - [ ] Toast with count and Undo for treatment changes and skipped columns
  - [ ] Match count on every custom term
  - [ ] Mark as personal prefilled and added only on Add
  - [ ] Leave warning while a file is loaded, off in plain test mode
  - [ ] Toasts hidden when a dialog opens
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Every action that changes or throws away work says what it did and can be undone, and nothing that wipes saved choices happens without asking.
  - **How we'll check:** run `npx playwright test tests/ui-e12-feedback.spec.js`, expect exit code 0; the test clears saved data both ways, removes and restores a file, changes and undoes a treatment, skips a column, adds terms by typing and by selection, and checks the leave warning with and without the `unload=1` switch.
  - **If this fails, the user sees:** Clearing saved data does nothing visible and leaves the switch wrong, a removed file is gone for good, and a custom term that matched nothing looks the same as one that worked.

- [x] `UI-E13` | MEDIUM | Restore that explains itself, a clear active file, errors where the file was dropped, and styled file pickers (branch: `phase/ui-e13`)

  > Test: Open Restore in a fresh tab and confirm it explains what to do and its button is off; load two samples and confirm Review names the file being reviewed.

  **Entry Criteria:**
  `UI-E12` complete

  **Exit Criteria:**
  Restore has `restore-heading` reading `Put real values back` and one explainer line. With no placeholders from this tab and no unlocked key, `restore-run` is disabled and `restore-hint` reads `Clean a file in this tab, or open the restore key you saved.` with the key picker as the primary action. With more than one file loaded, Review shows `active-file` reading `Reviewing: <name> (i of n)` and Export shows `Exporting: <name> (i of n)`, each with `file-switcher` to change file; exactly one `file-item` has `aria-current="true"` and a visible left bar. `Your files` is hidden while empty; `add-another` reads `Add a file` with no files and `Add another file` otherwise. `load-error` renders directly under `dropzone` (its top within 120 px of the dropzone's bottom) with `role="alert"`, and `open-as-text` is a styled secondary button. The bad-JSON message reads `This file has a mistake on line N, so we can't read it as JSON. Open it as plain text instead?` and never contains the word `column`. No native file input is visible on Restore or in the settings dialog: each sits behind a styled button (`Open restore key`, `Choose a file`, `Choose rules file`). `rules-export` is disabled until a treatment, a column mode or a term differs from the defaults, with `rules-export-hint` reading `Change a treatment or add a term first`; importing an empty rules file reports `Nothing to load: this rules file is empty.` Light and dark themes. Any earlier spec that asserts the replaced labels or layout is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e13-wayfinding.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. On Restore in a fresh context it asserts `restore-heading` reads `Put real values back`, fills `restore-input` with `[NAME_1]`, and asserts `restore-run` is disabled and `restore-hint` contains `restore key you saved`; after cleaning a sample in the same tab `restore-run` is enabled. On the empty Add screen it asserts `add-another` is hidden or does not contain `another`. It clicks `sample-tickets` then `sample-chats` and asserts `active-file` contains `Reviewing:`, the chats file name and `(2 of 2)`, that exactly one `file-item` has `aria-current="true"`, and that `file-switcher` changes the table to the tickets file; on Export `active-file` starts with `Exporting:`. It uploads a malformed JSON file and asserts `load-error` has role `alert`, sits within 120 px under `dropzone`, contains `on line` and does not contain `column`, and that `open-as-text` has the secondary button class. It asserts no `input[type=file]` is visible on Restore or inside `settings-dialog`. In fresh settings it asserts `rules-export` is disabled with `rules-export-hint` visible, enabled after one treatment change, and that importing an empty rules file shows `Nothing to load: this rules file is empty.` The heading, hint and active-file assertions are repeated in the dark theme.

  **Done Criteria:**
  - [ ] Restore heading, explainer, hint and disabled Run
  - [ ] Active file line and switcher on Review and Export
  - [ ] File list hidden when empty, with the right Add label
  - [ ] Load errors under the drop zone in plain words
  - [ ] Styled file pickers everywhere
  - [ ] Rules export off until there is something to export
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person always knows which file they are working on, Restore says what it needs before it will run, and a file that cannot be read says so right where it was dropped.
  - **How we'll check:** run `npx playwright test tests/ui-e13-wayfinding.spec.js`, expect exit code 0; the test opens Restore fresh and after a clean, loads two samples and switches between them, uploads a broken JSON file, and checks the file pickers and the rules export in settings.
  - **If this fails, the user sees:** Restore runs with nothing to restore from and reports every placeholder as not found, and with several files open nothing says which one is on screen.

- [x] `UI-E14` | MEDIUM | Plain language, clear header icons with real contrast in both themes, and a tour that points at what it describes (branch: `phase/ui-e14`)

  > Test: Click a highlighted name and confirm the reason reads as a sentence; switch to the dark theme and confirm the header controls are labelled and readable; start the tour and confirm each card sits beside its control.

  **Entry Criteria:**
  `UI-E13` complete

  **Exit Criteria:**
  `det-method` in the finding popover is a sentence starting `Found because` (for a column rule: `Found because the <column> column holds <type> values.`) and never contains `looks like:`. The Export kept line reads `N items left unchanged because you chose to keep them.` (`1 item left unchanged because you chose to keep it.` for one), never shows a clause with a zero count, and summary rows use the same treatment labels, with the same capitals, as `treatment-select`. The Add screen trust line reads `Your files never leave this computer and are gone when you close the tab. Only your settings are remembered if you turn that on.` and `Nothing is saved` appears nowhere in the page. `settings-open` shows a gear icon with `title` and `aria-label` `Settings`; `theme-toggle` shows a sun or moon icon with `title` and `aria-label` naming the theme it switches to (`Dark theme` or `Light theme`); icons are inline SVG at 20 px, with no external file. Every text and control in the header, the Original and Cleaned toggle, and every badge meets 4.5:1 contrast in both themes. Each tour card is placed within 40 px of the control it describes, that control gets a visible outline and is scrolled into view, and `tour-skip` (`Skip tour`) closes the tour. Any earlier spec that asserts the replaced copy is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e14-language.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. On the Add screen it asserts the new trust line is visible and the page text does not contain `Nothing is saved`. After `sample-tickets` it clicks the first `hl` and asserts `det-method` starts with `Found because` and does not contain `looks like:`. It keeps one optional item, decides the required one, opens Export and its details, and asserts the kept line reads `1 item left unchanged because you chose to keep it.`, that `export-summary` contains no `0 not sure`, and that each `export-type` row's treatment text equals an option label of `treatment-select` exactly. It asserts `settings-open` has `title` `Settings` and an `svg` child, and that `theme-toggle` has `title` `Dark theme` in light and `Light theme` after a click. In both themes it computes the contrast ratio of text against background for the header controls, the Original and Cleaned toggle and each badge, and asserts at least 4.5. In a context without `?test=1` it accepts the first-visit notice, starts the tour, and for each card asserts the described control has the outline class and that the card's box is within 40 px of it; `tour-skip` closes the tour.

  **Done Criteria:**
  - [ ] Popover reason as a sentence
  - [ ] Kept line and summary labels on Export
  - [ ] New trust line, with the old one gone
  - [ ] Gear, sun and moon icons with titles
  - [ ] Contrast of header controls, toggle and badges in both themes
  - [ ] Tour cards anchored to their controls, with Skip tour
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The words on screen read like a person wrote them, the header buttons say what they are in both themes, and the tour points at the thing it is talking about.
  - **How we'll check:** run `npx playwright test tests/ui-e14-language.spec.js`, expect exit code 0; the test reads the popover reason, the Export kept line and the trust line, checks the icon titles, computes contrast for the header controls in both themes, and measures each tour card's distance from its control.
  - **If this fails, the user sees:** The reason for a finding reads like code, the page claims nothing is saved while offering to remember choices, and the dark theme's controls are hard to see.

- [x] `INT-E3` | HIGH | Round check: the main flow in four clicks on every sample, outputs unchanged, zero network requests, both themes, and the README brought up to date (branch: `phase/int-e3`)

  > Test: From a fresh page, open the tickets sample, open Check these, decide the one required item, and download the cleaned file from the panel: four clicks, no scrolling, in both themes.

  **Entry Criteria:**
  `UI-E14` complete

  **Exit Criteria:**
  On the tickets sample, a cleaned file is downloaded in four clicks with no scrolling at 1280 by 720: `sample-tickets`, `check-open`, the decision, `check-done-download`. Every sample runs load, review, decisions, export and restore through the page alone using the controls added in this round. With default settings each sample's cleaned download is byte-identical to the engine's `exportCleaned` output for the same input, and restore returns the original bytes. No flow makes a network request, and no storage holds a personal value. Every control added in this round has an accessible name; every dialog and the Check these panel keep focus and close on Escape. Text contrast is at least 4.5:1 in both themes on Add, Review, Export, Restore and settings, and the page never scrolls sideways at 900, 1280 and 1440 wide. The README's steps for cleaning a file describe the new path. Any earlier spec that this round made out of date is updated, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/int-e3-round.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1280x720, waits for `window.__pii.ready`, records every request and every console message, and fails on any console error or any request other than the page itself. Counting its own clicks, it clicks `sample-tickets`, `check-open`, the required item's first decision button and `check-done-download`, and asserts a download named `support-tickets-clean.csv` arrived after exactly 4 clicks with `window.scrollY === 0` throughout. For each of the four samples it loads the sample, decides every must-decide item in the panel, downloads from `download-clean` at the top of Export, asserts the bytes equal the engine's `exportCleaned` result computed in Node from the same sample file with default settings, then pastes the cleaned text into Restore in the same tab and asserts the restored text equals the original. It reads `localStorage`, `sessionStorage` and IndexedDB and asserts none contains a value from `fixtures/reference-values.json`. It asserts every element with a `data-testid` added in this round that is a button, input or select has a non-empty accessible name, that the settings dialog, the key dialog, `confirm-dialog` and `check-panel` each keep focus inside for 10 Tab presses and close on Escape, that sampled text contrast on Add, Review, Export, Restore and settings is at least 4.5 in both themes, and that `document.documentElement.scrollWidth <= clientWidth` at 900, 1280 and 1440 wide. It asserts `README.md` contains `Next: Export` and `Check these`.

  **Done Criteria:**
  - [ ] Four-click flow on the tickets sample with no scrolling
  - [ ] All four samples end to end through the new controls, outputs byte-identical
  - [ ] Zero network requests and no personal values stored
  - [ ] Accessible names, focus handling and Escape on the round's controls and dialogs
  - [ ] Contrast in both themes and no sideways scroll at three widths
  - [ ] README updated for the new path
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A first-time user gets from a sample to a cleaned file in four clicks without scrolling, in either theme, and everything the tool produced before this round is still produced byte for byte.
  - **How we'll check:** run `npx playwright test tests/int-e3-round.spec.js`, expect exit code 0; the test counts clicks on the tickets flow, runs all four samples end to end comparing downloads with the engine's output, logs every request, inspects storage, and checks names, focus, contrast and page width.
  - **If this fails, the user sees:** The new path breaks on one of the samples, a cleaned file differs from what the engine produces, or the page makes a network request or stores personal data.

- [x] `CORE-E8` | CRITICAL | Files up to 25 MB scan without crashing, and a scan that fails says so and recovers (branch: `phase/core-e8`)

  > Test: Load a generated 200,000-row CSV of about 13 MB and confirm the scan finishes with findings; then force a scan error and confirm the page shows a plain message and accepts another file.

  **Entry Criteria:**
  `INT-E3` complete

  **Exit Criteria:**
  No scan path spreads a row array into a function call: the row-width calculations in `src/engine/scan.js` (the `Math.max(...dataRows.map(...))` forms) are replaced by one loop that runs once per dataset, not once per slice. A seeded 200,000-row CSV of about 13 MB and a 25 MB CSV both scan to completion in the engine and on the page, with progress above 0% within 2 seconds. `runLoad` in `src/ui/clean.js` catches any error from reading or scanning: progress is hidden, `load-error` reads `We couldn't finish checking this file. Nothing was changed. Try again, or open it as plain text.`, no half-loaded dataset remains, and the next file loads normally. Cancel during a large scan returns to the Add screen within 1000 ms and a rescan of the same file completes. A file just over 25 MB is still refused with the existing message. A test-only hook `__pii.failNextScan()` exists only with `?test=1`. Sample findings still match `fixtures/reference-values.json`, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e8-large.spec.js`: Engine part (Node import of `src/engine/*.js`): builds a seeded 200,000-row CSV in memory, runs the scan to completion without throwing, and asserts the email finding count equals the planted count. Page part: opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context with the test timeout raised to 300 s, waits for `window.__pii.ready`, and fails on any page error. It sets the 13 MB CSV on `file-input`, asserts `scan-progress` shows a percentage above 0 within 2000 ms and `__pii.datasets().length === 1` when it finishes, and repeats with a 25 MB CSV. It starts a third load, clicks `scan-cancel` after 300 ms, asserts `dropzone` is visible within 1000 ms, loads the file again and asserts it completes. It calls `__pii.failNextScan()`, loads a sample, and asserts `load-error` contains `We couldn't finish checking this file`, `scan-progress` is hidden and the dataset count is unchanged; `sample-tickets` then loads normally.

  **Done Criteria:**
  - [ ] Row widths computed once with a loop, with no spread of row arrays
  - [ ] 13 MB and 25 MB files scan to completion in the engine and on the page
  - [ ] Scan errors caught, shown in plain words, and recovered from
  - [ ] Cancel then rescan works on a large file
  - [ ] Sample findings unchanged
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A big export file is checked to the end instead of sitting at 0% forever, and if something does go wrong the page says so and carries on.
  - **How we'll check:** run `npx playwright test tests/core-e8-large.spec.js`, expect exit code 0; the test scans generated 13 MB and 25 MB files in the engine and on the page, cancels and rescans, and forces a scan error to check the message and recovery.
  - **If this fails, the user sees:** Files over about 125,000 rows hang at 0% with no message, and Cancel and a second try do not recover.

- [x] `CORE-E9` | CRITICAL | Placeholders already in the input are never reissued, and restore gives every occurrence back exactly as it was (branch: `phase/core-e9`)

  > Test: Paste text that already contains [EMAIL_1] next to two real emails, clean it and restore it, and confirm the result equals the original text.

  **Entry Criteria:**
  `CORE-E8` complete

  **Exit Criteria:**
  Before placeholders are assigned, every source text of every loaded file is passed through `reserveFrom` in `src/engine/treat.js` (defined today but never called), so a literal such as `[EMAIL_1]` or `[NAME_3]` already present in the input is never issued to a detected value. A literal placeholder in the input is left unchanged by cleaning and by restore. Values that differ only by letter case still share one placeholder, and restore puts each occurrence back in its original case: the session map and the encrypted payload of the restore key keep per-occurrence originals in document order, and the key file's outer format and fields do not change. Cleaned output for inputs with no literal placeholders is byte-identical to before. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e9-reserve.spec.js`: Engine part: cleans text containing a literal `[EMAIL_1]` and two synthetic emails and asserts the detected emails receive `[EMAIL_2]` and `[EMAIL_3]`, the literal is unchanged, and restoring the cleaned text returns the original exactly; cleans a CSV holding `MAREN.QUILL@EXAMPLE.TEST` and `maren.quill@example.test` and asserts one placeholder and a byte-identical restore; cleans each shipped sample and asserts the output equals the output recorded before this phase. Page part: opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, fails on any console error, pastes the same texts with `paste-submit`, copies the cleaned text, restores it in the same tab and again in a new context through a saved and reopened restore key, and asserts each restored text equals its original.

  **Done Criteria:**
  - [ ] Literal placeholders in the input reserved before numbering
  - [ ] Literal placeholders left unchanged by clean and restore
  - [ ] Original letter case restored per occurrence, in the tab and through a key
  - [ ] Output unchanged for inputs with no literal placeholders
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Restoring a cleaned file never drops one person's details into a spot where the original file had something else, and names and emails come back with the capitals they had.
  - **How we'll check:** run `npx playwright test tests/core-e9-reserve.spec.js`, expect exit code 0; the test cleans and restores text with a literal placeholder and with case variants, in the engine, in the same tab and through a restore key, and compares the result with the original.
  - **If this fails, the user sees:** Text that already contained [EMAIL_1] comes back with another person's email in it.

- [x] `CORE-E10` | HIGH | No detected value in a JSON field name, the report, the saved choices, the rules file or the test output (branch: `phase/core-e10`)

  > Test: Load a JSON file that uses an email as a field name, download the cleaned file, the reports and the rules file, and confirm the email appears in none of them while Restore puts it back.

  **Entry Criteria:**
  `CORE-E9` complete

  **Exit Criteria:**
  JSON field names are scanned with the shipped patterns (not person names and not column modes): the JSON and JSON Lines tokenizer records each field name as a key span on the dataset, separately from `literals`, so `parseJsonLiterals` results, column paths and the `json` reference cases do not change. A field name holding a detection is changed in the cleaned file by its type's treatment and stays valid JSON, is counted in the findings and the reports like any other finding, and Restore puts the original field name back byte for byte. A column name or JSON path segment that contains a detection or matches a detection pattern (for example an email used as a JSON key) is written as `[redacted field N]` in the JSON report, the Markdown report and `report-preview`. Such columns are never written to `localStorage` by Remember and never appear in an exported rules file; the chosen mode still applies for the session. `__pii.output()` applies the export gate: while a restricted item is undecided it returns the same blocked result as `exportCleaned` and no text. `__pii.canExport`, `__pii.exportCleaned` and `__pii.setColumnMode` accept a dataset `id` and default to the active file. No detection result and no cleaned byte changes. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e10-no-values.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. It loads a synthetic JSON file whose keys include an email (`{"owners": {"wren.penhaligon76@example.net": {"role": "admin"}}, "note": "ok"}`), downloads the cleaned file and asserts it parses as JSON, holds `[EMAIL_1]` as a field name and does not contain the email, restores that file through Restore in the same tab and asserts the bytes equal the input, turns Remember on, sets that field to Skip, downloads both reports and exports the rules file, and asserts neither the email nor `wren penhaligon76 example net` appears in the JSON report, the Markdown report, `report-preview`, any `localStorage` value or the rules file, and that `[redacted field 1]` appears in both reports. It pastes `card 4732 1839 4347 1922` and asserts `__pii.output()` returns the blocked result and nothing containing `4732183943471922` or the spaced form; after deciding the item, output returns text. With two samples loaded it asserts `__pii.canExport(id)` and `__pii.exportCleaned(id)` answer for the named file and default to the active one.

  **Done Criteria:**
  - [ ] Field names holding a detection cleaned in the output and restored by Restore
  - [ ] Field names holding personal values redacted in both reports and the preview
  - [ ] Such fields kept out of saved choices and the rules file
  - [ ] Export gate applied to `__pii.output()`
  - [ ] Dataset id accepted by the three API calls
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The report you hand to a colleague or a security team never carries a personal value, even when the file used one as a field name.
  - **How we'll check:** run `npx playwright test tests/core-e10-no-values.spec.js`, expect exit code 0; the test loads JSON with an email as a key, reads both reports, storage and the rules file for that email, and checks that blocked output returns no text.
  - **If this fails, the user sees:** An email address used as a field name survives in the cleaned file, shows up in the downloaded report, and is saved on the computer by the Remember setting.

- [x] `CORE-E11` | HIGH | Restore returns the original bytes: byte order marks, JSON escapes and JSON number types survive a clean and restore (branch: `phase/core-e11`)

  > Test: Clean and restore a CSV that starts with a byte order mark and a JSON file with a phone stored as a number, and confirm both come back identical to the originals.

  **Entry Criteria:**
  `CORE-E10` complete

  **Exit Criteria:**
  Restoring a file keeps the byte order mark the original had (`src/ui/restore.js` passes the decoded `bom` on to `encodeText`). JSON and JSON Lines restore splices original values into the original literal spans, so bytes outside changed values are untouched (a `\u00e9` escape stays an escape) and a value that was a JSON number comes back as a number. For every shipped sample and every case in the test, clean then restore, in the same tab and through a restore key, is byte-identical to the input. Cleaned output does not change. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e11-roundtrip.spec.js`: Engine part and page part (page opened at `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waiting for `window.__pii.ready`, failing on any console error). For a UTF-8 CSV with a byte order mark, a JSON file with a `\u00e9` escape beside a synthetic name, a JSON file with a phone stored as the number `8033241548`, a JSON Lines file, a TSV, a plain-text thread, and each of the four samples, the test cleans with default settings (deciding any required items), restores the cleaned file through the Restore screen in the same tab and again through a saved and reopened restore key, and asserts the restored bytes equal the input bytes. It also asserts each cleaned download equals the one produced before this phase.

  **Done Criteria:**
  - [ ] Byte order mark kept on restore
  - [ ] JSON escapes and untouched bytes preserved
  - [ ] JSON numbers restored as numbers
  - [ ] Byte-identical round trip for every sample and listed case, in the tab and through a key
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A cleaned file that is restored is the original file again, byte for byte, so it still opens and compares cleanly in whatever system it came from.
  - **How we'll check:** run `npx playwright test tests/core-e11-roundtrip.spec.js`, expect exit code 0; the test cleans and restores ten files of every supported kind and compares the restored bytes with the originals.
  - **If this fails, the user sees:** A restored file loses its byte order mark, rewrites accented characters, or turns a number into text.

- [x] `CORE-E12` | MEDIUM | Safer reading: duplicate column names, header-only files, binary files with a text extension, strict restore-key checks, and a suite that leaves the build alone (branch: `phase/core-e12`)

  > Test: Load a CSV with two columns both called name and confirm the first row is treated as the header; open a damaged restore key and confirm it is refused as unreadable.

  **Entry Criteria:**
  `CORE-E11` complete

  **Exit Criteria:**
  Rules 2026.12.2 already treat a first row with a repeated column name as the header when one of its cells is a known column name; when two columns share a name they are labelled `name` and `name (2)` in the page, the column modes, saved choices and the reports, and the file's own header bytes are unchanged on export. A CSV with only a header row loads with 0 data rows and the message `This file has column names but no rows.` Bytes that are not text (for example a zip renamed `.csv`) are refused with the existing unreadable-file message whatever the extension. Opening a restore key requires `kdf` `PBKDF2`, `iterations` exactly 600000 and valid base64 fields; anything else reports `This isn't a restore key we can read.` without starting key derivation, and a wrong passphrase on a valid key still reports the existing message. The suite no longer rewrites `dist/`: the build check builds into a temporary folder and compares. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e12-reading.spec.js`: The test opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. It loads `name,name,email` with three synthetic rows and asserts the first row is the header, the name in the first data row is treated, the columns panel shows `name` and `name (2)`, and the exported header line is `name,name,email`. It loads a header-only CSV and asserts 0 data rows and the message. It loads zip bytes named `x.csv` and asserts `load-error` shows the unreadable-file message and no dataset is added. It saves a restore key, then opens copies with `iterations` set to 4000000000, with `kdf` changed, and with a base64 field corrupted, and asserts each reports `This isn't a restore key we can read.` within 2000 ms, while the untouched key with a wrong passphrase reports the wrong-passphrase message. It records the modified time of `dist/index.html`, and a final check in the suite's own build spec asserts that time is unchanged after the build check runs.

  **Done Criteria:**
  - [ ] Duplicate column names accepted as a header and labelled apart
  - [ ] Header-only files load as empty with a clear message
  - [ ] Non-text bytes refused whatever the extension
  - [ ] Restore keys validated before any key derivation
  - [ ] Build check uses a temporary folder
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Files with repeated column names are read properly, a file that is not really text is turned away, and a damaged key file is refused at once instead of hanging the tab.
  - **How we'll check:** run `npx playwright test tests/core-e12-reading.spec.js`, expect exit code 0; the test loads a duplicate-header CSV, a header-only CSV and a renamed zip, opens three damaged restore keys, and checks that the suite leaves `dist/index.html` untouched.
  - **If this fails, the user sees:** A name in the first row slips through untreated because the header was not recognised, and a crafted key file freezes the page.

- [x] `INT-E4` | HIGH | Round check: a seeded leak test with known planted values across every kind of file, with nothing surviving in any output (branch: `phase/int-e4`)

  > Test: Run the seeded leak test and confirm that none of the planted values of the types the rules cover is left in any cleaned file, report, saved setting or rules file.

  **Entry Criteria:**
  `CORE-E12` complete

  **Exit Criteria:**
  A seeded generator in the test plants at least 200 synthetic values of the types the shipped rules cover (emails in plain form and written as "name [at] example [dot] com" and "name at example dot com", US phones on one line and split across a line break, dates of birth after a cue and a few words after it, names in name columns and after cues including accented names, profile links and links with a person's name, card numbers, IBANs, IP addresses, street addresses, national insurance and social security numbers) with at least 50 clean decoys, including given names that are also city names in a City column, across CSV, TSV, JSON, JSON Lines and plain text. With default settings, after the required decisions, no planted value of those types survives in any cleaned download, copied text, JSON or Markdown report, storage, rules file or `__pii.output()`, and no decoy is changed. Every file restores byte-identical. Names written in lowercase or all capitals, and uncommon names with no cue, are listed as not checked and are not asserted. No flow makes a network request. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/int-e4-leak.spec.js`: The test builds its files from a fixed seed, keeping a list of every planted value and decoy. Engine part: runs clean on each file and asserts no planted value occurs in the cleaned text or in the report objects, and every decoy is still present unchanged. Page part: opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records every request, and fails on any console error or any request other than the page itself; for each file it loads it, decides the required items, downloads the cleaned file and both reports, copies the cleaned text, exports the rules file with Remember on, reads `localStorage`, `sessionStorage` and IndexedDB and calls `__pii.output()`, asserting none contains a planted value; then it restores the cleaned file and asserts the bytes equal the input.

  **Done Criteria:**
  - [ ] Seeded generator with a ground-truth list of planted values and decoys
  - [ ] No planted value of a covered type in any output, report, storage or rules file
  - [ ] No decoy changed
  - [ ] Byte-identical restore for every generated file
  - [ ] Zero network requests
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Whatever kind of file goes in, the personal details the tool says it removes are gone from everything it hands back, and nothing innocent was touched.
  - **How we'll check:** run `npx playwright test tests/int-e4-leak.spec.js`, expect exit code 0; the test generates five files with a known list of planted values, cleans them in the engine and on the page, searches every output and store for those values, and restores each file.
  - **If this fails, the user sees:** A value the tool claims to remove is still in a cleaned file or a report.

- [x] `CORE-E13` | CRITICAL | Restore engine: only output placeholders enter a source, replies are matched when the AI rewrote a placeholder, and replies from another file are flagged (branch: `phase/core-e13`)

  > Test: In a Node shell, call `restoreReply("Call [Name_1] about [NAME_40]", map, R)` with a map holding NAME_1 to NAME_17 and confirm `filled` is 1, `normalized` lists `[Name_1]`, `unknown` lists `[NAME_40]` and `mismatch` is true.

  **Entry Criteria:**
  `INT-E4` complete

  **Exit Criteria:**
  Placeholder issuance, numbering and `__pii.placeholders()` are unchanged. A new export `sourceEntries(dataset)` in `src/engine/treat.js` returns only the placeholder → value pairs that appear in that dataset's cleaned output (treatment Placeholder, status applied); masked, removed, kept and pending values are left out. The tab's restore map, the count shown for it, and a saved restore key are all built from `sourceEntries`: for the samples the counts are tickets 70, customers 75, chats 27 (the existing `map-session` label reads `This tab: 70 placeholders` after the tickets sample). A new export `restoreReply(text, map, R)` in `src/engine/restore.js`, used only for pasted text, finds placeholders the way an AI rewrites them: any letter case (`[Name_1]`, `[name_1]`), a space or hyphen for the underscore (`[NAME 1]`, `[NAME-1]`), and no brackets when the token is a whole word (`NAME_1`). It fills every match whose type and number are in the map and returns `{ text, filled, normalized, unknown, mismatch }`, where `normalized` lists the matches that were not written exactly, `unknown` the placeholders not in the map, and `mismatch` is true when any placeholder's number is higher than the map's highest of its type or more than half are unknown. `restoreText`, `restoreDocument` and file restore stay exact (reference case X3 still passes). The paste box on the Restore screen uses `restoreReply`; `restore-stats` reads `Restored 6 placeholders.` as before, and `restore-unknown` lists unknown ones as before. Every value in `fixtures/reference-values.json` still matches, and cleaned files and reports are byte-identical. `tests/auth-e1-key.spec.js` and any other spec that asserts 73 placeholders in a source or key is updated to 70, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e13-restore-engine.spec.js`: In Node, imports the engine modules and the fixtures. Asserts `restoreReply("[Name_1], NAME_2, [name 3], [NAME-4] and [EMAIL_1]", map)` with NAME_1 to NAME_4 and EMAIL_1 fills five and lists four in `normalized`; `"NAMES_1 and [NAME_1x]"` fills nothing; a reply with `[NAME_40]` against a map whose highest NAME is 17 gives `mismatch: true`; `restoreText` still leaves `[name_1]` and `NAME_1` alone. Cleans each sample with default settings and asserts `sourceEntries` counts 70, 75 and 27, that no entry's value is a masked or removed finding (Date of birth on Mask is absent), and that `__pii.placeholders()` and the cleaned output are unchanged. On the page, opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z`, waits for `window.__pii.ready`, fails on any console error, loads tickets, decides the required item, and asserts `map-session` shows 70 and that pasting `Hi [Name_1]` restores `Hi Maria Gonzalez`.

  **Done Criteria:**
  - [ ] Sources built only from placeholders in the cleaned output
  - [ ] `restoreReply` with tolerant matching, unknown and mismatch
  - [ ] File and exact restore unchanged
  - [ ] Counts updated in earlier specs; outputs and reference values unchanged
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** When the AI writes `[Name_1]` instead of `[NAME_1]`, the real name still comes back, and a masked birthday can never be put back from a restore key.
  - **How we'll check:** run `npx playwright test tests/core-e13-restore-engine.spec.js`, expect exit code 0; the test checks tolerant matching, unknown and mismatch in the engine, source counts for every sample, and one paste on the page.
  - **If this fails, the user sees:** Placeholders the AI reformatted left unfilled, or masked values that can be restored.

- [x] `CORE-E14` | CRITICAL | Restore sources: one per cleaned file that survives removing it, keys added only on request, every source labelled, and collisions flagged (branch: `phase/core-e14`)

  > Test: Clean the tickets sample, remove it from the file list, paste "[NAME_1]" into Restore, and confirm Maria Gonzalez comes back.

  **Entry Criteria:**
  `CORE-E13` complete

  **Exit Criteria:**
  `src/ui/store.js` keeps one restore source per cleaned file, captured from `sourceEntries` when the file is cleaned and updated when its decisions or treatments change, and kept after the file is removed from the list. Each source has `{ id, label, count }`, where `label` is the file name and the local time it was loaded (`support-tickets.csv, 10:42`) or, for a key, its file name and saved date. `window.__pii.sources()` returns `[{ id, label, count, selected }]` and `window.__pii.selectSource(id)` selects one; the newest file is selected by default, and an unlocked key becomes selected only through `selectSource` or the page's explicit choice, never by unlocking. `__pii.restore(text)` keeps its shape and uses the selected source. A new store function `sourceCollisions(text)` returns the placeholders in `text` that two sources in the tab define differently; on the Restore screen `restore-collision` reads `[NAME_1] means different things in <label of one source> and <label of the other>. Check that the selected source is the one this answer came from.` (naming up to three placeholders), and restoring still uses the selected source. The existing `map-session` and `map-key` controls keep working on top of this, and unlocking a key no longer checks `map-key`. Any earlier spec that asserts the replaced behaviour is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e14-restore-sources.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Loads tickets, decides the required item, removes the file, and asserts `__pii.sources()` still lists it with count 70 and `__pii.restore('[NAME_1]')` gives `Maria Gonzalez`. Loads the customer sample and asserts it is selected by default and that both sources are listed. In a second fresh context loads the customer sample, saves a restore key, then in a third fresh context loads tickets, unlocks that key, and asserts the selected source is still tickets; it pastes `[NAME_1]` and asserts `restore-collision` is visible and the output uses the tickets value; it calls `selectSource` with the key's id and asserts the output now uses the customer value.

  **Done Criteria:**
  - [ ] One source per cleaned file that survives removal
  - [ ] Labels with file name and time
  - [ ] `sources()` and `selectSource()` with the newest file selected by default
  - [ ] Keys never selected by unlocking
  - [ ] Collisions shown before the person copies the result
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Real names come back even after the file was removed from the list, and opening yesterday's key never quietly swaps in another customer's name.
  - **How we'll check:** run `npx playwright test tests/core-e14-restore-sources.spec.js`, expect exit code 0; the test removes a cleaned file and restores from it, then unlocks a key from another file in a fresh tab and checks the selected source and the collision warning.
  - **If this fails, the user sees:** Placeholders that will not restore, or a different person's name put into the AI's answer.

- [x] `CORE-E15` | HIGH | The language note looks only at free text, so English tables of names, emails and IDs no longer trigger it (branch: `phase/core-e15`)

  > Test: Load a CSV whose columns are names, emails, phone numbers, order IDs and an English notes column, and confirm no language note appears.

  **Entry Criteria:**
  `CORE-E14` complete

  **Exit Criteria:**
  For CSV, TSV, JSON and JSON Lines, both scan paths (`scanDataset` and `scanAsync` in `src/engine/scan.js`) pass `looksNonEnglish` only the values of columns or fields scanned as text whose average value is longer than 40 characters, joined with spaces; when there is no such column the dataset is not marked non-English. Plain text files are checked as before. The thresholds in `fixtures/rules-v1.json` are unchanged. Each sample gets the same result as before, and every value in `fixtures/reference-values.json` still matches. Any earlier spec that asserts the replaced behaviour is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e15-language.spec.js`: In Node, builds a 6-row CSV in the test with columns `ticket_id, created, customer_name, email, phone, order_number, store, status, notes` (synthetic names, `example.com` emails, English notes of 15 to 30 words) and asserts it is not marked non-English through both scan paths; replaces the notes with Spanish sentences of the same length and asserts it is marked; asserts a CSV with no long text column is not marked. On the page, opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z`, loads the English CSV through `file-input`, and asserts `language-warning` is hidden; loads each sample and asserts the same visibility as the reference behaviour.

  **Done Criteria:**
  - [ ] Language check on long free-text columns only, in both scan paths
  - [ ] English tables pass; non-English notes still flagged
  - [ ] Samples and reference values unchanged
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** An ordinary English ticket export no longer says it may not be in English, while a file with notes in another language still does.
  - **How we'll check:** run `npx playwright test tests/core-e15-language.spec.js`, expect exit code 0; the test builds English and Spanish versions of the same table and checks the flag through both scan paths and on the page.
  - **If this fails, the user sees:** A warning that their English file may not be in English, which makes them doubt the whole result.

- [x] `CORE-E16` | HIGH | Every action after loading a large file answers within a second or shows progress with Cancel (branch: `phase/core-e16`)

  > Test: Load a generated 6 MB CSV, switch a column to Skip, add a custom term and make a decision, and confirm each answers within a second or shows progress with Cancel.

  **Entry Criteria:**
  `CORE-E15` complete

  **Exit Criteria:**
  Re-scans after a change (a column mode, a treatment, a custom term, a delimiter or header change) run through the same time-sliced path as the first scan, yielding after at most 16 ms of work; when one takes longer than 1 second, `scan-progress` shows `Updating support-tickets.csv… 40%` with `scan-cancel`, and Cancel restores the state from before the change. The preview looks up a cell's findings through an index built once per scan (keyed by row and column, or by record and path) instead of filtering every finding per cell, and `filter-changed` uses a set of row numbers. With a seeded 6 MB, 8-column CSV loaded, each of these finishes within 1000 ms or shows progress within 1000 ms, with no main-thread task longer than 200 ms between the click and the page settling: a decision, a column mode change, adding a term, the rows filter, and a treatment change. Outputs are byte-identical to before. Any earlier spec that asserts the replaced behaviour is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/core-e16-large-actions.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context with the test timeout raised to 240 s, and fails on any console error. Builds a seeded 6 MB CSV in the test (name, email, phone, city, order id, date, amount, free-text note), with ten notes containing `card number 4111 1111 1111 1112` so there are items to decide, sets it on `file-input`, and waits for the scan to finish. For each action it starts a `PerformanceObserver` for `longtask` at the click, waits for the next idle frame or for `scan-progress` to be visible, asserts that took at most 1000 ms, and asserts no long task in that window exceeded 200 ms. Order: decide the first required item; record `__pii.output().text` (after deciding all required items through `__pii`); then change a column mode, add the term `Zebrafish` (pressing `scan-cancel` during its rescan and asserting the term is gone, then adding it again), toggle `filter-changed`, and change a treatment; then undo those four (the Undo toasts and `term-remove`) and assert `__pii.output().text` equals the recorded text.

  **Done Criteria:**
  - [ ] Re-scans time-sliced, with progress and Cancel past one second
  - [ ] Indexed findings lookup for the preview and the rows filter
  - [ ] No main-thread task over 200 ms after a click on a 6 MB file
  - [ ] Outputs unchanged
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** With a big export loaded, every click still answers at once or shows a progress bar the person can cancel.
  - **How we'll check:** run `npx playwright test tests/core-e16-large-actions.spec.js`, expect exit code 0; the test loads a generated 6 MB file, times five common actions and a cancel, records long main-thread tasks after each click, and checks the output is unchanged after undoing.
  - **If this fails, the user sees:** The page freezes for up to twenty seconds after a simple click, with no way out.

- [x] `UI-E15` | HIGH | Fonts and tokens: IBM Plex inlined and the new colour tokens in both themes (branch: `phase/ui-e15`)

  > Test: Open the page in light and dark and confirm the text is set in IBM Plex Sans, placeholders in IBM Plex Mono, and the page background is the new stone colour.

  **Entry Criteria:**
  `CORE-E16` complete

  **Exit Criteria:**
  The five WOFF2 files and `OFL.txt` from `design/fonts/` are in `src/fonts/`, and `scripts/build.mjs` inlines them as five `@font-face` rules with `data:font/woff2;base64,` sources for `IBM Plex Sans` (400, 500, 600) and `IBM Plex Mono` (400, 500); the build stays deterministic and the CSP is unchanged (it already allows `font-src data:`). `src/styles.css` defines every token in the PRD section Redesign Round 3, Visual system, for both themes; the body uses `--paper`, `--ink` and `IBM Plex Sans` at 15 px with line height 1.5; placeholders, masked values and code use `IBM Plex Mono`; a found value uses `--mark` and a changed value a `--tok` chip; catalog colours are no longer used. Every token pair the PRD lists passes its ratio in both themes. Any earlier spec that asserts the old tokens or colours is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e15-tokens.spec.js`: Runs the build twice and asserts identical output, five `@font-face` rules with `data:font/woff2`, and a CSP string identical to the one `tests/infra-e1-shell.spec.js` expects. Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, records requests (only the document is allowed) and fails on any console error. It awaits `document.fonts.load('15px "IBM Plex Sans"')` and `document.fonts.load('15px "IBM Plex Mono"')` and asserts each returns at least one face. In light and dark it reads each token with `getComputedStyle(document.documentElement)` and asserts the PRD values, computes the contrast of every pair the PRD lists and asserts the ratio, loads the tickets sample and asserts a `[data-testid="out"]` chip uses `IBM Plex Mono` and `--tok-bg`, and that the Original view's `hl` uses `--mark`.

  **Done Criteria:**
  - [ ] Fonts inlined with their licence, CSP unchanged
  - [ ] New tokens in both themes, catalog colours gone
  - [ ] Contrast pairs passing in both themes
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The page reads in one clear typeface, found values look highlighted and placeholders look like tokens, in light and dark.
  - **How we'll check:** run `npx playwright test tests/ui-e15-tokens.spec.js`, expect exit code 0; the test checks the fonts and CSP in the build, loads both faces in the page, and checks every token and contrast pair in both themes.
  - **If this fails, the user sees:** Fallback fonts, unreadable highlights, or text that is too faint in one theme.

- [x] `UI-E16` | HIGH | One button system, segmented controls, styled fields, redrawn icons, and a header that fits a phone (branch: `phase/ui-e16`)

  > Test: Open the page at 1440 and 390 wide in both themes and confirm every button and control uses the new styles, the theme icon is a sun or a moon, and nothing scrolls sideways.

  **Entry Criteria:**
  `UI-E15` complete

  **Exit Criteria:**
  Shared classes in `src/styles.css`: `btn` with `btn-primary`, `btn-secondary` and `btn-quiet`, sizes `btn-lg` (44 px) and `btn-sm` (36 px), `seg` for segmented controls, and `field` for text inputs, textareas and styled selects, as the PRD describes. Every visible `button`, `input` (except checkboxes, radios and hidden file inputs), `select` and `textarea` on every screen carries one of `btn`, `field`, or sits inside a `seg`; every control's edge is `--edge`; the focus ring is a 2 px `--tok` outline at 2 px offset. `theme-toggle` shows a moon in light and a sun with rays in dark, and `settings-open` a stroke gear, each 20 px with its `aria-label`. Header: nav labels `Clean a file`, `Put values back`, `About and safety`; `privacy-badge` reads `Works offline. Nothing leaves this tab.`; below 760 px wide the nav collapses into `nav-menu` (aria-label `Menu`, opening a list of the three links) and `privacy-badge` shows its icon only with the full text as its accessible name; `document.documentElement.scrollWidth` equals the viewport width on every route from 320 to 1440 px. Any earlier spec that asserts the replaced labels or styles is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e16-controls.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. For each theme and each width 390, 1024, 1280 and 1440 it loads the tickets sample, opens each dialog once, and visits every route, asserting: every visible `button`, `select`, `textarea` and text `input` has a computed `font-family` starting with `"IBM Plex` and carries `btn` or `field` or has a `seg` ancestor; every such control's computed border colour equals `--edge` unless it is `btn-primary` or `btn-quiet`; `scrollWidth` equals the viewport width. It asserts the theme icon's SVG differs between themes and has more than one shape in dark. At 390 it asserts `nav-menu` is visible and opens the three links, and that `privacy-badge` has the full accessible name.

  **Done Criteria:**
  - [ ] Button, segmented and field classes on every control
  - [ ] Control edges and the focus ring
  - [ ] Sun, moon and gear icons
  - [ ] Header labels and the collapsing nav, no sideways scroll from 320 px
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Every button and field looks like part of one product, the icons are recognisable, and the header fits on a phone.
  - **How we'll check:** run `npx playwright test tests/ui-e16-controls.spec.js`, expect exit code 0; the test visits every route and dialog at four widths in both themes and checks control classes, fonts, edges, icons and sideways scroll.
  - **If this fails, the user sees:** Grey browser-default buttons next to styled ones, a dot for the theme icon, or a page that slides sideways on a phone.

- [x] `UI-E17` | HIGH | The start screen: headline, drop zone, sample chips, the inline first-visit notice, and the tour retired (branch: `phase/ui-e17`)

  > Test: Open the page for the first time and confirm the headline, the drop zone, four sample chips and the Before you start card are on one screen, with no dialog over them.

  **Entry Criteria:**
  `UI-E16` complete

  **Exit Criteria:**
  With no file loaded, `add-step` shows the start layout of `design/ref/start.html` with the labels in the PRD: `start-headline`, `start-sub`, `dropzone` with `choose-file` (`btn-primary btn-lg`) and `paste-open` "Paste text instead", the format line, "No file handy? Try one of ours:" and the four sample chips (`sample-tickets` "Support tickets" CSV, `sample-customers` "Customer list" CSV, `sample-email` "Email thread" text, `sample-chats` "Chat log" JSON Lines), `load-error`, `trust-strip`, and at 1180 px and wider `demo-card` "What you get back". The first-visit `notice-modal` is replaced by `notice-card` (first visit, not test mode): "Before you start", the short notice, `notice-what-link` to About's `not-checked` section, and `notice-ack` "I understand", which stores `simple-pii:notice:v1` and removes the card; the page is usable while it shows. The tour (`tour` and its parts) is removed and `simple-pii:tour:v1` is no longer read or written. The empty-state file sidebar is not shown before a file is loaded. All of it in light and dark at 390, 1024, 1280 and 1440 px. Any earlier spec that asserts the modal, the tour or the replaced labels (including `tests/ui-e1-add.spec.js`, `tests/ui-e8-about.spec.js` and `tests/ui-e14-language.spec.js`) is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e17-start.spec.js`: Opens `http://localhost:4111/?now=2026-03-02T09:00:00.000Z` (not test mode) in a fresh browser context and fails on any console error. Asserts no visible element has `role="dialog"`, `notice-card` is visible, and `start-headline`, `dropzone` and all four sample chips are inside the first viewport at 1280x720; clicks `sample-email` before acknowledging and asserts the file loads and no tour appears; returns to the start layout, clicks `notice-ack`, reloads, and asserts `notice-card` is gone and `localStorage` holds no `simple-pii:tour:v1`. At 1440 asserts `demo-card` is visible; at 390 asserts it is hidden and nothing scrolls sideways. Repeats the layout assertions in dark. In test mode asserts `notice-card` is hidden.

  **Done Criteria:**
  - [ ] Start layout with headline, drop zone and sample chips
  - [ ] Inline Before you start card that does not block the page
  - [ ] What you get back card on wide screens
  - [ ] Tour removed and its key unused
  - [ ] Light and dark at four widths
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A first-time visitor sees in one glance what the tool does, where to drop a file and which sample to try, with the safety note beside it instead of a wall in front of it.
  - **How we'll check:** run `npx playwright test tests/ui-e17-start.spec.js`, expect exit code 0; the test opens the page as a first-time visitor, checks the layout and notice, loads a sample without a tour, and checks wide and phone widths in both themes.
  - **If this fails, the user sees:** A legal modal and a tour before anything else, or a start screen that does not say what the tool is for.

- [x] `UI-E18` | CRITICAL | Download from the workspace: the steps, the Export step and go-export retired, Download and Copy in an action bar, the Saved panel's structure, and every affected spec migrated (branch: `phase/ui-e18`)

  > Test: Load the tickets sample, decide the card, press Download cleaned file in the bar above the data, and confirm the Saved panel appears with Save a restore key.

  **Entry Criteria:**
  `UI-E17` complete

  **Exit Criteria:**
  `action-bar` sits at the top of `review-step`, sticky under the header, with `status-line` on its right: while anything must be decided `status-blocked` reads `1 item needs you before you download` (`2 items need you before you download`) and `go-to-decision` "Go to it" opens the existing Check these panel (replaced in `UI-E21`), and `download-clean` "Download cleaned file" is present, disabled, with `aria-describedby` on `status-blocked`; when nothing must be decided, `status-ready` reads `Ready. 117 details changed.` (the count of changed findings) and `copy-clean` "Copy text" and `download-clean` (`btn-primary`) are enabled. The stepper (`stepper`, `step-add`, `step-review`, `step-export`, `check-badge`, `stepper-hint`), `go-export` and the Export step (`export-step` and every `export-*` id) are removed. Pressing `download-clean` downloads the cleaned file as before and shows `done-panel` in place of the preview with `done-back` "Back to support-tickets.csv" (returns to the workspace as it was), `done-title` `Saved support-tickets-clean.csv`, `download-report-md` "Download report", `download-report-json` "JSON" and `save-key-open` "Save a restore key"; `UI-E24` completes its content. These specs are rewritten to the new path, keeping every assertion about outputs, reports, gating, storage and network: `tests/ui-e1-add.spec.js`, `tests/ui-e5-export.spec.js`, `tests/ui-e9-path.spec.js`, `tests/ui-e12-feedback.spec.js`, `tests/ui-e13-wayfinding.spec.js`, `tests/int-e2-e2e.spec.js`, `tests/int-e3-round.spec.js`, `tests/int-e4-leak.spec.js`, `tests/core-e9-reserve.spec.js`, `tests/core-e10-no-values.spec.js`, `tests/core-e11-roundtrip.spec.js` and `tests/auth-e1-key.spec.js`, plus any other that fails for the same reason. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e18-download.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error or request other than the page. Loads tickets and asserts `status-blocked`, `download-clean` disabled with `aria-describedby`, and that `stepper`, `go-export` and `export-step` do not exist. Decides the required item through `go-to-decision` and the panel, asserts `status-ready` matches `^Ready\. \d+ details changed\.$`, clicks `download-clean`, and asserts the download name `support-tickets-clean.csv` and that its text equals `window.__pii.output().text`. Asserts `done-panel` with its five test ids, downloads both reports and checks them against the report specs, opens `save-key-open` and asserts `key-dialog`, then `done-back` and asserts the workspace returns with the same decisions. Repeats the download for the other three samples.

  **Done Criteria:**
  - [ ] Action bar with status, Copy and Download
  - [ ] Steps, Export step, go-export and check badge removed
  - [ ] Saved panel structure after Download
  - [ ] Twelve earlier specs migrated with no assertion weakened
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person downloads the cleaned file from the bar above their data, without a separate Export step, and lands on a short Saved panel.
  - **How we'll check:** run `npx playwright test tests/ui-e18-download.spec.js`, expect exit code 0; the test walks every sample to a download from the action bar, compares bytes with the engine, and checks the Saved panel's buttons and the way back.
  - **If this fails, the user sees:** No way to download, a Download button that never enables, or a dead end after downloading.

- [x] `UI-E19` | CRITICAL | The workspace layout: file switcher, view switch with Cleaned first, rail beside the preview, panels closed, and the data above the fold (branch: `phase/ui-e19`)

  > Test: Load the tickets sample at 1440 × 900 and confirm the first table row is on screen without scrolling, the view is Cleaned, and the file name sits in the bar above it.

  **Entry Criteria:**
  `UI-E18` complete

  **Exit Criteria:**
  `review-step` matches `design/ref/review.html`'s layout: in `action-bar`, `file-switcher` (name, size line, chevron) opens `file-menu` with each `file-item` and `file-remove`, `add-another` "Add another file" (back to the start layout, keeping files), and `file-details` holding the kind, encoding, `delimiter-select` and `header-toggle`; the file sidebar `file-list` and `file-bar` are removed. `view-switch` is a `seg` with `view-clean` "Cleaned" pressed by default, `view-original` "Original", and `view-split` "Side by side" for text and JSON. At 1180 px and wider `rail` (300 to 320 px) sits left of `preview` and holds the existing findings and columns content until `UI-E20`; from 760 to 1179 px `rail-summary` (`119 details found, 118 handled`) sits above the preview and opens the rail as a sheet; panels never open by themselves at any width. In `preview`, `file-warnings`, `language-warning`, `saved-choices-note` and `coverage-note` are lines above the table, and `filter-changed` sits in `preview-note`. For every sample at 1024x768, 1280x720 and 1440x900, in both themes, the first table row or document line is inside the viewport with no scrolling. Specs that assume the Original view by default or the old layout are rewritten, including `tests/ui-e2-review-table.spec.js`, `tests/ui-e3-review-doc.spec.js`, `tests/ui-e11-table.spec.js`, `tests/ui-e13-wayfinding.spec.js` and `tests/int-e2-e2e.spec.js` (switching to `view-original` where they count `hl`), and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e19-layout.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. For each sample at 1024x768, 1280x720 and 1440x900, in light and dark, loads it and asserts `view-clean` has `aria-pressed="true"`, the first `grid` data row or `doc` line is inside the viewport with `window.scrollY === 0`, and `file-list` and `file-bar` do not exist. At 1440 asserts `rail` is left of `preview`; at 1280 asserts `rail-summary` reads `119 details found, 118 handled` for tickets and opens the rail as a sheet that closes on Escape. Loads two files and uses `file-switcher` to switch and `file-remove` to remove one; changes the delimiter from `file-details` and asserts a rescan.

  **Done Criteria:**
  - [ ] File switcher and menu with file details
  - [ ] Cleaned view first
  - [ ] Rail beside the preview, or a summary button below 1180 px
  - [ ] Notes and the rows filter placed above the table
  - [ ] First row on screen without scrolling at three sizes for every sample
  - [ ] Layout specs rewritten
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Right after adding a file the person sees their cleaned data under one bar that names the file and offers the download.
  - **How we'll check:** run `npx playwright test tests/ui-e19-layout.spec.js`, expect exit code 0; the test loads every sample at three sizes in both themes and asserts the first row is on screen with no scrolling, then checks the rail placement, the sheet, and the file menu.
  - **If this fails, the user sees:** Their data far down the page again, or panels that push it there.

- [x] `UI-E20` | HIGH | The findings rail: one line per type in two groups, a segmented choice on the open row, true labels for locked types, and column settings in a sheet (branch: `phase/ui-e20`)

  > Test: Load the tickets sample, open Person name in the rail, choose Mask, and confirm the table's names change to masked values and the row's example changes.

  **Entry Criteria:**
  `UI-E19` complete

  **Exit Criteria:**
  `rail` matches the PRD: `rail-intro`; `rail-people` "People and contact details" with one `rail-type` (`data-type`) per type that has a catalog `prefix` and findings, in catalog order, showing the catalog label, count and an example chip of its current result; one row open at a time, showing `treatment-seg` with the type's allowed treatments (`aria-pressed` on the current one) and `treatment-note` (Placeholder: `The same value gets the same placeholder everywhere, so the AI can still tell them apart.`; Mask: `Most of it is hidden; the last few characters stay.`; Remove: `It is taken out completely.`; Keep: `It stays as it is.`); `rail-numbers` "Numbers and secrets" with the caption `These are never swapped for placeholders.` and one `rail-chip` (`data-type`) per type without a prefix that has findings, reading `<catalog label> <count>, masked` (or `removed`, `kept`); a chip whose type allows more than one treatment opens a `treatment-seg` with those, and one that allows only one is not a button; `rail-tools` with `term-open` "Add a word to always remove", its hint, and for CSV, TSV and JSON `columns-open` "Column settings", which opens `columns-sheet` with the existing `column-row`, `column-chip` and `column-mode` restyled. `findings-panel`, `columns-panel`, `treatment-select`, `type-lock`, `panel-toggle-findings` and `panel-toggle-columns` are removed. Changing a treatment updates the preview and `status-line` at once and shows the existing Undo toast. Any earlier spec that asserts the replaced panel, selects or labels is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e20-rail.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. For each sample, asserts the `rail-type` and `rail-chip` sets and counts equal the findings by type in `fixtures/reference-values.json`, split by whether the catalog type has a `prefix`, and that every chip's rule word matches its current treatment. For tickets: opens Person name, asserts four options, chooses Mask, asserts every Requester cell in the Cleaned view is masked and the example chip changed, and that Undo restores it; asserts the Password or secret key chip is not a button and the Card number chip offers exactly Mask and Remove; opens `columns-open`, sets Requester to Skip, and asserts the Requester cells are unchanged in the Cleaned view. Repeats the layout check in dark.

  **Done Criteria:**
  - [ ] Two groups split by catalog prefix, one line per type
  - [ ] Segmented treatments with a plain note on the open row
  - [ ] Chips labelled by their real rule, controls only where there is a choice
  - [ ] Column settings in a sheet
  - [ ] Old panels and selects removed, specs updated
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person sees what was found as a short list and can change how one kind of detail is handled with one click, without a wall of dropdowns.
  - **How we'll check:** run `npx playwright test tests/ui-e20-rail.spec.js`, expect exit code 0; the test checks rows and counts against the reference values for every sample, changes and undoes a treatment, checks the locked types, and skips a column from the sheet.
  - **If this fails, the user sees:** Seventeen dropdowns before their data, or a label that says a value is removed when it is only masked.

- [x] `UI-E21` | CRITICAL | Decisions in context: the needs-you card with the sentence around the value, one count everywhere, a keyboard path that cannot skip a card number, and Undo for the last change only (branch: `phase/ui-e21`)

  > Test: Load the tickets sample and confirm the card above the data asks "Is this a card number?", shows the sentence from row 13, and that Mask it makes the status say Ready.

  **Entry Criteria:**
  `UI-E20` complete

  **Exit Criteria:**
  `needs-you` as the PRD states, at the top of `preview`: `needs-you-question` by type group, `needs-you-context` with the location in words (`Row 13, Description`, `Record 3, messages[].text`, `Line 12`) and up to 60 characters either side with the value in a `<mark>`, `needs-you-reason`, `needs-you-progress` when there is more than one item, `decide-change` labelled with the type's current treatment as a verb (`Swap it`, `Mask it`, `Remove it`; the tickets card reads `Mask it`) and `decide-keep` "Keep it". Required items come first in file order; after each decision the card shows the next undecided item in that order, never an earlier one, focus moves to its `decide-change`, and `decide-undo` "Undo" reverts exactly that decision. Keys inside the card: `c` changes, `k` keeps, Escape returns focus to `grid` or `doc`; a key never acts on an item other than the one shown, and keys do nothing while `needs-you-done` shows. After the last required item `needs-you-done` reads `All decided. Your file is ready.`, `decide-undo` stays available, and focus moves to `download-clean`. `optional-note` and `check-optional` "Check 2 like this" walk the optional items in the same card, with `needs-you-skip` "Leave the rest". `go-to-decision` focuses the card. One count: `status-blocked`, `needs-you-progress` and `__pii.canExport()` agree on must-decide items; optional items never appear in the blocked status; no text says items "still need your decision" when the download is allowed. A later change replaces any earlier Undo, so no toast or button can revert anything but the most recent change. `check-panel`, `check-open`, `check-count`, `check-item`, `check-apply`, `check-ignore` and `check-empty` are removed. `tests/ui-e4-check.spec.js`, `tests/ui-e10-check.spec.js` and any other spec that drives the drawer are rewritten to the card, keeping every gating assertion, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e21-decisions.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Tickets: asserts `needs-you-question` "Is this a card number?", `needs-you-context` containing `Row 13, Description` with `4111 1111 1111 1112` inside a `mark`, `decide-change` "Mask it", and `status-blocked`; presses `decide-change`, asserts `needs-you-done`, `status-ready` and focus on `download-clean`; presses `decide-undo` and asserts row 13 is shown again. Loads a CSV built in the test with two required card items (row 1 notes `My card number 4111 1111 1111 1112 was declined.`, row 2 notes `Card number 5500 0000 0000 0005 failed again.`, both failing the card checksum) and three optional names, focuses the card, presses `c`, `k`, then `k` three more times, and asserts each required item was shown once, the extra keys changed nothing, and `__pii.output().text` contains the second card and not the first. After every decision asserts `status-blocked`, `needs-you-progress` and `__pii.canExport().mustDecide` agree. Changes a treatment, then makes a decision, and asserts the only Undo available reverts the decision.

  **Done Criteria:**
  - [ ] Needs-you card with question, context sentence, reason and verbs
  - [ ] Next item in order, focus on its button, Undo for that decision
  - [ ] Keys that act only on the shown item
  - [ ] Optional items walked in the same card
  - [ ] One count across status, card and gate
  - [ ] Undo limited to the most recent change
  - [ ] Drawer removed, specs rewritten
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The one thing that needs the person appears above their data in its own sentence, and deciding it, or undoing it, does exactly what the button says.
  - **How we'll check:** run `npx playwright test tests/ui-e21-decisions.spec.js`, expect exit code 0; the test walks required items by mouse and keyboard, presses extra keys to prove nothing is decided by accident, and checks counts and Undo after every change.
  - **If this fails, the user sees:** A bare value with no context, counts that disagree, or a keyboard path that leaves a real card number in the file.

- [x] `UI-E22` | HIGH | The table preview: the columns with findings first, room for free text, row detail, and one Tab stop with arrow keys inside (branch: `phase/ui-e22`)

  > Test: Load the tickets sample at 1280 wide and confirm the Description column is visible without scrolling sideways, and pressing Enter on a row opens its full text.

  **Entry Criteria:**
  `UI-E21` complete

  **Exit Criteria:**
  The table shows the first column and the columns with at least one finding, in file order, and hides the rest; `preview-note` reads `Showing the 5 columns with personal details, plus Ticket ID.` for tickets, and `show-all-columns` "Show all 11 columns" toggles to all (`Show only columns with personal details`). A column whose average value is longer than 40 characters gets at least 30 % of the table width; at 1280 px and wider the table fits its box with no sideways scrolling for the tickets and customer samples. Cells clamp to three lines. `grid` is one Tab stop, reached by Tab from `show-all-columns`; Up and Down move a highlighted row, Enter on it opens `row-detail` (a sheet listing each field's name and full value, selectable, with `mark-selection` "Remove this" working inside it), Left and Right move a roving focus between the row's `hl` or `out` values, Enter on one opens `det-popover`, and Escape returns focus to `grid`; `out` chips are focusable only through this roving focus. A click on a row opens `row-detail` too. Any earlier spec that asserts the replaced table, focus or selection behaviour (including `tests/ui-e11-table.spec.js`) is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e22-table.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1280x720, waits for `window.__pii.ready`, and fails on any console error. For tickets and customers asserts the visible header cells are exactly the first column plus the columns with findings, `preview-note` text, that `show-all-columns` reveals the rest, and that the table's `scrollWidth` equals its `clientWidth`. Focuses `show-all-columns`, presses Tab, and asserts focus is on `grid`; presses Down twice and Enter, and asserts `row-detail` shows the second row's full Description; selects a word in it and asserts `mark-selection`; presses Escape and asserts focus is on `grid`; presses Right and Enter and asserts `det-popover`. Asserts one more Tab leaves the table.

  **Done Criteria:**
  - [ ] First column plus columns with findings, and Show all
  - [ ] Free text given room, no sideways scroll at 1280 and wider
  - [ ] Row detail with selectable full text
  - [ ] One Tab stop with rows and values reached by arrow keys
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person can read their cleaned notes without hunting sideways, open any row in full, and move through the table by keyboard without tabbing past every highlight.
  - **How we'll check:** run `npx playwright test tests/ui-e22-table.spec.js`, expect exit code 0; the test checks visible columns and widths, row detail and selection, and the Tab and arrow-key path.
  - **If this fails, the user sees:** Notes cut off at the edge, or a hundred Tab stops before they can download.

- [x] `UI-E23` | MEDIUM | The document views: the JSON view equal to the download, readable JSON Lines, and chips that stay with their values (branch: `phase/ui-e23`)

  > Test: Load the chat log sample and confirm each record is its own block with indentation, and that a JSON file's Cleaned view matches its download.

  **Entry Criteria:**
  `UI-E22` complete

  **Exit Criteria:**
  For JSON the Cleaned and Side by side views equal the downloaded text byte for byte, including field names that were changed, and those changes can be opened in `det-popover` and kept like any other finding. For JSON Lines each record shows as its own block, pretty-printed with two spaces, and each block parses to the same value as its line of `__pii.output().text`. `out` and `hl` never wrap away from their values (`white-space: nowrap` on short values; long values wrap inside their own box). `doc` is one Tab stop with the same Left, Right, Enter and Escape behaviour as `grid`. Any earlier spec that asserts the replaced document behaviour (including `tests/ui-e3-review-doc.spec.js`) is updated so byte equality applies to JSON and parse equality to JSON Lines, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e23-docs.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Loads a JSON file built in the test with an email as a field name and asserts the Cleaned view text equals `__pii.output().text` and the field-name change opens `det-popover`. Loads the chats sample and asserts one block per record, two-space indentation, and that `JSON.parse` of each block equals `JSON.parse` of the matching output line. Asserts no `out` chip's bounding box spans two lines for values under 30 characters. Tabs to `doc`, presses Right and Enter, and asserts `det-popover`.

  **Done Criteria:**
  - [ ] JSON view equal to the download, field names included
  - [ ] JSON Lines one block per record, parse-equal to the output
  - [ ] Chips that stay with their values
  - [ ] Keyboard path in documents
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** What the person reviews in a JSON or chat log is exactly what they download, laid out so each record can be read.
  - **How we'll check:** run `npx playwright test tests/ui-e23-docs.spec.js`, expect exit code 0; the test compares the JSON view with the output, parses each JSON Lines block, checks chip wrapping, and the keyboard path.
  - **If this fails, the user sees:** A preview that differs from the file, or chat logs as one unreadable line.

- [x] `UI-E24` | HIGH | The Saved panel: what was saved, three checks before pasting, the restore key promoted and named, and the report (branch: `phase/ui-e24`)

  > Test: Decide the tickets sample's card, press Download, and confirm the Saved panel names the file, shows three checks and offers Save a restore key as its main button.

  **Entry Criteria:**
  `UI-E23` complete

  **Exit Criteria:**
  `done-panel` matches `design/ref/downloaded.html` with the PRD's labels: `done-back`, `done-title`, `done-summary` (`117 personal details were changed and 2 were left as they were.`, singular forms for 1, and `and 1 was kept by you` when the person kept one), `done-check` "Before you paste it" with exactly three items, `done-key` (`This tab remembers what [NAME_1] stands for, and 69 more, until you close it.`, from the selected source's count) with `save-key-open` (`btn-primary`) and `done-restore` "Put values back now" (to `#/restore` with this file's source selected), and `download-report-md`, `download-report-json` and the line about values. A restore key downloads as `<file base>-restore-key-<yyyy-mm-dd>.json` with the date from the page's clock, and the key dialog keeps its rules. When the file has no placeholders, `done-key` is hidden. The full "What it doesn't check" list appears only in About's `not-checked` section; `done-skips-link`, `notice-what-link` and the report link to it. The first `copy-clean` in a tab shows the toast `Cleaned text copied.` with `done-key`'s sentence as a second line. Any earlier spec that asserts the old Export content or key file name (including `tests/auth-e1-key.spec.js`) is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e24-saved.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Tickets: decides the required item, clicks `download-clean`, and asserts `done-title`, `done-summary`, three `li` in `done-check`, `done-key` text with 69, and `save-key-open` with `btn-primary`. Saves a key with a 12-character passphrase and asserts the file name `support-tickets-restore-key-2026-03-02.json`. Clicks `done-restore` and asserts `#/restore` with `__pii.sources()` showing this file selected. Clicks back to the workspace and asserts the same view and decisions. Loads a text with no placeholder findings, downloads, and asserts `done-key` is hidden. Visits every route and asserts the full not-checked list appears only on About.

  **Done Criteria:**
  - [ ] Saved panel with title, summary, checks and back
  - [ ] Restore key promoted, counted and named by file and date
  - [ ] Reports from the Saved panel
  - [ ] The not-checked list in full only on About
  - [ ] Copy toast with the key reminder
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** After downloading, the person knows exactly what was saved, what to check before pasting, and that they need a restore key if they want names back tomorrow.
  - **How we'll check:** run `npx playwright test tests/ui-e24-saved.spec.js`, expect exit code 0; the test downloads the tickets sample, checks every part of the Saved panel, saves and names a key, follows both ways out, and checks where the not-checked list appears.
  - **If this fails, the user sees:** A download with no confirmation, or a restore key they never knew they needed.

- [x] `UI-E25` | HIGH | Put values back: two live panes, a named source, the key behind a button, and honest results for unknown, reformatted, mismatched and colliding placeholders (branch: `phase/ui-e25`)

  > Test: Clean the tickets sample, open Put values back, type "Call [Name_1] about [NAME_40]" and confirm Maria Gonzalez comes back, [NAME_40] is listed as not recognised, and the mismatch warning shows.

  **Entry Criteria:**
  `UI-E24` complete

  **Exit Criteria:**
  `screen-restore` matches `design/ref/restore.html` with the PRD's labels: `restore-heading` "Put real values back", the explainer, `restore-source` from the selected source (`Using 70 placeholders from support-tickets.csv, cleaned in this tab at 10:42.`), `restore-source-select` when there is more than one source, `restore-key-link` opening `key-unlock-dialog` (`key-file`, `key-pass`, `key-unlock`, `key-status`, and `key-use` "Use this key", which selects the key), and `restore-input` and `restore-output` side by side at 1024 px and wider and stacked below. The output updates within 150 ms of typing, using `restoreReply`; `restore-run`, `map-session` and `map-key` are removed. Results: restored values in `<mark>`; `restore-stats` (`6 filled, 1 not recognised`, or `6 filled`); `restore-unknown` naming each unknown placeholder with `The AI changed it or it isn't in this file.`; `restore-normalized` (`2 were written differently by the AI, like [Name_1], and were matched anyway.`); `restore-mismatch` (`Some placeholders don't belong to support-tickets.csv. If this answer is about another file, use that file's restore key.`) when `mismatch` is true; `restore-collision` from `CORE-E14`; `restore-copy` "Copy" as the only `btn-primary`; and the warning line. With no source, `restore-output` reads `Nothing to put back yet. Clean a file in this tab, or use a saved restore key.` `restore-pick` "Restore a file" is disabled with `Clean a file in this tab, or use a saved restore key.` beside it until a source exists, and its results appear only in `restore-file-status`. Any earlier spec that asserts the old Restore layout, `restore-run`, `map-session` or `map-key` (including `tests/ui-e6-restore.spec.js`, `tests/ui-e13-wayfinding.spec.js`, `tests/auth-e1-key.spec.js` and `tests/core-e14-restore-sources.spec.js`) is rewritten in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e25-restore.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. On a fresh tab asserts the no-source message and `restore-pick` disabled with its reason. Cleans tickets, opens `#/restore`, asserts `restore-source` names the file and 70, types `Call [Name_1] about [NAME_40]`, and within 500 ms asserts `restore-output` contains `Maria Gonzalez`, `restore-normalized` mentions `[Name_1]`, `restore-unknown` lists `[NAME_40]`, and `restore-mismatch` is visible. Saves a key in a second fresh context from the customer sample, unlocks it here through `restore-key-link`, asserts the source is unchanged until `key-use`, and that `restore-source-select` then lists both. Asserts exactly one visible `btn-primary`, side-by-side panes at 1280 and stacked at 390. Restores the tickets cleaned file through `restore-pick` and asserts the bytes equal the original.

  **Done Criteria:**
  - [ ] Two live panes and one primary button
  - [ ] Source named, chosen explicitly when there are several
  - [ ] Key unlocked from a dialog and used only on request
  - [ ] Unknown, reformatted, mismatched and colliding placeholders reported in plain words
  - [ ] File restore gated with its own status
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Pasting the AI's answer shows the real values at once, says which file they came from, and points out anything it could not or should not fill.
  - **How we'll check:** run `npx playwright test tests/ui-e25-restore.spec.js`, expect exit code 0; the test restores with no source and with one, types reformatted and foreign placeholders, unlocks a key from another file and checks it is used only when chosen, and restores a file.
  - **If this fails, the user sees:** A blank result, a contradictory source line, or the wrong person's details with no warning.

- [x] `UI-E26` | MEDIUM | Settings and dialogs: remember that persists and copy that matches it, team rules any time with terms, focus that stays in dialogs and comes back, refused files named, and a paste box that starts empty (branch: `phase/ui-e26`)

  > Test: Turn Remember my settings off, reload, and confirm it is still off; then export team rules without changing anything and confirm the file includes the custom terms.

  **Entry Criteria:**
  `UI-E25` complete

  **Exit Criteria:**
  `remember-toggle` "Remember my settings on this computer" defaults to on; turning it off stores `"remember": false` inside `simple-pii:choices:v1` (no new key) and nothing else is saved while it is off; the setting survives reloads. `trust-strip` reads `Your settings (never your data) are remembered on this computer. You can turn that off in Settings.` `rules-export` "Export team rules" is always enabled, `rules-include-terms` is checked by default, `rules-name` (default `Team rules`) is saved in the file as `name`, the file is `simple-pii-rules-<yyyy-mm-dd>.json` with the date from the page's clock, and importing shows `rules-status` `Loaded "Team rules": 3 types, 2 columns, 1 word.` Every dialog and sheet (`paste-dialog`, `term-dialog`, `key-dialog`, `key-unlock-dialog`, `settings-dialog`, `det-popover`, `row-detail`, `columns-sheet`, `file-menu`, the rail sheet) moves focus to its first field or button on open, keeps Tab inside, closes on Escape, and returns focus to the control that opened it; after a file loads, focus moves to `file-switcher`. A batch of files, or a file added during a scan, lists every file it could not load and why in `load-error`, one line each, and nothing is dropped silently. `paste-dialog` opens empty each time, and a second load with the same name is named ` (2)`. Any earlier spec that asserts the replaced settings labels, storage or focus (including `tests/ui-e7-settings.spec.js` and `tests/ui-e12-feedback.spec.js`) is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e26-settings.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Turns `remember-toggle` off, changes a treatment, reloads, and asserts the toggle is off and `simple-pii:choices:v1` holds only `remember: false`. Turns it on, adds a term, exports rules without other changes, and asserts the file name `simple-pii-rules-2026-03-02.json` and that `terms` and `name` are present; imports it in a new context and asserts the `rules-status` text. For each dialog and sheet opens it from its control, asserts focus inside, presses Tab 30 times and asserts focus never leaves, presses Escape and asserts focus is back on the opener. Drops a `.png`, a `.csv` and a `.zip` together and asserts two lines in `load-error` naming the PNG and the ZIP. Opens `paste-dialog` twice and asserts it is empty the second time, and loads two pasted texts and asserts the second is named `pasted-text (2).txt`.

  **Done Criteria:**
  - [ ] Remember stored, honoured and described truthfully, with no new key
  - [ ] Team rules export any time, with terms and a name
  - [ ] Focus trapped and returned in every dialog and sheet
  - [ ] Every refused file named
  - [ ] Paste box empty on open and unique names
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Settings do what they say and stay that way, a team lead can share the rules in one click, and keyboard users never lose their place.
  - **How we'll check:** run `npx playwright test tests/ui-e26-settings.spec.js`, expect exit code 0; the test checks remember across reloads, exports and imports rules, tabs through every dialog, and drops mixed files.
  - **If this fails, the user sees:** A setting that turns itself back on, a greyed-out export, or focus lost behind a dialog.

- [x] `UI-E27` | MEDIUM | The phone layout and the About page in the new design (branch: `phase/ui-e27`)

  > Test: Open the tickets sample at 390 wide and confirm rows show as cards, the needs-you card fits, and Download sits in a bar at the bottom.

  **Entry Criteria:**
  `UI-E26` complete

  **Exit Criteria:**
  Below 760 px wide the workspace matches `design/ref/review-phone.html`: `action-bar` holds `file-switcher` and `view-switch` only; `needs-you` stacks its buttons full width; `rail-summary` opens the rail as a full-height sheet; table rows render as `row-card`s (the first column and the next text column as a caption line, the changed values as chips, then the long text); and `mobile-bar`, fixed to the bottom, holds `download-clean` full width with the blocked reason under it, or with `copy-clean` beside it when ready. Text and JSON keep their document view. The About page uses the new type scale, a 760 px reading column and 18 px section headings, with the same sections and ids as before and `not-checked` holding the one full list. No route scrolls sideways at 320, 360, 390 or 430 px in either theme. Any earlier spec that asserts the old narrow layout or About styling is updated in this phase, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e27-phone.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` with Playwright's `iPhone 13` device in a fresh context and fails on any console error. Loads tickets and asserts `row-card`s instead of table rows and `mobile-bar` at the bottom with `download-clean` disabled and the reason under it; decides the item and asserts `download-clean` enabled and the download equal to `window.__pii.output().text`. Opens `rail-summary` and asserts the sheet covers the screen and closes on Escape. For widths 320, 360, 390 and 430 in both themes visits every route and asserts `scrollWidth` equals the viewport width. On About asserts the section ids are unchanged and the not-checked list appears once.

  **Done Criteria:**
  - [ ] Row cards and a bottom download bar on phones
  - [ ] Rail and needs-you card that fit a phone
  - [ ] About page in the new type scale with the same sections
  - [ ] No sideways scroll from 320 to 430 px
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** On a phone the person can still decide, check and download a cleaned file, and the About page reads like the rest of the product.
  - **How we'll check:** run `npx playwright test tests/ui-e27-phone.spec.js`, expect exit code 0; the test runs the tickets sample on a phone profile to a download, opens the rail sheet, and checks every route at four phone widths in both themes.
  - **If this fails, the user sees:** A page that slides sideways, a table they cannot read, or no Download button on a phone.

- [x] `INT-E5` | HIGH | Round check: every screen against the design references, the main path in three clicks, outputs unchanged, both themes, zero network requests (branch: `phase/int-e5`)

  > Test: Run the round check and confirm every sample goes from its sample chip to a downloaded file in three clicks or fewer with no scrolling, and every screen's screenshot is saved next to its reference name.

  **Entry Criteria:**
  `UI-E27` complete

  **Exit Criteria:**
  For every sample, from the start screen, one click on the sample chip, one click per required decision, and one click on `download-clean` produce the cleaned file with no scrolling at 1280x720 and 1440x900, and its text equals `window.__pii.output().text` and the earlier rounds' expected outputs. Screenshots are written to `test-results/round3/` with exactly the names of the eleven reference images in `design/ref/`: `start-1440.png`, `start-dark-1440.png`, `review-1440.png`, `review-1280.png`, `review-1024.png`, `review-dark-1440.png`, `review-ready-1440.png`, `review-original-1440.png`, `downloaded-1440.png`, `restore-1440.png` and `review-phone-390.png`, each taken in the state its reference shows (tickets sample; ready after deciding; restore after typing the reference's text), for the reviewer to compare by eye. Across all flows the page makes no request other than the document, stores no personal value, and logs no console error; every PRD token pair passes its ratio; a keyboard-only run (Tab, arrow keys, Enter, `c`, `k`) cleans and downloads the tickets sample. `README.md` describes the new screens, the fonts and their licence, and keeps the offline check. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/int-e5-round.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in fresh browser contexts, records every request and console message, and fails on any request other than the page or any console error. For each sample at 1280x720 and 1440x900 counts clicks from the sample chip to the download, asserts `window.scrollY === 0` throughout, and compares the download with `window.__pii.output().text`. Saves the eleven screenshots to `test-results/round3/` and asserts each exists. Runs the tickets sample by keyboard only and asserts a download. Reads `localStorage`, `sessionStorage` and IndexedDB and asserts no sample value appears. Computes the PRD contrast pairs in both themes. Asserts `README.md` mentions `IBM Plex` and `OFL`.

  **Done Criteria:**
  - [ ] Sample to download in three clicks or fewer with no scrolling on every sample
  - [ ] Outputs byte-identical to the earlier rounds
  - [ ] Eleven screenshots saved under the reference names
  - [ ] Keyboard-only path to a download
  - [ ] Zero network requests, no stored personal values, contrast checked
  - [ ] README updated
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A first-time visitor goes from opening the page to a cleaned file in three clicks, on a screen that looks like the design, in either theme, by mouse or keyboard.
  - **How we'll check:** run `npx playwright test tests/int-e5-round.spec.js`, expect exit code 0; the test runs every sample to a download counting clicks and scroll, saves the screenshot set, runs the keyboard path, and checks network, storage and contrast.
  - **If this fails, the user sees:** Extra steps, scrolling to find Download, or a screen that drifts from the design.

- [x] `UI-E28` | CRITICAL | Home and Your files: the logo goes home, Home lists the loaded files, the workspace moves to #/files, and Add a file sits in the action bar (branch: `phase/ui-e28`)

  > Test: Load the tickets sample, click "Simple PII" at the top left, and confirm the start screen shows with the tickets file listed under Your files and an Open button that returns to it.

  **Entry Criteria:**
  `INT-E5` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Navigation, states. The shield mark and `app-name` are one `<a id="app-name" data-testid="app-name" href="#/">` on every route and width. `#/` and `#/files` both render `screen-clean`: `#/` shows `add-step` and `#/files` shows `review-step`; `#/files` with no file redirects to `#/`, and both redirects use `history.replaceState`. When files are loaded, `#/` also shows `home-files` "Your files" with one `home-file` per file (name; `<kind> · <file-switcher-meta text>`; status `1 item needs you` / `<n> items need you` in `--attn` when `canExport().mustDecide` is above 0, otherwise `Ready` in `--safe`; `home-file-open` "Open"; `home-file-remove` with aria-label `Remove <file name>`), and `back-to-review` is removed. Loading a file, paste or sample in the page, and `window.__pii.loadSample`, `loadText` and `select`, make that file active and go to `#/files`; `window.__pii.reset()` goes to `#/`. `nav-clean` reads "Your files", links to `#/files` when a file is loaded and to `#/` otherwise, and has `aria-current="page"` on `#/files`. `add-file` "Add a file" (`btn-secondary`, plus icon; icon only with aria-label `Add a file` below 760 px) sits right of `file-switcher` in `action-bar` and goes to `#/`; `add-another` in `file-menu` does the same. Removing the last file replaces `#/files` with `#/`, the `Removed <name>.` toast stays, and its Undo restores the file and returns to `#/files`. Browser Back from `#/files` returns to `#/` and Forward returns to the workspace with the same view and decisions; the Saved panel shows inside the workspace at `#/files`. A new `tests/helpers/ui.js` exports `loadSample(page, name)` (goes Home first when not on `#/`, clicks the chip and waits for `#/files`) and `goHome(page)`. Every earlier spec that expects the workspace or the Saved panel at `#/`, uses `nav-clean`, `back-to-review` or `add-another`, or removes the last file and uses its Undo is updated to these routes or helpers (including `tests/core-e10-no-values.spec.js`, `tests/core-e9-reserve.spec.js`, `tests/infra-e1-shell.spec.js`, `tests/int-e2-e2e.spec.js`, `tests/int-e3-round.spec.js`, `tests/int-e4-leak.spec.js`, `tests/ui-e12-feedback.spec.js`, `tests/ui-e13-wayfinding.spec.js`, `tests/ui-e14-language.spec.js`, `tests/ui-e16-controls.spec.js`, `tests/ui-e19-layout.spec.js`, `tests/ui-e24-saved.spec.js`, `tests/ui-e26-settings.spec.js` and `tests/ui-e27-phone.spec.js`), and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e28-home.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Asserts `app-name` is a link to `#/` on `#/`, `#/restore` and `#/about`. Loads tickets by its chip and asserts the hash is `#/files` and `action-bar` is visible; clicks `app-name` and asserts `add-step`, `home-files` and one `home-file` whose status reads `1 item needs you` (tickets has `canExport().mustDecide` 1); clicks `home-file-open` and asserts the workspace with the same view. Goes home, loads the email sample, goes home again and asserts two `home-file`s. Clicks `add-file` and asserts `#/`. Presses browser Back and Forward and asserts the routes, and that Back never lands on an empty hash. Asserts `window.__pii.loadSample('customers')` lands on `#/files` and `window.__pii.reset()` on `#/`. Removes the only file from the workspace and asserts `#/`, the `Removed` toast, and that its Undo returns to `#/files`. With no file loaded, visits `#/files` and asserts `#/`. Checks `nav-clean` text "Your files", its `href` before and after loading, and `aria-current` on `#/files`. At 390 px asserts `add-file` shows its icon only, has aria-label `Add a file`, and the page does not scroll sideways.

  **Done Criteria:**
  - [ ] Logo links home everywhere
  - [ ] Home lists loaded files with status, Open and Remove
  - [ ] Workspace at #/files, redirects with replaceState
  - [ ] __pii loads go to the workspace, reset goes Home
  - [ ] Your files nav and Add a file in the action bar
  - [ ] Removing the last file keeps its Undo
  - [ ] Shared test helpers and every affected spec updated
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person can always click Simple PII to get home, add another file from there or from the bar above their data, and jump back into any file they loaded.
  - **How we'll check:** run `npx playwright test tests/ui-e28-home.spec.js`, expect exit code 0; the test loads files, goes home by the logo and by Add a file, reopens files from Home, uses Back and Forward, removes and restores the last file, and checks the redirect.
  - **If this fails, the user sees:** No way back to the start screen except a hidden menu item.

- [x] `UI-E29` | HIGH | Header and Settings: a proper cog, the light and dark choice moved into Settings with Match my computer, and a settings dialog laid out on one grid (branch: `phase/ui-e29`)

  > Test: Open Settings from the cog, choose Dark under Appearance, close it, reload, and confirm the page is still dark and the header has no separate theme icon.

  **Entry Criteria:**
  `UI-E28` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Header and Settings, states. `theme-toggle` is removed; the header's right side holds `privacy-badge` and `settings-open` only, and below 760 px the header shows the logo, `nav-menu`, `privacy-badge` (icon only) and `settings-open`. `settings-open` draws, at 20 × 20 in `viewBox="0 0 24 24"` with `fill="none"`, `stroke="currentColor"` and `stroke-width="1.75"`, one `<path>` for the ring and eight square teeth (tips at radius 10, ring outer radius 7.5, one tooth at 12 o'clock and one every 45°) and one `<circle cx="12" cy="12" r="3">`. `settings-dialog` has the sections Appearance (`theme-seg` with `theme-light`, `theme-dark`, `theme-system`), Your settings (`remember-toggle`, its label, and the sentence `Your settings are remembered on this computer. Your data never is.`), Team rules (`rules-name` with its label above it, `rules-include-terms`, then `rules-export` and `rules-pick` relabelled "Import team rules" in one row, still opening the hidden `rules-import` input, then `rules-status`) and Saved data (`clear-saved` with the sentence `Removes your remembered choices, your light or dark choice and the notice flag from this browser.`), with `settings-close` "Close"; section headings are 18 px, text-field labels sit above their fields, and checkboxes keep their label to the right, vertically centred. `<html data-theme>` is always `light` or `dark`; `system` follows `prefers-color-scheme` live; with nothing stored the page uses `system`, `theme-system` is pressed, and nothing is written; `simple-pii:theme` is written only when an option is pressed, whether or not `remember-toggle` is on; `clear-saved` removes it and `theme-seg` then shows Match my computer. About's storage list says `simple-pii:theme ('light', 'dark' or 'system')`. `tests/helpers/ui.js` gains `setTheme(page, 'light' | 'dark' | 'system')`, which opens Settings, presses the option and closes it, and every earlier spec that clicked `theme-toggle` uses it (`tests/int-e1-large.spec.js`, `tests/ui-e16-controls.spec.js`, `tests/ui-e15-tokens.spec.js`, `tests/ui-e13-wayfinding.spec.js`, `tests/int-e2-e2e.spec.js`, `tests/int-e3-round.spec.js`, `tests/ui-e21-decisions.spec.js`, `tests/ui-e18-download.spec.js`, `tests/ui-e27-phone.spec.js`, `tests/ui-e14-language.spec.js`, `tests/ui-e11-table.spec.js`, `tests/int-e5-round.spec.js`, `tests/ui-e9-path.spec.js` and `tests/infra-e1-shell.spec.js`). The `tests/ui-e16-controls.spec.js` test "theme icons differ between themes…" is rewritten to assert the `settings-open` cog in both themes (the same shape; the stroke resolves to `--ink`), and the `theme-toggle` entry leaves the contrast map in `tests/ui-e14-language.spec.js`. Specs that assert the old settings layout, the "Choose rules file" label or the Saved data sentence (including `tests/ui-e7-settings.spec.js`, `tests/ui-e13-wayfinding.spec.js` and `tests/ui-e26-settings.spec.js`) are updated, the storage-key checks in `tests/ui-e17-start.spec.js`, `tests/int-e2-e2e.spec.js`, `tests/ui-e12-feedback.spec.js` and `tests/ui-e7-settings.spec.js` keep passing, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e29-settings-theme.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context with `colorScheme: 'light'`, waits for `window.__pii.ready`, and fails on any console error. Asserts no element with `data-testid="theme-toggle"` exists and the header's right side holds `privacy-badge` and `settings-open` only. Asserts the cog has one `circle` with `r="3"` and one `path`, and for k = 0…7 that `path.isPointInFill` is true at radius 9 on the angle k·45° from 12 o'clock and false at radius 9 on k·45° + 22.5°. Opens Settings and asserts the four section headings in order, `theme-system` pressed, `localStorage['simple-pii:theme']` absent, the `label[for="rules-name"]` bottom above the `rules-name` top, and that `remember-toggle` and `rules-include-terms` each share a vertical centre with their label text within 4 px. Presses `theme-dark` and asserts `data-theme="dark"` at once; reloads and asserts dark and `localStorage['simple-pii:theme'] === 'dark'`. Presses `theme-system`, emulates `colorScheme: 'dark'` and asserts `data-theme="dark"`, then `'light'` and asserts `light`. Presses `clear-saved` and asserts the key is gone and `theme-system` is pressed. Asserts `rules-export` and `rules-pick` share a top within 2 px and `rules-pick` reads "Import team rules". At 390 px asserts the header shows `nav-menu`, the logo, `privacy-badge` and `settings-open` with no sideways scroll.

  **Done Criteria:**
  - [ ] Header theme icon removed and a proper cog drawn
  - [ ] Appearance in Settings with Match my computer by default, stored only when chosen, cleared by Clear saved data
  - [ ] Settings dialog on one grid with aligned labels and button rows
  - [ ] Theme helper used by every earlier spec, icon and contrast specs rewritten
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The header is calm, the settings cog looks right, and light, dark or match-my-computer is chosen in one tidy Settings dialog.
  - **How we'll check:** run `npx playwright test tests/ui-e29-settings-theme.spec.js`, expect exit code 0; the test checks the header, the cog's eight teeth, the dialog layout, the three theme choices across reloads, system changes and Clear saved data, and the phone header.
  - **If this fails, the user sees:** A lumpy gear, two theme controls, or a settings dialog with fields out of line.

- [x] `UI-E30` | CRITICAL | One meaning per colour: blue for changed, yellow only for needs a look, plain with a dotted underline for kept, no type tags inside values, a legend, and kept counts (branch: `phase/ui-e30`)

  > Test: Load the tickets sample, switch to Original, and confirm changed values are blue, only Dallas, Austin and one card number are yellow, and marking Sam Rivera "Not sensitive anywhere" turns every Sam Rivera plain.

  **Entry Criteria:**
  `UI-E29` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, One meaning per colour, states. Every `out` has `data-status="applied"`, `title` `<type label>` and `aria-label` `<type label>, changed`. An applied `hl` has `background: var(--tok-bg); color: var(--tok); text-decoration: underline solid 2px var(--tok)`. A pending `hl` keeps today's look (`--mark` fill, dashed 2 px `--attn` bottom border, `?` after). An `ignored` or `kept` `hl` (`data-status="kept"` for every value of a type under a Keep treatment) has a transparent background, inherited colour, no border and `text-decoration: underline dotted 1px var(--muted)`. These hold in the Cleaned and Original views and in text, JSON and JSON Lines documents. `.hl::before`, `data-tag` and the short type tag table are removed; no `hl` or `out` has `::before` content and only a pending `hl` has `::after` content. `color-legend` in `preview-note` shows three swatches labelled "Changed", "Needs a look" and "Kept as is". `det-ignore` turns that value plain and shows the toast `Marked as not sensitive.` with Undo; `det-ignore-all` turns every value with the same text and type plain and shows `Marked <n> values not sensitive.` with Undo; `det-apply` shows `Changed it.` with Undo. `rail-count` reads `<n> found`, or `<n> found, <k> kept` when k is above 0 (k = the type's `ignored` values plus, under Keep, all its values), and a Numbers and secrets row reads `<label> <rail-count text>, <rule word>`. On Put values back, restored values (`mark.restore-hit`) use the applied style and unknown placeholders (`.restore-left-as-is`) `outline: 1.5px dashed var(--attn)`; `--mark` is not used on that screen. Every earlier spec that asserts yellow on applied or restored values, the old ignored style, type tags, a bare-number rail count or the old chip text (including `tests/ui-e2-review-table.spec.js`, `tests/ui-e11-table.spec.js`, `tests/ui-e15-tokens.spec.js`, `tests/ui-e20-rail.spec.js`, `tests/ui-e21-decisions.spec.js`, `tests/ui-e22-table.spec.js`, `tests/ui-e6-restore.spec.js`, `tests/ui-e25-restore.spec.js` and `tests/int-e5-round.spec.js`) is updated, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e30-colours.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. For tickets in light and dark, in both views, collects every `hl` and `out` in `grid` and asserts each one's computed background, colour, `text-decoration` and border match its `data-status` per the Exit Criteria; that no `hl` or `out` has `::before` content other than `none` or `normal`; that `::after` content appears only on pending `hl`s; and that `color-legend` has the three labels. Asserts the `hl[data-status="pending"]` ids are exactly the ids of `window.__pii.detections()` with `status === 'pending'` (tickets: `Dallas`, `4111 1111 1111 1112` and `Austin`). In Original, opens a Sam Rivera value, presses `det-ignore-all`, and asserts every Sam Rivera `hl` is plain with a dotted underline, the toast reads `Marked 12 values not sensitive.`, the Person name `rail-count` reads `62 found, 12 kept`, and the toast's Undo brings them back. Calls `window.__pii.setTreatment('NAME', 'keep')`, asserts every NAME value has `data-status="kept"` and the dotted style in both views, then sets it back to `placeholder`. Loads the email sample and checks the same style rules in `doc`. Cleans tickets, opens `#/restore`, types `Hi [NAME_1] and [NAME_40]`, and asserts the restored value has the `--tok-bg` background, `[NAME_40]` has a dashed outline, and no element on the screen computes `--mark` as its background.

  **Done Criteria:**
  - [ ] Blue for changed, yellow for needs a look, dotted for kept, in every view
  - [ ] No type tags inside values; types in labels and titles
  - [ ] Legend in the preview note
  - [ ] Popover actions show toasts with Undo; Not sensitive anywhere covers every match
  - [ ] Kept counts in the rail
  - [ ] Put values back uses blue and a dashed outline only
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Yellow only ever means "look at this", blue means "we changed this", and a value the person called not sensitive stops asking for attention everywhere.
  - **How we'll check:** run `npx playwright test tests/ui-e30-colours.spec.js`, expect exit code 0; the test reads every highlighted value's style against its status in both views and themes, uses Not sensitive anywhere and Keep, checks counts and Undo, and checks the restore colours.
  - **If this fails, the user sees:** A page that stays yellow after they answer it, and no way to tell what needs them.

- [x] `UI-E31` | HIGH | Find what you click in tables: rail rows that select and filter their type, the same row style for both groups, and real buttons for the rail tools (branch: `phase/ui-e31`)

  > Test: Load the tickets sample, click Card number in the rail, and confirm only the rows with a card number show, each card value has a dark outline, and Show all rows brings the rest back.

  **Entry Criteria:**
  `UI-E30` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Finding what you click in the rail, states, for CSV and TSV previews. Each Numbers and secrets row is a `<button data-testid="rail-chip" data-type>` holding `rail-label`, `rail-count` and `rail-rule`, styled like a People and contact details row, with no `rail-type` wrapper and no `rail-type-head` id, for every type including those with one allowed treatment; the static chip is removed. Clicking any `rail-type-head` or `rail-chip` sets `aria-pressed="true"` on it, filters the table to rows holding that type, shows `type-filter` in `preview-note` reading `Showing <n> rows with <type label>` (`1 row` when singular) with `type-filter-clear` "Show all rows", outlines every value of that type with 2 px `--ink` in both views, and scrolls the first into view. Clicking the same row again, `type-filter-clear`, or Escape while focus is in the rail or the preview and no popover, dialog or sheet is open clears it; selecting another type replaces it; a file switch clears it; `go-to-decision` clears it when the item's row is hidden; below 1180 px selecting a row closes the rail sheet. The pager and the `filter-changed` row filter apply together with the selected type. A selected row whose type allows more than one treatment shows its `treatment-seg`; a type with one allowed treatment selects and filters only. Selecting a type on the 6 MB file answers within a second. `term-open` and `columns-open` are `btn-secondary btn-sm` with a plus icon and a columns icon. `chooseTreatment` and `openRailEntry` in `tests/helpers/rail.js` press `type-filter-clear` afterwards when a filter is showing. Every earlier spec or helper that asserts the static chip, the chip markup or the old row behaviour (including `tests/helpers/rail.js`, `tests/ui-e2-review-table.spec.js`, `tests/ui-e11-table.spec.js`, `tests/ui-e14-language.spec.js` and `tests/ui-e20-rail.spec.js`) is updated, `tests/core-e16-large-actions.spec.js` measures a rail-row click on the 6 MB file, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e31-rail-find.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. For tickets, for each `rail-type-head` and `rail-chip`: clicks it and asserts `aria-pressed="true"`, that every visible `grid` row holds a value with that `data-type`, that the number of visible rows (across pages) equals the number of distinct `row` values among `window.__pii.detections()` of that type (tickets: Phone number 8, Card number 2, Password or secret key 3), the `type-filter` text, that every value of that type has a 2 px outline and the rest have none; then clicks `type-filter-clear` and asserts all rows return. Asserts Password or secret key selects and filters with no `treatment-seg`, and Card number shows Mask and Remove. Asserts Escape with focus in the rail clears the selection, and Escape with `det-popover` open closes only the popover. Asserts `filter-changed` and a selected type apply together. At 1024 px asserts selecting a row closes the rail sheet. Asserts `term-open` and `columns-open` carry `btn-secondary`.

  **Done Criteria:**
  - [ ] One row style for both rail groups, every row a button
  - [ ] Clicking a row filters the table to its type and outlines its values
  - [ ] Clear by Show all rows, the same row again, scoped Escape, file switch
  - [ ] Treatment control only where there is a choice
  - [ ] Rail tools as real buttons, rail helpers leave no filter behind
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Clicking a kind of detail in the list shows exactly which rows hold it, for every kind, including the ones that are always removed.
  - **How we'll check:** run `npx playwright test tests/ui-e31-rail-find.spec.js`, expect exit code 0; the test clicks every rail row, checks the filtered rows and outlines against the engine's findings, and checks clearing, Escape, the rail sheet and the tool buttons.
  - **If this fails, the user sees:** A list they can click that does nothing visible to their data.

- [x] `UI-E32` | MEDIUM | Find what you click in documents: selecting a type shows only the lines or records that hold it, and outlines values in a JSON document (branch: `phase/ui-e32`)

  > Test: Paste three lines where the first and third hold phone numbers, click Phone number in the rail, and confirm only those two lines show with their numbers outlined.

  **Entry Criteria:**
  `UI-E31` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Finding what you click in the rail, states, for documents. With a type selected: for plain text the document renders only the lines holding that type, each as `<div data-testid="doc-line" data-line="<1-based line>">`, in both panes of Side by side, and `type-filter` reads `Showing <n> lines with <type label>`; for JSON Lines only the `doc-block`s holding that type show and it reads `Showing <n> records with <type label>`; a single JSON document is not filtered, its values of that type are outlined, the first scrolls into view, and it reads `<n> values of <type label> outlined`. Singular forms are `1 line`, `1 record` and `1 value`. With no type selected the documents render exactly as before. Values of the selected type have the 2 px `--ink` outline in every view. Clearing works as in `UI-E31`. Every earlier spec that asserts document markup affected by this change (including `tests/ui-e3-review-doc.spec.js` and `tests/ui-e23-docs.spec.js`) keeps passing or is updated without weakening, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e32-doc-find.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Calls `window.__pii.loadText('note.txt', 'Call 312-555-0148 today.\nNo number here.\nOr 312-555-0199 later.\n')`, clicks the Phone number rail row, and asserts two `doc-line`s with `data-line` 1 and 3, each holding an outlined `[data-type="PHONE"]`, and `type-filter` `Showing 2 lines with Phone number`; switches to Side by side and asserts both panes show the same two lines; clears and asserts all three lines are back. Calls `window.__pii.loadText('people.jsonl', '{"n":"a","p":"312-555-0148"}\n{"n":"b","p":"none"}\n{"n":"c","p":"312-555-0199"}\n')`, selects Phone number, and asserts two `doc-block`s and `Showing 2 records with Phone number`. Loads the chats sample (JSON), selects a type, and asserts no content is hidden, every value of the type is outlined, and the `type-filter` text reads `<n> values of <type label> outlined` with n equal to the matching detections.

  **Done Criteria:**
  - [ ] Plain text shows only matching lines in both panes
  - [ ] JSON Lines shows only matching records
  - [ ] JSON documents outline and scroll without hiding
  - [ ] Unfiltered documents unchanged
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** In an email, a chat or any text, clicking a kind of detail shows just the lines or records that hold it.
  - **How we'll check:** run `npx playwright test tests/ui-e32-doc-find.spec.js`, expect exit code 0; the test filters a pasted text, a JSON Lines file and a JSON sample and checks lines, records, outlines and clearing.
  - **If this fails, the user sees:** The list works for tables but does nothing for text.

- [x] `UI-E33` | HIGH | Readable table and text: Sans cells, chips and headers that never break mid-token, column widths with sideways scroll and a fixed first column, and plain text in Sans (branch: `phase/ui-e33`)

  > Test: Load the customer list at 1280 wide and confirm no placeholder chip or header breaks across lines, the notes read in the normal font, and the table scrolls sideways with the first column fixed.

  **Entry Criteria:**
  `UI-E32` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Reading the data, states. Table cells and plain-text documents use `IBM Plex Sans`; `IBM Plex Mono` is used only for `out` chips, masked values and JSON and JSON Lines documents. `out` has `white-space: nowrap`. Header text breaks only at spaces and after underscores (a `<wbr>` after each `_`; `word-break: normal`; `overflow-wrap: normal`). From 760 px up, each column's minimum width is the largest of its widest `out` chip in the Cleaned view, its longest header segment and `10ch`, the same in both views; a column whose average value is longer than 40 characters still gets at least 30 % of the table width; when the columns need more room than the box, the table scrolls sideways inside its box with the first column `position: sticky; left: 0` and an opaque background. Plain text keeps line breaks with `white-space: pre-wrap`. The page itself still never scrolls sideways. Every earlier spec that asserts the replaced fonts or that the table box never scrolls (including `tests/ui-e15-tokens.spec.js`, `tests/ui-e22-table.spec.js`, `tests/ui-e11-table.spec.js` and `tests/int-e5-round.spec.js`) is updated, page-level no-sideways-scroll assertions are kept, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e33-reading.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. For tickets and customers at 1024x768, 1280x720 and 1440x900, in both views: asserts every `out` has one client rect; for each header, splits its text at spaces and after every `_` into segments, and for each segment asserts a `Range` over it yields rects that all share one rounded `top`; asserts cell text computes to `IBM Plex Sans` and `out` to `IBM Plex Mono`. For customers at 1024, 1280 and 1440 asserts the table box's `scrollWidth` is greater than its `clientWidth`, sets `scrollLeft = 200`, and asserts the first column's left edge moves at most 1 px; for tickets at 1280 and 1440 asserts `scrollWidth === clientWidth`. Asserts the page's `scrollWidth` equals the viewport width throughout. Loads the email sample and asserts `doc` uses `IBM Plex Sans` with `pre-wrap`; loads the chats sample and asserts `IBM Plex Mono`.

  **Done Criteria:**
  - [ ] Sans for cells and plain text, Mono only for chips and JSON
  - [ ] Chips and headers that never break mid-token
  - [ ] Column minimums, sideways scroll in the box, fixed first column
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Notes read like normal text, placeholders stay whole, and wide files scroll cleanly with the row label always in view.
  - **How we'll check:** run `npx playwright test tests/ui-e33-reading.spec.js`, expect exit code 0; the test checks fonts, chip and header breaks at three widths, sideways scroll with a fixed first column, and the document fonts.
  - **If this fails, the user sees:** `[NAME_1` on one line and `]` on the next, and notes in a code font.

- [x] `UI-E34` | MEDIUM | Workspace leftovers: a hidden skip link, the disclosure replaced by a link, a row filter switch, Undo in the card only for its decisions, and toasts that stay out of the way (branch: `phase/ui-e34`)

  > Test: Load the tickets sample and confirm there is no visible Skip to table button, no What Simple PII doesn't check box above the data, and an All rows / Rows with personal details switch in its place.

  **Entry Criteria:**
  `UI-E33` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Leftovers, states, for the workspace and toasts. `skip-to-table` is visually hidden (clip pattern) until focused, then shows at the top left of `preview`. `coverage-note` is removed; `coverage-link` "What it doesn't check" sits at the end of `preview-note` and links to `#/about` at `not-checked`. The changed-rows checkbox becomes a `seg` whose `role="group"` element keeps `data-testid="filter-changed"`, with `rows-all` "All rows" (pressed by default) and `rows-changed` "Rows with personal details", applying together with a selected rail type. `decide-undo` shows in `needs-you` only while the latest change in the tab is a decision made in the card (`decide-change`, `decide-keep`, `c`, `k`) and undoes it; any later change hides it. `toast` is `position: fixed` 16 px from the left and bottom of the viewport (above `mobile-bar` below 760 px), at most 360 px wide; plain toasts close after 4 seconds and toasts with Undo after 8 seconds; going to another route closes them, except the redirect after removing the last file; an open dialog hides the toast, as today. Every earlier spec that uses the `filter-changed` checkbox, `coverage-note`, the visible skip link, `decide-undo` or the old toast placement and timing (including `tests/core-e16-large-actions.spec.js`, `tests/ui-e2-review-table.spec.js`, `tests/ui-e19-layout.spec.js`, `tests/ui-e23-docs.spec.js`, `tests/ui-e11-table.spec.js`, `tests/ui-e21-decisions.spec.js`, `tests/ui-e12-feedback.spec.js`, `tests/ui-e5-export.spec.js`, `tests/ui-e24-saved.spec.js` and `tests/auth-e1-key.spec.js`) is updated, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e34-leftovers.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Loads tickets and asserts `skip-to-table` has a bounding box under 2 px until focused by Tab, then is visible inside `preview`; asserts no `coverage-note`, and the `coverage-link` text and `href`. Calls `window.__pii.loadText('mixed.csv', 'n,note\n1,hello there\n2,write to maria@example.com\n3,nothing to see\n')`, presses `rows-changed` and asserts 1 row, then `rows-all` and asserts 3. On tickets asserts no `decide-undo` before a decision; decides the card with `decide-keep` and asserts `decide-undo` shows and reverts that decision; decides again, then marks a value Not sensitive in the popover and asserts `decide-undo` is gone and the toast offers Undo. Clicks `copy-clean` and asserts the `Cleaned text copied.` toast does not intersect `action-bar` and is hidden after 4.5 s. At 1280x720 on `#/restore`, clicks `restore-copy` after restoring text and asserts its toast does not intersect `restore-copy` or `restore-pick`. At 390x844 asserts a toast sits above `mobile-bar`.

  **Done Criteria:**
  - [ ] Skip link hidden until focused
  - [ ] Disclosure replaced by a quiet link
  - [ ] Row filter as a switch, together with a selected type
  - [ ] Card Undo only while the card's decision is the latest change
  - [ ] Toasts placed and timed
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The space above the data holds only what the person needs, and messages never cover the next thing they want to press.
  - **How we'll check:** run `npx playwright test tests/ui-e34-leftovers.spec.js`, expect exit code 0; the test checks the skip link, the link, the row switch on a mixed file, Undo scope, and toast placement and timing.
  - **If this fails, the user sees:** Odd buttons above the data, an Undo that undoes the wrong thing, or a message over the button they need.

- [x] `UI-E35` | MEDIUM | Put values back tidy-up: one warning beside Copy, a one-line source, and one results list (branch: `phase/ui-e35`)

  > Test: Clean the tickets sample, open Put values back, type "Hi [Name_1] and [NAME_40]", and confirm one source line, one warning beside Copy, and one results list with the mismatch first.

  **Entry Criteria:**
  `UI-E34` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Leftovers, states, for `screen-restore`. The boxed warning above the panes is removed; `restore-warning`, whose text stays `notices.restoreWarning` from the rules file, sits in one row with `restore-copy`, vertically centred. `restore-source-bar` is one row (the check icon, `restore-source`, then `restore-key-link` at its end) at 1024 px and wider, and wraps the link under the sentence below that; `restore-key-link` stays visible when `restore-source` is hidden. `restore-normalized`, `restore-unknown` and `restore-mismatch` are `li` items of one `restore-results` list under the output, mismatch first, each with an icon and no box of its own; the list is hidden when empty. `restore-collision` stays above the panes. Every earlier spec that asserts the replaced layout (including `tests/ui-e6-restore.spec.js`, `tests/ui-e25-restore.spec.js`, `tests/core-e14-restore-sources.spec.js`, `tests/ui-e13-wayfinding.spec.js` and `tests/auth-e1-key.spec.js`) is updated, with every assertion about restored text, notice texts and normalised, unknown and mismatch results kept, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e35-restore-tidy.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. On a fresh tab opens `#/restore` and asserts `restore-key-link` is visible. Cleans tickets, opens `#/restore`, and asserts exactly one visible element whose text is `notices.restoreWarning` from `fixtures/rules-v1.json`, that it is `restore-warning`, and that its vertical centre is within 4 px of `restore-copy`'s. At 1280 asserts the check icon, `restore-source` and `restore-key-link` inside `restore-source-bar` have vertical centres within 4 px; at 390 asserts the link's top is below `restore-source`'s bottom. Types `Hi [Name_1] and [NAME_40]` (the highest NAME issued for tickets is 34) and asserts `restore-results` has three `li` with `restore-mismatch` first, and that none of them has a border of its own.

  **Done Criteria:**
  - [ ] One warning in a row with Copy, text from the rules file
  - [ ] One-line source with the key link, key link always reachable
  - [ ] One results list, mismatch first
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Put values back reads top to bottom without repeated warnings or a broken source line.
  - **How we'll check:** run `npx playwright test tests/ui-e35-restore-tidy.spec.js`, expect exit code 0; the test checks the key link on a fresh tab, the warning, the source line at two widths, and the results list.
  - **If this fails, the user sees:** The same warning twice and three red boxes for one answer.

- [x] `UI-E36` | MEDIUM | Home polish: the demo card in the new colours with clean spacing, and a one-line trust line (branch: `phase/ui-e36`)

  > Test: Open Home and confirm the What you get back card shows blue-tinted values above and placeholder chips below, with no stray spaces before punctuation.

  **Entry Criteria:**
  `UI-E35` complete

  **Exit Criteria:**
  As the PRD section Polish Round 4, Leftovers, states, for Home. In `demo-card`, the "Your file" sentence marks Maria Gonzalez, (312) 555-0148 and 4111 1111 1111 1111 with the applied `hl` style, and "What you give the AI" shows `[NAME_1]`, `[PHONE_1]` and `**** 1111` as `out` chips; demo values use the `hl` and `out` classes with `data-status="applied"` but no `data-testid`; there is no visible gap before `.` or `,`, and no value wraps inside itself at 1180 px and wider. `trust-strip` reads `Runs in this browser tab. Nothing is uploaded. You check every change before you download.` on one line at 1280 px and wider; its settings line is removed (the remember sentence lives in Settings since `UI-E29`). Every earlier spec that asserts the old trust line (including `tests/ui-e1-add.spec.js`, `tests/ui-e14-language.spec.js`, `tests/ui-e17-start.spec.js` and `tests/ui-e26-settings.spec.js`) is updated, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e36-home.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. Asserts `#demo-card .hl` has three elements with the applied style (`--tok-bg` background) and `#demo-card .out` three chips, each with one client rect and none with a `data-testid`; asserts the right edge of each value is within 3 px of the left edge of the following `.` or `,` character (measured with a `Range`). Asserts `trust-strip` text and that it occupies one line at 1280. Opens Settings and asserts the remember sentence is there. Repeats the demo-card style checks in dark.

  **Done Criteria:**
  - [ ] Demo card in the new colours with clean spacing
  - [ ] One-line trust line
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The home screen's example matches what the person will see in their own data.
  - **How we'll check:** run `npx playwright test tests/ui-e36-home.spec.js`, expect exit code 0; the test checks the demo card's styles, spacing and wrapping, and the trust line.
  - **If this fails, the user sees:** An example that looks different from the real screen.

- [x] `INT-E6` | HIGH | Polish round check: home from every screen, one meaning per colour everywhere, rail finding for every type, no broken chips or headers, outputs unchanged, zero network requests (branch: `phase/int-e6`)

  > Test: Run the polish round check and confirm every sample passes the colour, navigation, rail and reading checks in both themes, and the screenshot set is saved.

  **Entry Criteria:**
  `UI-E36` complete

  **Exit Criteria:**
  For every sample, in light and dark, at 1280x720 and 1440x900: `app-name` returns to Home from `#/files`, `#/restore`, `#/about` and the Saved panel; every `hl` and `out` matches the PRD colour table for its status in both views; every rail row selects and filters its type; no `out` and no header breaks mid-token; cleaned output equals `window.__pii.output().text` and the earlier rounds' expected outputs; the page makes no request other than the document and logs no console error. At 390x844 and 1024x768, in both themes, Home with files, the workspace with a selected rail type, Settings and Put values back do not scroll sideways, and Put values back shows restored values in the applied style and no `--mark`. After all flows `localStorage` holds only `simple-pii:` keys, `simple-pii:theme` is absent or one of `light`, `dark` or `system`, and no sample value appears in `localStorage`, `sessionStorage` or IndexedDB. Screenshots of Home with files, the workspace (Cleaned and Original), a selected rail type, Settings, the Saved panel and Put values back at 1440x900 in both themes, and the workspace at 390x844, are saved to `test-results/round4/`. `README.md` describes Home, Your files, Settings' Appearance and the colour legend. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/int-e6-polish.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in fresh browser contexts, records every request and console message, and fails on any request other than the page or any console error. Has one `test()` per sample and theme, each running the checks in the Exit Criteria for that sample at both sizes using `tests/helpers/ui.js`, and separate `test()`s for the 390x844 and 1024x768 checks, the storage check and the screenshot set, so no test exceeds the configured timeout. Asserts each screenshot file exists. Asserts `README.md` mentions `Your files`, `Match my computer` and `Needs a look`.

  **Done Criteria:**
  - [ ] Home reachable from every screen
  - [ ] Colours, rail finding and reading rules hold for every sample and theme
  - [ ] Narrow widths, storage and outputs checked, zero network requests
  - [ ] Screenshot set saved
  - [ ] README updated
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The whole tool reads as one finished product: easy to get home, colours that mean one thing, and a list that shows where things are.
  - **How we'll check:** run `npx playwright test tests/int-e6-polish.spec.js`, expect exit code 0; the test runs every sample through navigation, colour, rail and reading checks in both themes, checks narrow widths and storage, and saves the screenshot set.
  - **If this fails, the user sees:** One screen that still behaves like the old build.

- [x] `UI-E37` | HIGH | Wordmark and rail rows: the Simple PII header link styled as the product name, and Numbers and secrets rows on one line (branch: `phase/ui-e37`)

  > Test: Load the tickets sample and confirm "Simple PII" at the top left is dark and not underlined, and each Numbers and secrets row shows its name, count and rule on one line.

  **Entry Criteria:**
  `INT-E6` complete

  **Exit Criteria:**
  As the PRD section Polish Round 5, Header wordmark and Numbers and secrets rows, state. `#app-name` computes `color` equal to `--ink`, `text-decoration-line: none` and `font-weight: 600` at rest and on hover, in light and dark; the shield inside it keeps `--tok`; `:focus-visible` shows the standard ring. Each `rail-chip` has exactly two element children, `rail-label` and `span.rail-meta` (holding `rail-count`, the text `, ` and `rail-rule`), and no text nodes as direct children; its grid is `minmax(0, 1fr) auto` with `align-items: start`; `rail-meta` has `white-space: nowrap`. Every `rail-chip`'s text content is unchanged (for example `Card number 2 found, masked`), so the text assertions in `tests/ui-e11-table.spec.js`, `tests/ui-e20-rail.spec.js` and `tests/ui-e30-colours.spec.js` keep passing, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e37-wordmark-rows.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. In light and dark: asserts `#app-name` computed colour equals the resolved `--ink`, `text-decoration-line` is `none` at rest and while hovered, and the `svg` inside it computes `--tok`. Loads tickets and for every `rail-chip` asserts two element children (`rail-label`, `.rail-meta`), no direct non-whitespace text nodes, and that the bounding boxes of `rail-count` and `rail-rule` share a top within 2 px with each other and with `rail-label`'s first line (each chip's `rail-label` fits on one line at 1440); asserts `Card number`'s chip text is `Card number 2 found, masked`. Repeats the row checks at 1024x768 in the rail sheet and at 390x844.

  **Done Criteria:**
  - [ ] Header link styled as the wordmark in both themes
  - [ ] Numbers and secrets rows on one line, text unchanged
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** "Simple PII" reads as the product name, and every row in Numbers and secrets reads on one line like the rows above it.
  - **How we'll check:** run `npx playwright test tests/ui-e37-wordmark-rows.spec.js`, expect exit code 0; the test checks the wordmark's style in both themes and the structure and line alignment of every Numbers and secrets row at three widths.
  - **If this fails, the user sees:** A blue underlined logo and rows that end in a stray comma.

- [x] `UI-E38` | HIGH | Changed values filled, never underlined: applied and restored values use a blue fill with no underline everywhere (branch: `phase/ui-e38`)

  > Test: Load the tickets sample, switch to Original, and confirm changed values show a light blue fill with no underline, so none of them look like links.

  **Entry Criteria:**
  `UI-E37` complete

  **Exit Criteria:**
  As the PRD section Polish Round 5, Changed values without underlines, states. Every applied `hl` (table, text, JSON and JSON Lines documents, and `#demo-card`) and every `mark.restore-hit` computes `background-color` equal to `--tok-bg`, `color` equal to `--tok`, `text-decoration-line: none`, `border-bottom-style: none`, `border-radius: 3px` and `box-decoration-break: clone`, in light and dark. Pending, kept and ignored values and `.restore-left-as-is` keep their Round 4 styles. The `color-legend` "Changed" swatch is a filled `--tok-bg` square with no underline. The applied-underline and restored-underline assertions in `tests/ui-e30-colours.spec.js`, `tests/int-e6-polish.spec.js` and `tests/ui-e36-home.spec.js` are changed to assert `text-decoration-line: none` with the same background and colour checks, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e38-no-underline.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. In light and dark: loads tickets, switches to Original, and asserts every `[data-testid="grid"] .hl[data-status="applied"]` has the computed styles in the Exit Criteria; asserts every pending `hl` still has `--mark` and a dashed bottom border, and a value marked Not sensitive still has a dotted underline. Loads the email sample and repeats the applied check in `doc`. On `#/` asserts the three `#demo-card .hl` values have the applied style. Cleans tickets, opens `#/restore`, types `Hi [NAME_1]`, and asserts the `mark.restore-hit` has the applied style. Asserts the legend's "Changed" swatch has `--tok-bg` and no underline.

  **Done Criteria:**
  - [ ] Applied and restored values filled, no underline, in every view and theme
  - [ ] Other statuses unchanged
  - [ ] Legend swatch matches
  - [ ] Earlier colour specs updated
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Changed values look highlighted, not clickable, in the Original view, documents, the home example and Put values back.
  - **How we'll check:** run `npx playwright test tests/ui-e38-no-underline.spec.js`, expect exit code 0; the test reads the computed style of every changed and restored value in both themes and confirms the other statuses are unchanged.
  - **If this fails, the user sees:** A table full of what look like blue links.

- [x] `UI-E39` | MEDIUM | No breaks inside a word in table cells: values break only after @, ., / or _ or at spaces, columns sized for it, and the Round 5 screenshot set (branch: `phase/ui-e39`)

  > Test: Load the tickets sample at 1280 wide, switch to Original, and confirm the requester emails break after the @ or a dot, never in the middle of a word.

  **Entry Criteria:**
  `UI-E38` complete

  **Exit Criteria:**
  As the PRD section Polish Round 5, No breaks inside a word in table cells, states. `#grid td` computes `overflow-wrap: break-word` and `word-break: normal`. Every `hl` inside a `#grid` cell has a `<wbr>` after each `@`, `.`, `/` and `_` in its text, and its `textContent` is unchanged. `columnMinimums` includes each column's longest unbreakable segment of found values (split at spaces and after `@`, `.`, `/`, `_`), measured in `400 13px "IBM Plex Sans"` and capped at 200 px, the same in both views. Spec assertions about cell text, outputs and the `UI-E33` column rules keep passing (including `tests/ui-e33-reading.spec.js`, `tests/ui-e22-table.spec.js` and `tests/ui-e11-table.spec.js`), and an earlier assertion of `overflow-wrap: anywhere` on table cells, if any, is updated. Screenshots of the workspace (Cleaned and Original), Home and the rail with a selected Numbers and secrets row at 1440x900 in light and dark, and the workspace at 390x844, are saved to `test-results/round5/`. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e39-word-breaks.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. For tickets and customers at 1024x768, 1280x720 and 1440x900, in the Original view: for every `[data-testid="grid"] td .hl`, asserts `textContent` has no `\u200b`; splits its text at spaces and after every `@`, `.`, `/` and `_` into segments, and for each segment asserts a `Range` over it yields client rects that all share one rounded `top` (no break inside a segment). Asserts the page's `scrollWidth` equals the viewport width. Saves the screenshot set in the Exit Criteria and asserts each file exists.

  **Done Criteria:**
  - [ ] Table cells break only at spaces or after @ . / _
  - [ ] Column minimums account for the longest segment
  - [ ] Values' text unchanged
  - [ ] Round 5 screenshot set saved
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Emails and other long values wrap at natural points, so nothing in the table is split mid-word.
  - **How we'll check:** run `npx playwright test tests/ui-e39-word-breaks.spec.js`, expect exit code 0; the test measures every highlighted value in two samples at three widths for breaks inside a segment and saves the screenshot set.
  - **If this fails, the user sees:** `maria.gonzalez@ex` on one line and `ample.com` on the next.

- [x] `UI-E40` | CRITICAL | Key picker in place: the saved-key panel inside the source card on Put values back, one-step Unlock and use, clear states, never shown on other screens (branch: `phase/ui-e40`)

  > Test: Save a restore key for the tickets sample, open Put values back in a new tab, open Use a saved restore key, choose the key, type the passphrase, press Unlock and use, and confirm the source line names the key and the panel closes.

  **Entry Criteria:**
  `UI-E39` complete

  **Exit Criteria:**
  As the PRD section Ship Round 6, Put values back: the key picker in place, states. The unlock panel and its backdrop are no longer children of `document.body`; the panel is inside the source card under `restore-source-bar`, keeps `data-testid="key-unlock-dialog"`, exists only inside `screen-restore`, and `restore-key-link` toggles it. It holds the sensitivity sentence, `key-choose` "Choose key file" with `key-file-name` (`No file chosen` until a file is picked), the hidden `key-file` input, `key-pass` with its label above it, `key-unlock` "Unlock and use" (enabled only with a file and a non-empty passphrase) and `key-panel-cancel` "Cancel" in one row, and `key-status`. `key-use` is removed. Pressing `key-unlock` or Enter in `key-pass` shows `Unlocking…`, then on success selects the key as the source, closes the panel, clears `key-pass`, focuses the answer box, and `restore-source` reads `Using restore key <file name>: <n> placeholders, saved <date>.`; on failure `key-status` shows the PRD's message in `--attn`, the file stays chosen, and for a wrong passphrase `key-pass` is cleared and focused. Leaving `#/restore`, `key-panel-cancel` and Escape in the panel close it and clear the passphrase. No part of the panel is wider than the source card at any width. `key-dialog` (save) shows the sensitivity sentence under its heading and `At least 12 characters.` under `key-pass-1` from the start. `tests/helpers/ui.js` gains `unlockKey(page, filePath, passphrase)`, and every earlier spec that clicks `key-use` or expects the panel outside `screen-restore` (including `tests/auth-e1-key.spec.js`, `tests/core-e11-roundtrip.spec.js`, `tests/core-e12-reading.spec.js`, `tests/core-e14-restore-sources.spec.js`, `tests/core-e9-reserve.spec.js`, `tests/ui-e25-restore.spec.js` and `tests/ui-e26-settings.spec.js`) uses it, with every assertion about decrypted entries, restored text and error codes kept. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e40-key-panel.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900 with downloads accepted, waits for `window.__pii.ready`, and fails on any console error. Loads customers, downloads the cleaned file, saves a restore key with passphrase `correct horse battery` and keeps the downloaded key path. In a fresh context opens `#/restore`, presses `restore-key-link`, and asserts `key-unlock-dialog` is visible, is a descendant of `screen-restore`, lies inside the source card's bounding box, and that `key-unlock` is disabled. Chooses the key file, asserts `key-file-name` shows its name, types a wrong passphrase, presses Enter, and asserts `key-status` reads `That passphrase doesn't unlock this key.` in `--attn` and `key-pass` is empty and focused. Types the right passphrase, presses `key-unlock`, and asserts the panel is hidden, `restore-source` reads `Using restore key <name>: 75 placeholders, saved <date>.` (customers has 75 placeholders), and the answer box is focused. Reopens the panel, goes to `#/files` then back to `#/restore`, and asserts the panel is closed and `key-pass` empty. Asserts no element with `data-testid="key-unlock-dialog"` exists on `#/` or `#/about`. Chooses a non-key JSON file and asserts `This isn't a restore key we can read.` Opens the save dialog and asserts the sensitivity sentence and `At least 12 characters.` Repeats the layout checks at 390x844 and in dark.

  **Done Criteria:**
  - [ ] Key panel inside the source card, only on Put values back
  - [ ] One-step Unlock and use with clear success and failure states
  - [ ] Sensitivity sentence in both key panels
  - [ ] Earlier key specs updated through the shared helper
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Opening a saved key happens right in the card at the top of Put values back, in one step, and the card then says which key is in use.
  - **How we'll check:** run `npx playwright test tests/ui-e40-key-panel.spec.js`, expect exit code 0; the test saves a key, unlocks it in a new tab with a wrong then right passphrase, checks placement, states, focus and that the panel never follows you to other screens.
  - **If this fails, the user sees:** An unstyled panel stuck under the footer on every screen.

- [x] `UI-E41` | HIGH | Put values back always says what happened: a status line for no source, an empty box, text with no placeholders, and how many were put back (branch: `phase/ui-e41`)

  > Test: Open Put values back with nothing cleaned and confirm it says to clean a file or use a key first; then clean a sample, paste text with no placeholders, and confirm it says none were found.

  **Entry Criteria:**
  `UI-E40` complete

  **Exit Criteria:**
  As the PRD section Ship Round 6, Put values back: always say what happened, states. `restore-stats` sits directly under the two panes, above `restore-results`, and is visible on `#/restore` in every state, with the four texts in the PRD table (the no-placeholders text and the `not recognised` part in `--attn`). `<found>` is the number of placeholder matches in the pasted text and `<filled>` the number put back, using the same counts the restore engine returns today. The copy toast on Put values back reads `Copied. This text holds real personal details.` Every earlier spec that asserts `restore-stats` is hidden or empty, or asserts the old `<n> filled` wording (including `tests/core-e13-restore-engine.spec.js`, `tests/core-e9-reserve.spec.js`, `tests/int-e2-e2e.spec.js`, `tests/int-e5-round.spec.js`, `tests/int-e6-polish.spec.js`, `tests/ui-e25-restore.spec.js` and `tests/ui-e6-restore.spec.js`), is updated with the same numbers, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e41-restore-status.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. On a fresh tab opens `#/restore` and asserts `restore-stats` is visible with the no-source text. Cleans tickets, opens `#/restore`, and asserts the empty-box text. Types `Thanks, all sorted.` and asserts the no-placeholders text in `--attn`. Types `Hi [NAME_1] and [NAME_2]` and asserts `2 of 2 placeholders put back.`; types `Hi [NAME_1] and [NAME_40]` and asserts `1 of 2 placeholders put back. 1 not recognised.` with the second sentence in `--attn`. Clicks `restore-copy` and asserts the toast text. Repeats the no-placeholders check at 390x844 and in dark.

  **Done Criteria:**
  - [ ] Status line visible in every state with the PRD texts
  - [ ] Counts match the restore engine
  - [ ] Copy toast names the risk
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Whatever is pasted, Put values back says right away whether it worked, how many values came back, or what to do first.
  - **How we'll check:** run `npx playwright test tests/ui-e41-restore-status.spec.js`, expect exit code 0; the test walks through no source, an empty box, text without placeholders, a full and a partial restore, and the copy toast.
  - **If this fails, the user sees:** A blank right pane and no idea whether anything happened.

- [x] `UI-E42` | HIGH | Kept means risk: values kept as written marked in red in the table, flagged in the rail without showing real values, counted beside Download, and named when copying (branch: `phase/ui-e42`)

  > Test: Load the customer list, set Street address to Keep, and confirm the addresses get a red dotted underline, the rail row shows a kept-as-written badge without overflowing, and the bar above the data reads 12 kept as written.

  **Entry Criteria:**
  `UI-E41` complete

  **Exit Criteria:**
  As the PRD section Ship Round 6, Kept means risk, states. Every `hl` with `data-status` `ignored` or `kept` has `text-decoration: underline dotted 2px var(--attn)` and `title` `<type label>, kept as written`, in tables and documents, in both views; applied and pending styles are unchanged; the legend's third item reads `Kept as written` with a matching swatch. A People and contact details row under Keep shows `rail-kept` (`--attn`, warning icon, `kept as written`) in place of `rail-example` and never shows a real value; the kept part of its `rail-count` uses `--attn`; a Numbers and secrets row under Keep shows `rail-rule` `kept` in `--attn`; no rail row's bounding box extends beyond the rail and none wraps its count or badge (the label truncates with an ellipsis). A type kept because of remembered settings shows `kept as written (saved setting)` until a treatment is chosen for it in this tab. When `summarize().keptByYou` > 0, `kept-summary` (`btn-quiet`, `--attn`, `<k> kept as written`) follows `status-ready` in the status line, `status-ready` keeps its text, and pressing `kept-summary` selects the kept type, or opens `kept-list` with one `<type label> (<k>)` button per kept type when there are several. The Copy text toast reads `Cleaned text copied. Paste it into your AI tool.` with the detail `<k> details are kept as written.` when k > 0; the Saved panel's `were kept by you` part uses `--attn`. Every earlier spec that asserts the muted dotted underline for kept values, the old legend label or `rail-example` on a kept row (including `tests/ui-e30-colours.spec.js`, `tests/int-e6-polish.spec.js`, `tests/ui-e38-no-underline.spec.js` and `tests/ui-e20-rail.spec.js`) is updated, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e42-kept-risk.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. Loads customers, calls `window.__pii.setTreatment('ADDRESS', 'keep')`, and in both views asserts every ADDRESS `hl` has a dotted 2 px underline in the resolved `--attn` and the `kept as written` title; asserts the Street address row shows `rail-kept`, has no `rail-example`, contains no address text from the file, and its bounding box lies within the rail at 1440, 1280 and 1024 (rail sheet); asserts `kept-summary` reads `12 kept as written` while `status-ready` still reads `Ready. <n> details changed.`; presses it and asserts the Street address type is selected. Marks one Person name value Not sensitive and asserts `kept-summary` reads `13 kept as written` and opens `kept-list` with two buttons. Clicks `copy-clean` and asserts the toast text and detail. Reloads with `localStorage['simple-pii:choices:v1']` remembering ADDRESS as keep and `remember` on, loads customers, and asserts the badge reads `kept as written (saved setting)`; chooses Placeholder then Keep in the rail and asserts the note is gone. Repeats the table-style checks in dark.

  **Done Criteria:**
  - [ ] Kept values marked in red in every view
  - [ ] Rail flags kept types without real values or overflow, including saved settings
  - [ ] Kept count beside Download, with a way to find them
  - [ ] Copy toast and Saved panel name what's kept
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Anything going to the AI as written stands out in red, is counted next to Download, and can be found in one click.
  - **How we'll check:** run `npx playwright test tests/ui-e42-kept-risk.spec.js`, expect exit code 0; the test keeps a type and a single value, checks the table, rail, status line, kept list, copy toast and the saved-setting note in both themes.
  - **If this fails, the user sees:** Kept addresses that look as safe as everything else, and a rail row that spills out of its column.

- [x] `INT-E7` | HIGH | Ready to post: licence, release file with checksum, README screenshots, clean repository, and a final check of the whole round (branch: `phase/int-e7`)

  > Test: Run npm run release and confirm release/simple-pii.html matches the built page and its SHA-256 is listed, the README's screenshots exist, and the whole test suite passes.

  **Entry Criteria:**
  `UI-E42` complete

  **Exit Criteria:**
  As the PRD section Ship Round 6, Ready to post, states. `LICENSE` holds the MIT licence with `Copyright (c) 2026 Simple PII contributors`. `package.json` has `release` and `screenshots` scripts; `npm run release` writes `release/simple-pii.html` byte-identical to `dist/index.html` and `release/SHA256SUMS.txt` with its SHA-256 and file name; `.gitignore` lists `release/`. `npm run screenshots` writes `docs/screenshots/workspace.png`, `docs/screenshots/put-values-back.png` and `docs/screenshots/home.png` as the PRD describes, and the three PNGs are committed. The probe scripts and `scripts/smoke-ui-e11.mjs` are removed when nothing references them. `README.md` is not reworded; every command, file and screenshot it names exists and every label it quotes (`Copy text`, `Download cleaned file`, `Put values back`, `About and safety`, `Try to send a test request`, `Remember my settings`, `Export team rules`) appears in the page. For every sample, in light and dark at 1440x900: Put values back with a saved key unlocks in one step and restores the text; kept values show the red dotted underline and `kept-summary`; the page makes no request other than the document and logs no console error. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/int-e7-ship.spec.js`: Runs `npm run release` with `child_process.execSync`, then asserts `release/simple-pii.html` equals `dist/index.html` byte for byte and `release/SHA256SUMS.txt` holds `<sha256 of the file>  simple-pii.html`. Asserts `LICENSE` contains `MIT License` and `Simple PII contributors`, the three screenshot files exist and are PNGs at least 1000 px wide, `package.json` has the two scripts, and `.gitignore` lists `release/`. Parses `README.md` and asserts each relative link and image path exists and each quoted label above is found in the built page's text. Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in fresh browser contexts, records every request and console message, fails on any request other than the page or any console error, and has one `test()` per sample and theme running the Exit Criteria flows so no test exceeds the configured timeout.

  **Done Criteria:**
  - [ ] MIT licence added
  - [ ] Release file and checksum produced by one command
  - [ ] README screenshots generated and committed
  - [ ] Stray scripts removed
  - [ ] README promises all true
  - [ ] Round flows checked for every sample and theme, zero network requests
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Someone can download one file, check its fingerprint, double-click it, and get the tool the README describes.
  - **How we'll check:** run `npx playwright test tests/int-e7-ship.spec.js`, expect exit code 0; the test builds the release, checks the checksum, licence, screenshots and README claims, and runs the round's flows on every sample in both themes.
  - **If this fails, the user sees:** A README that promises a file, a licence or screenshots that aren't there.

- [x] `UI-E43` | CRITICAL | Confirm before sending real values: a dialog that names every kept value before Download or Copy goes ahead, asked once per kept set (branch: `phase/ui-e43`)

  > Test: Load the customer list, set Street address to Keep, press Download cleaned file, and confirm a dialog asks "Send 12 details as written?", lists three addresses and 9 more, and downloads only after Download anyway.

  **Entry Criteria:**
  `INT-E7` complete

  **Exit Criteria:**
  As the PRD section Polish Round 7, Confirm before sending real values, states. With `summarize().keptByYou` > 0, pressing `download-clean` or `copy-clean` (action bar or `mobile-bar`) opens `kept-confirm` (`overlay`, `role="dialog"`, `aria-modal="true"`, labelled by `kept-confirm-title`) instead of exporting. The heading reads `Send <k> details as written?` (singular for 1); `kept-confirm-list` has one item per type with kept values in rail order reading `<type label> (<k>)` followed by up to three kept values in file order and `and <m> more` when more remain. `kept-confirm-go` reads `Download anyway` or `Copy anyway` and runs the same export and toast as before; `kept-confirm-review` closes the dialog and acts like `kept-summary`; `kept-confirm-cancel`, Escape and a backdrop click export nothing. Focus starts on `kept-confirm-cancel`, is trapped while open and returns to the pressed button. After a confirm the dialog does not open again for that file in this tab until its set of kept values changes. With no kept values the dialog never opens, and must-decide items still block first. `tests/helpers/ui.js` gains `confirmKept(page)`, and every earlier spec that downloads or copies with kept values (including `tests/core-e11-roundtrip.spec.js`, `tests/int-e3-round.spec.js`, `tests/int-e4-leak.spec.js`, `tests/int-e7-ship.spec.js`, `tests/ui-e14-language.spec.js`, `tests/ui-e21-decisions.spec.js`, `tests/ui-e24-saved.spec.js`, `tests/ui-e26-settings.spec.js`, `tests/ui-e27-phone.spec.js`, `tests/ui-e34-leftovers.spec.js`, `tests/ui-e42-kept-risk.spec.js` and `tests/ui-e5-export.spec.js`) calls it after the click, with every assertion about the exported bytes, file names and toasts kept. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e43-kept-confirm.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900 with downloads accepted, waits for `window.__pii.ready`, and fails on any console error. Loads customers with nothing kept, presses `download-clean`, and asserts a download starts and no `kept-confirm` appears. Calls `window.__pii.setTreatment('ADDRESS', 'keep')`, presses `download-clean`, and asserts no download within 1 s, `kept-confirm` visible with `Send 12 details as written?`, one list item starting `Street address (12)` that contains `12 Lake Shore Drive` and ends `and 9 more`, and focus on `kept-confirm-cancel`. Presses Escape and asserts no download. Presses `download-clean` again, then `kept-confirm-go`, and asserts the download's bytes equal `window.__pii.output().text`. Presses `download-clean` a third time and asserts it downloads with no dialog. Marks one Person name Not sensitive, presses `copy-clean`, and asserts the dialog reads `Send 13 details as written?`, lists Street address and Person name, and its go button reads `Copy anyway`; presses `kept-confirm-review` and asserts the dialog closes and `kept-list` opens. Loads tickets and asserts the must-decide block still comes first. At 390x844 presses the download button in `mobile-bar` and asserts the dialog fits the viewport. Repeats the dialog checks in dark.

  **Done Criteria:**
  - [ ] Dialog before Download and Copy whenever values are kept
  - [ ] Lists each kept type with real examples and a count
  - [ ] Go, Review and Cancel behave as specified, focus handled
  - [ ] Asked once per kept set
  - [ ] Earlier export specs updated through the helper
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Before anything goes to the AI as written, the person sees exactly which real values are included and has to say yes.
  - **How we'll check:** run `npx playwright test tests/ui-e43-kept-confirm.spec.js`, expect exit code 0; the test exports with and without kept values, checks the dialog's text, buttons, focus and once-per-set rule, and checks the phone bar and dark theme.
  - **If this fails, the user sees:** Real addresses downloaded without a second look.

- [x] `UI-E44` | HIGH | Optional items in the needs-you card: the "could be personal details" note and its button live in the card, with a bordered Undo (branch: `phase/ui-e44`)

  > Test: Load the tickets sample, decide the card number, and confirm the card says All decided with "2 more could be personal details, like Dallas" and a bordered Check 2 like this button inside it.

  **Entry Criteria:**
  `UI-E43` complete

  **Exit Criteria:**
  As the PRD section Polish Round 7, Optional items in the needs-you card, states. `optional-note` and `check-optional` are descendants of `needs-you` and never of `preview-note`. While must-decide items remain, the card ends with the muted `Also: <n> more could be personal details, like <value>. You can check them after this.` and no `check-optional`. When all are decided, `needs-you-done` reads `All decided. Your file is ready.`, followed by `optional-note` (`--ink`, info icon) reading `<n> more could be personal details, like <value>. They're left as they are unless you check them.`, and an action row with `check-optional` "Check <n> like this" (`btn-secondary btn-sm`) and, when available, `decide-undo`. A file with optional items and no must-decide items shows the card with `Nothing needs you. Your file is ready.` and the same note and button. `check-optional` starts the optional walk as today, and the note goes once the optional items are checked or skipped. `decide-undo` is `btn-secondary btn-sm` with a visible full border in light and dark. Every earlier spec that finds `optional-note` or `check-optional` in `preview-note` or asserts the old note text or Undo style (including `tests/ui-e4-check.spec.js`, `tests/ui-e21-decisions.spec.js`, `tests/int-e2-e2e.spec.js`, `tests/int-e3-round.spec.js` and `tests/int-e5-round.spec.js`) is updated, and `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e44-card-optional.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error. Loads tickets and asserts `optional-note` is inside `needs-you`, reads `Also: 2 more could be personal details, like Dallas. You can check them after this.`, and no `check-optional` exists; asserts `preview-note` contains no `optional-note`. Presses `decide-change`, then asserts `needs-you-done`, the new note text, and `check-optional` reading `Check 2 like this` with a computed border width of at least 1 px and a border colour different from the card background, in light and dark; asserts `decide-undo` has a visible border in light and dark. Presses `check-optional` and asserts the optional walk starts on Dallas; decides both and asserts the note and button are gone. Calls `window.__pii.loadText('note.txt', 'Meet me in Dallas tomorrow.\n')` (one optional item, no must-decide items) and asserts the card shows `Nothing needs you. Your file is ready.`, the note `1 more could be personal details, like Dallas. They're left as they are unless you check them.` and `Check 1 like this`.

  **Done Criteria:**
  - [ ] Optional note and button inside the card, never in the toolbar
  - [ ] Muted note while decisions remain, full note and button when done
  - [ ] Card shown for optional-only files
  - [ ] Bordered Undo and Check buttons in both themes
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Everything that needs or might need a look lives in one card at the top, softer once the must-decide items are done.
  - **How we'll check:** run `npx playwright test tests/ui-e44-card-optional.spec.js`, expect exit code 0; the test checks where the note lives before and after deciding, its text, the bordered buttons in both themes and the optional walk.
  - **If this fails, the user sees:** "2 more could be personal details" lost in the row of switches.

- [x] `UI-E45` | MEDIUM | Two matching view switches: rows and columns as side-by-side switches on the right under the card, the legend on the left, and the round's screenshots (branch: `phase/ui-e45`)

  > Test: Load the customer list and confirm the legend sits on the left and two switches sit on the right under the card: All rows / Rows with personal details, and Columns with personal details / All 14 columns.

  **Entry Criteria:**
  `UI-E44` complete

  **Exit Criteria:**
  As the PRD section Polish Round 7, Two matching view switches, states. `preview-note` has a left group (`skip-to-table`, `color-legend`, the type filter when a type is selected, `coverage-link`) and a right group `view-filters` holding `filter-changed` then `column-filter` with 12 px between them; at 1280 px and wider the right edge of `view-filters` is within 2 px of the right edge of `needs-you` (when shown) and of `preview`. `column-filter` is a `seg` (`role="group"`, `aria-label="Columns"`), shown only for tables with columns that hold no personal details, with `cols-personal` "Columns with personal details" (pressed by default) and `show-all-columns` "All <n> columns" (`aria-pressed` true when every column shows); pressing the pressed option does nothing. `column-line` and the old text button are removed. Below 1024 px `view-filters` wraps under the legend, right-aligned; below 760 px both switches are full width and stacked. Every earlier spec that uses the old column text or toggles `show-all-columns` twice (including `tests/ui-e22-table.spec.js`, `tests/ui-e11-table.spec.js` and `tests/ui-e20-rail.spec.js`) is updated. Screenshots of the workspace for tickets (card with the optional note) and customers (both switches), and of `kept-confirm`, at 1440x900 in light and dark, are saved to `test-results/round7/`. `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e45-switches.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error. Loads customers at 1440x900 and asserts `color-legend` is in the left group, `filter-changed` and `column-filter` are in `view-filters` in that order with a 12 px gap (±2), and the right edge of `view-filters` is within 2 px of `preview`'s right edge; asserts `cols-personal` pressed and the grid shows 9 columns; presses `show-all-columns` and asserts 14 columns and `aria-pressed="true"`; presses it again and asserts still 14; presses `cols-personal` and asserts 9. Loads tickets, asserts the right edge of `view-filters` is within 2 px of `needs-you`'s right edge. At 1024x768 asserts `view-filters` sits below the legend and stays right-aligned; at 390x844 asserts both switches are full width and stacked with no sideways page scroll. Loads the email sample and asserts no `column-filter`. Saves the screenshot set in the Exit Criteria and asserts each file exists.

  **Done Criteria:**
  - [ ] Legend left, both switches right under the card
  - [ ] Column view as a two-option switch matching the row switch
  - [ ] Layout holds at 1024 and 390 px
  - [ ] Round 7 screenshot set saved
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Rows and columns are filtered the same way, with two matching switches in one place.
  - **How we'll check:** run `npx playwright test tests/ui-e45-switches.spec.js`, expect exit code 0; the test checks the layout and alignment at three widths, the column switch's behaviour, and saves the screenshot set.
  - **If this fails, the user sees:** A switch for rows and a sentence with a link for columns, scattered across the row.

- [x] `UI-E46` | HIGH | Two-line rail rows that show the current treatment, never truncate their label, and a findings drawer with a header, close button and Show these rows (branch: `phase/ui-e46`)

  > Test: Load the customer list, set Street address to Keep, and confirm every rail label shows in full with the treatment named under it, then at 1024 wide open the drawer, click a row, and confirm the drawer stays open with a close button.

  **Entry Criteria:**
  `UI-E45` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Choosing what happens to each type, states, for rail rows and the drawer.
  - **Rail rows.** Every `rail-type-head` and `rail-chip` has two lines.
    - Line 1: `rail-label`, never truncated (no `text-overflow: ellipsis`, wraps if needed), and `rail-count` on the right.
    - Line 2: `rail-example` (People and contact details only) or `rail-kept`, and `rail-treatment` ("Placeholder", "Masked", "Removed" or "Kept as written"). `rail-treatment` shows a chevron only for types with more than one allowed treatment, and is hidden when `rail-kept` shows.
    - `rail-meta` and `rail-rule` are removed.
  - **Drawer (below 1180 px).**
    - It has the sticky `rail-head` with "What we found" and `rail-close` ×.
    - Clicking a row selects the type and keeps the drawer open.
    - Whenever a type is selected, `rail-show-rows` "Show these rows" sits at the foot of the drawer and closes it.
    - From 1180 px neither control is rendered.
  - **Earlier specs.** Every earlier spec or helper that reads `rail-meta`, `rail-rule`, the one-line rail text or the drawer closing on a row click is updated. This includes `tests/helpers/rail.js`, `tests/ui-e20-rail.spec.js`, `tests/ui-e31-rail-find.spec.js`, `tests/ui-e37-wordmark-rows.spec.js`, `tests/ui-e42-kept-risk.spec.js`, and `tests/int-e6-polish.spec.js`, which closes the drawer with `rail-show-rows` before leaving the rail at 390 and 1024.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e46-rail-rows.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context, waits for `window.__pii.ready`, and fails on any console error.
    - **Labels.** Loads customers and calls `window.__pii.setTreatment('ADDRESS', 'keep')`. At 1440x900, 1280x800 and 1024x768 (drawer open), asserts every `rail-label` has `scrollWidth <= clientWidth` and its full catalog label, that Street address shows `rail-kept` with `rail-treatment` hidden, and that Email address's `rail-treatment` reads `Placeholder`.
    - **Card number.** Loads tickets and asserts the Card number row's `rail-treatment` reads `Masked` with a chevron, and Password or secret key's reads `Removed` with no chevron.
    - **Drawer.** At 1024x768 opens the drawer and asserts `rail-head` and `rail-close`. Clicks Email address and asserts the drawer stays open and `rail-show-rows` is visible. Clicks it and asserts the drawer closes with Email address selected. Reopens it, presses `rail-close`, and asserts it closes.
    - **Wide screens.** At 1440x900 asserts no `rail-show-rows` or `rail-close`.
    - **Dark.** Repeats the label checks in dark.

  **Done Criteria:**
  - [ ] Two-line rows with the current treatment, labels never truncated
  - [ ] Drawer header, close and Show these rows; drawer stays open on row click
  - [ ] Earlier specs updated
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Every type in the list shows its full name and what is being done to it, and on smaller screens the list has an obvious way to close.
  - **How we'll check:** run `npx playwright test tests/ui-e46-rail-rows.spec.js`, expect exit code 0. The test checks label widths and treatment words at three widths and the drawer's controls.
  - **If this fails, the user sees:** "Street ad…" and a drawer they can't get out of.

- [x] `UI-E47` | CRITICAL | Clear choices: treatment cards with live previews and plain effects, merge warnings for Mask and Remove, and a cross-file toast (branch: `phase/ui-e47`)

  > Test: Load the tickets sample, open Email address in the rail, and confirm four cards show what the first email becomes under each choice, and that choosing Mask warns that 5 different values now look the same.

  **Entry Criteria:**
  `UI-E46` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Choosing what happens to each type, states, for the treatment panel.
  - **Treatment panel.** For a type with more than one allowed treatment, clicking its row shows `treatment-panel`, which keeps `data-testid="treatment-seg"` and has `role="radiogroup"`.
    - It holds one `treatment-opt` card per allowed treatment (`role="radio"`, `aria-checked`, `data-value`), each with its name, `treatment-preview` and `treatment-effect` (the PRD's exact line).
    - `treatment-preview` shows what this type's first value in the active file becomes, computed with the engine's own functions (`maskValue`, `removeText`, the placeholder map).
    - `treatment-note` is removed.
  - **Caption.** The Numbers and secrets caption has the PRD's text.
  - **Merge warning.** `merge-warning` follows the PRD's definition: `normalizeValue` for distinct originals, exact `maskValue` strings, `m = max(0, originals − masked)`, and n distinct originals under Remove, with the PRD's texts.
  - **Toast.** Changing a treatment in the rail with 2 or more files loaded shows `<Type label> now uses <Treatment> in all <f> files (<n> values).`
  - **Earlier specs.** Every earlier spec that reads `treatment-note`, `aria-pressed` on `treatment-opt` or the old toast text is updated. This includes `tests/ui-e20-rail.spec.js`, `tests/ui-e7-settings.spec.js` (`aria-pressed` becomes `aria-checked`), `tests/ui-e11-table.spec.js`, `tests/ui-e12-feedback.spec.js`, `tests/ui-e14-language.spec.js` and `tests/ui-e2-review-table.spec.js`.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e47-choices.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error.
    - **Email cards.** Loads tickets and clicks the Email address row. Asserts four `treatment-opt` cards whose `treatment-preview` texts are `[EMAIL_1]`, `m***@example.com`, `[EMAIL REMOVED]` and `maria.gonzalez@example.com` in that order, with the PRD's effect lines, and `aria-checked="true"` on Placeholder.
    - **Merge warning.** Clicks the Mask card and asserts `merge-warning` reads exactly `5 different values now look the same as another one, like j***@example.com (3 values). The AI will count them as one. Use Placeholder to keep them apart.` Clicks Remove and asserts `All <n> values now read [EMAIL REMOVED]. The AI can't tell them apart.`, where n is the distinct normalized emails, computed in the test from `window.__pii.detections()`. Clicks Placeholder and asserts no warning.
    - **Single-treatment types.** Clicks the Password or secret key row and asserts no `treatment-panel`.
    - **Card number.** Opens Card number and asserts only Mask and Remove cards.
    - **Two files.** Loads customers as a second file, opens Person name in the rail, clicks its Mask card, and asserts the toast reads `Person name now uses Mask in all 2 files (87 values).`
    - **Dark.** Repeats the card checks in dark.

  **Done Criteria:**
  - [ ] Treatment cards with live previews and correct effects
  - [ ] Merge warnings for Mask and Remove
  - [ ] Cross-file treatment toast
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Before choosing, the person sees exactly what each choice does to their own data, and is warned when a choice merges different people.
  - **How we'll check:** run `npx playwright test tests/ui-e47-choices.spec.js`, expect exit code 0. The test opens the choices and checks the previews, effects, merge warnings and cross-file toast against the engine's data.
  - **If this fails, the user sees:** A choice of four words, with no idea that Mask makes three customers look like one.

- [x] `UI-E48` | CRITICAL | Nothing sent by surprise: grouped column options, unchecked columns shown, counted and confirmed, and the confirm dialog on every export (branch: `phase/ui-e48`)

  > Test: Load the tickets sample, decide the card, set the Description column to Send as written, and confirm its header says Not checked and every Download asks first and lists the column.

  **Entry Criteria:**
  `UI-E47` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Nothing sent by surprise, states, for column options, unchecked columns and the confirm dialog.
  - **Column settings.**
    - `column-help` has the PRD's text.
    - Three `optgroup`s:
      - "Find details automatically": `Auto (recommended)` and `Scan as free text`.
      - "Treat the whole column as": one option per type.
      - "Don't change this column": `Send as written (not checked)`, value `SKIP`.
    - Chips read `Found: <type label>`, `Scanned as text` or `Not checked`.
  - **SKIP columns.** They stay visible in "Columns with personal details", with `Not checked` in `--attn` in their header. Each adds the PRD's item to `kept-confirm-list`. `kept-summary` and the dialog heading use the PRD's forms.
  - **Confirm every export.** `kept-confirm` opens on every Download and Copy while anything is kept or unchecked. The Round 7 once-per-set rule is removed.
  - **Earlier specs.** Every earlier spec that uses the `Skip` label, expects no dialog on a second export, or asserts the old column chips is updated. This includes:
    - `tests/ui-e43-kept-confirm.spec.js` and `tests/ui-e26-settings.spec.js`;
    - `tests/ui-e7-settings.spec.js`;
    - `tests/ui-e11-table.spec.js` (the SKIP column now stays visible, and its chip reads `Not checked`);
    - `tests/ui-e2-review-table.spec.js` (chips read `Found: …`);
    - `tests/ui-e20-rail.spec.js`, `tests/core-e16-large-actions.spec.js` and `tests/ui-e12-feedback.spec.js`.

    `confirmKept(page)` in `tests/helpers/ui.js` stays the way to accept the dialog.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e48-unchecked-confirm.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900 with downloads accepted, waits for `window.__pii.ready`, and fails on any console error. Loads tickets, presses `decide-change` for the card, and records `window.__pii.output().text` as the original cleaned output.
    - **Column settings.** Opens Column settings and asserts `column-help` and the three optgroups with their labels and options.
    - **Send as written.** Sets the Description column to `Send as written (not checked)`.
      - Asserts its header shows `Not checked` in the "Columns with personal details" view, and `kept-summary` reads `1 column not checked`.
      - Presses `download-clean` and asserts the dialog heading `Send 1 unchecked column as written?`, the list item `Description column (24 rows, not checked)`, and no download before `kept-confirm-go`.
      - Confirms and downloads, then presses `download-clean` again and asserts the dialog opens again.
    - **Back to Auto.** Sets Description back to Auto and asserts `window.__pii.output().text` equals the recorded original.
    - **Keep and unchecked together.** Sets Street address to Keep and Description to Send as written, and asserts the heading `Send 3 details and 1 unchecked column as written?` and `kept-summary` `3 kept as written, 1 column not checked`.

  **Done Criteria:**
  - [ ] Column options grouped and explained
  - [ ] Unchecked columns visible, counted and confirmed
  - [ ] Confirm dialog on every export
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A column that goes out unchecked is shown, counted, and confirmed every time the person copies or downloads.
  - **How we'll check:** run `npx playwright test tests/ui-e48-unchecked-confirm.spec.js`, expect exit code 0. The test sets a column to Send as written and checks the header, summary, dialog text, repeated confirmation and the output after switching back.
  - **If this fails, the user sees:** A whole column of real values downloaded without a warning.

- [x] `UI-E49` | HIGH | Leave a column out: a Leave out of the download option for CSV and TSV that drops the column from every export (branch: `phase/ui-e49`)

  > Test: Load the tickets sample, decide the card, set the Agent column to Leave out of the download, and confirm the downloaded file has no Agent column while the rest is unchanged.

  **Entry Criteria:**
  `UI-E48` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Nothing sent by surprise, Leave out, states.
  - **The option.** Column settings' "Don't change this column" group gains `Leave out of the download` (value `OMIT`) for CSV and TSV datasets only. The column chip reads `Left out`.
  - **Exports.** An `OMIT` column is dropped from the download, Copy text, `window.__pii.output().text` and the report's column list. Its cells are not scanned.
  - **View.** It shows only in "All columns", with a struck-through header and `Left out`.
  - **Code paths.** `OMIT` is handled wherever `SKIP` is (scanning in `src/engine/scan.js`, the report in `src/engine/report.js`, stored and imported choices through `validColumnMode` in `src/ui/store.js`). Every `renderDataset` caller passes an optional omit argument, so calls without it are unchanged.
  - **JSON.** A saved or imported `OMIT` on a JSON field is treated as Auto, and `window.__pii.setColumnMode(…, 'OMIT')` on a JSON dataset returns an error.
  - **Unchanged output.** With no column set to `OMIT`, every earlier output assertion passes unchanged.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e49-leave-out.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900 with downloads accepted, waits for `window.__pii.ready`, and fails on any console error. Loads tickets, presses `decide-change` for the card, and records `window.__pii.output().text`.
    - **Leave out Agent.** Sets the Agent column to `Leave out of the download`. Asserts the downloaded file, parsed as CSV, has no `Agent` header, every row has 10 fields, and every other column's values equal the recorded output's. Asserts Copy text produces the same text (via `window.__pii.lastCopied`). Asserts Agent is hidden in "Columns with personal details" and shown struck through with `Left out` in "All 11 columns".
    - **Back to Auto.** Sets Agent back to Auto and asserts the output equals the recorded text byte for byte.
    - **JSON.** Loads the email sample and asserts the option is not offered. Calls `window.__pii.setColumnMode` with `OMIT` on the chats sample and asserts it reports an error and nothing changes.

  **Done Criteria:**
  - [ ] Leave out offered for CSV and TSV only
  - [ ] Column dropped from download, copy, output and report
  - [ ] Shown struck through in All columns
  - [ ] Outputs unchanged without it
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A column the person doesn't need can be left out of the file entirely, so it never reaches the AI.
  - **How we'll check:** run `npx playwright test tests/ui-e49-leave-out.spec.js`, expect exit code 0. The test leaves a column out, parses the download, checks the copy and the view, switches back to Auto, and checks JSON files can't use it.
  - **If this fails, the user sees:** A column they chose to leave out still in the downloaded file.

- [x] `UI-E50` | HIGH | Honest review: an optional review that looks optional and asks yes or no, no false kept warnings, a popover that shows the value, and a cleaned context quote (branch: `phase/ui-e50`)

  > Test: Load the tickets sample, decide the card number, press Review these 2, answer No for Dallas and Austin, and confirm the card is neutral, says Optional, and nothing is counted as kept as written.

  **Entry Criteria:**
  `UI-E49` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Nothing sent by surprise, states, for the review card and popover.
  - **Optional review card.**
    - During the optional walk, `needs-you` has `is-optional`, with a `--surface` background, an `--edge` border and an `--ink` heading starting `Optional: `.
    - The walk's button labels, progress and `decide-undo` text follow the PRD. The must-decide card keeps its Round 7 labels and progress.
    - `check-optional` reads `Review these <n>`.
  - **No false kept warnings.** Optional No answers, as the PRD defines them, are left out of kept-risk counts through a new UI helper, and render without the kept underline. `summarize()`, `window.__pii.summary().keptByYou` and the report are unchanged.
  - **Context quote.** In `needs-you-context`, every other detected value shows its cleaned form, and a value cut by the 60-character window is widened before cleaning.
  - **Optional note.** `optional-note` computes `display: block` and has no space before the period.
  - **Popover.** `det-popover` shows `det-original`. `det-ignore` reads `Leave just this one`, or keeps `Not a real card or bank number` for card and bank types. `det-ignore-all` reads `Leave all <n> in this tab`.
  - **Earlier specs.** Every earlier spec that asserts the old labels, the red optional card or kept counts that include optional No answers is updated, keeping `keptByYou` assertions. This includes `tests/ui-e4-check.spec.js`, `tests/ui-e10-check.spec.js`, `tests/ui-e21-decisions.spec.js`, `tests/ui-e44-card-optional.spec.js`, `tests/ui-e42-kept-risk.spec.js`, `tests/ui-e3-review-doc.spec.js`, `tests/int-e2-e2e.spec.js` and `tests/int-e5-round.spec.js`.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e50-review-honest.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error.
    - **Card stays the same.** Loads tickets and asserts the must-decide card keeps its Round 7 button labels. Presses `decide-change`.
    - **Optional walk.** Presses `check-optional` reading `Review these 2`. Asserts `needs-you` has class `is-optional`, its background is not the `--attn` tint, and the heading starts `Optional: Is this a person's name?`.
    - **Context quote.** Asserts `needs-you-context` on Dallas contains `[PIN REMOVED]` and `**** **** **** 4455`, and does not contain `8812`.
    - **Answers.** Asserts `1 of 2`, `decide-change` reads `Yes, replace it` and `decide-keep` reads `No, leave it`. Answers No, asserts `2 of 2`, and answers No. Asserts no `kept-summary`, no `rail-kept` and no kept part in the Person name `rail-count`, while `window.__pii.summary().keptByYou` equals 2.
    - **Export.** Presses `download-clean` and asserts no `kept-confirm`.
    - **Popover.** Switches to Original, clicks the first `[data-testid="hl"]` with text `Sam Rivera`, and asserts `det-original` reads `Sam Rivera → [NAME_3]` and `det-ignore-all` reads `Leave all 12 in this tab`.
    - **Phone.** At 390x844 asserts `optional-note`'s computed display is `block` and its text contains no ` .`.

  **Done Criteria:**
  - [ ] Optional review neutral, labelled Optional, with Yes/No answers
  - [ ] Optional No answers never counted as kept risk
  - [ ] Popover shows the value and clearer buttons
  - [ ] Context quote shows cleaned values
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Optional questions look optional, a "No, that's a city" answer doesn't turn into a warning, and the person always sees which value they're deciding about.
  - **How we'll check:** run `npx playwright test tests/ui-e50-review-honest.spec.js`, expect exit code 0. The test walks the optional review with No answers and checks the card style, counts, dialog, popover and context quote.
  - **If this fails, the user sees:** Cities listed as leaked person names in the confirm dialog.

- [x] `UI-E51` | HIGH | Placeholders across files and keys: a join note, counts across files, and a restore key that says which files it holds (branch: `phase/ui-e51`)

  > Test: Load the customer list and the support tickets, download tickets, and confirm the Saved panel says to clean files together and counts placeholders across 2 files, and the restore key's name and dialog say it holds both files.

  **Entry Criteria:**
  `UI-E50` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Placeholders across files and keys, states.
  - **Which files count.** "Files cleaned in this tab" means file restore sources, including removed files.
  - **Saved panel.** With 2 or more files cleaned, it shows `join-note` and the across-files count sentence.
  - **Save-key dialog.** With 2 or more files, it shows the coverage sentence with distinct placeholders, and the key downloads as `simple-pii-restore-key-<f>-files-<date>.json`.
  - **One file.** Every text and the file name are unchanged, including the copy toast.
  - **Earlier specs.** Every earlier spec that asserts the old count sentence with two files is updated (including `tests/ui-e24-saved.spec.js` and `tests/core-e14-restore-sources.spec.js`).

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e51-across-files.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context with downloads accepted, waits for `window.__pii.ready`, and fails on any console error.
    - **One file.** Loads customers, downloads it, and asserts no `join-note` and the one-file key name `customer-list-restore-key-2026-03-02.json`.
    - **Two files.** Loads tickets, presses `decide-change` for the card, and downloads it.
      - Asserts the `join-note` text, and that the count sentence contains `and 142 more across 2 files` (143 distinct placeholders).
      - Saves a key and asserts the dialog names `customer-list.csv` and `support-tickets.csv` and says `(143 placeholders)`, and the download is named `simple-pii-restore-key-2-files-2026-03-02.json`.
      - Unlocks the key in a fresh tab and asserts `restore-source` reports 143 placeholders.

  **Done Criteria:**
  - [ ] Join note and counts across files
  - [ ] Key dialog and file name say which files the key holds
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The person knows to clean files together to join them, and knows which files a restore key can open.
  - **How we'll check:** run `npx playwright test tests/ui-e51-across-files.spec.js`, expect exit code 0. The test downloads one then two files and checks the notes, counts, key dialog and key name.
  - **If this fails, the user sees:** A key called "tickets" that quietly holds the customer list too.

- [x] `UI-E52` | HIGH | Put values back for real answers: restore from all files at once, one spelling per code in pasted answers, partial forms reported, unknowns reported for files, and a wider layout (branch: `phase/ui-e52`)

  > Test: Load two samples, open Put values back, paste an answer that uses placeholders from both, and confirm All files in this tab restores every one with a single spelling per code.

  **Entry Criteria:**
  `UI-E51` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Put values back, states.
  - **Source select.**
    - With 2 or more files, the select starts on `All files in this tab (<n> placeholders)`. `window.__pii.sources()` lists it first with id `all`, and other labels are unchanged.
    - Options read `<name> · <n> placeholders`, with the time in `title`.
    - The select is `flex: 1 1 240px; max-width: 420px`. `restore-key-link` reads `Use a restore key` and stays inside the card.
    - `restore-source` wraps, and reads the PRD's All text when All is selected.
  - **Messages.**
    - The mismatch text names the data file.
    - In pasted answers only, every occurrence of a code restores to the first original recorded for it. `restoreText`, Restore a file and `window.__pii.restore` keep per-occurrence originals.
    - An unrecognised code appears only in `restore-unknown`.
    - `partialForms(text, R)` adds partial forms to the found and not-recognised counts and to `restore-unknown`, and `restoreReply()`'s return value is unchanged.
    - Restore a file adds the PRD's unknowns sentence.
  - **Layout.** `#screen-restore` is up to 1280 px wide, with 16 px above the Copy row.
  - **Earlier specs.** Every earlier spec that assumes one file as the default source, the old option or link text, or the old paste oracle is updated, with every exact-code and file round-trip assertion kept. This includes `tests/core-e14-restore-sources.spec.js`, `tests/ui-e25-restore.spec.js`, `tests/ui-e35-restore-tidy.spec.js`, `tests/ui-e40-key-panel.spec.js`, `tests/core-e13-restore-engine.spec.js`, `tests/int-e3-round.spec.js` (its paste oracle uses the first spelling) and `tests/helpers/ui.js`.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e52-restore-real.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error.
    - **All files.** Loads customers, then tickets, and opens `#/restore`.
      - Asserts the select shows `All files in this tab (143 placeholders)` and `window.__pii.sources()[0].id === 'all'`.
      - Pastes `[ID_1] wrote about [EMAIL_1] and [EMAIL_1] again; ask [NAME_1].` and asserts the output reads `CU-10001 wrote about jane.morris@example.com and jane.morris@example.com again; ask Jane.`
      - Pastes `Call [PHONE_17] or [PHONE_17].` and asserts `Call +1 646 555 0132 or +1 646 555 0132.`
    - **One file.** Selects tickets alone, pastes `[ID_1] and [ID_2] wrote about [EMAIL_1].`, and asserts `restore-stats` `1 of 3 placeholders put back. 2 not recognised.`, `restore-unknown` listing `[ID_1]` and `[ID_2]`, and the mismatch text naming `support-tickets.csv`.
    - **Partial forms.** With tickets selected, pastes `Hi NAME1, [NAME_1's], [Name_999] and [Name_1]` and asserts:
      - `restore-stats` `1 of 4 placeholders put back. 3 not recognised.`;
      - `restore-unknown` lists `NAME1`, `[NAME_1's]` and `[Name_999]`;
      - `restore-normalized` reads `1 was written differently by the AI, like [Name_1], and was matched anyway.`
    - **Restore a file.** Uploads a CSV containing `[EMAIL_999]` and asserts the result line ends `1 wasn't recognised and was left as written: [EMAIL_999].`
    - **Long names.** Loads a file named with 80 characters and asserts `restore-key-link` lies inside the source card at 1024 and 1920, and `restore-source` has `scrollWidth <= clientWidth`.
    - **Width.** At 1920 asserts each pane is at least 560 px wide.

  **Done Criteria:**
  - [ ] All files in this tab as the default source
  - [ ] One spelling per code in pasted answers; files still round-trip exactly
  - [ ] Partial forms and file-restore unknowns reported
  - [ ] Source line and key link never cut off; wider panes
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** An AI answer that draws on several files comes back whole and consistent, and every leftover or mangled placeholder is reported.
  - **How we'll check:** run `npx playwright test tests/ui-e52-restore-real.spec.js`, expect exit code 0. The test restores a cross-file answer, repeated codes, odd forms and a file, and checks the layout with long names and at 1920.
  - **If this fails, the user sees:** Half an answer restored, and the same customer spelled two ways.

- [ ] `UI-E53` | MEDIUM | One filter state and a clearer table: the selected type shown in the row switch, a highlight that stays on its value, a sideways-scroll cue, and legend samples (branch: `phase/ui-e53`)

  > Test: Load the support tickets, click Phone number in the rail, and confirm the row switch shows "Phone number ×" pressed with 8 rows, the highlight boxes only the phone values, and pressing All rows brings back all 24.

  **Entry Criteria:**
  `UI-E52` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Filters and the table, states.
  - **Row switch.** While a type is selected, `filter-changed` has a pressed third option `type-filter-clear` reading `<type label> ×`, with `rows-all` and `rows-changed` unpressed. Pressing any of the three clears the type.
  - **Status text.** `type-filter` keeps its text and uses the existing `.visually-hidden` class.
  - **Highlight.** Selected-type values use the box-shadow highlight with `box-decoration-break: clone` and `outline-style: none`.
  - **Sideways scroll.** When the grid scrolls sideways, `grid-wrap` shows edge shadows and `more-columns` (`<n> more columns →`) until scrolled to the end.
  - **Column switch.** It has the PRD's `title`.
  - **Legend.** `color-legend` shows a mini chip with class `out` but no `data-testid`, a yellow dashed mark, and a red dotted word.
  - **Earlier specs.** Every earlier spec that clicks `type-filter-clear` as a separate button, or asserts the outline style or the old swatches, is updated, keeping its counts. This includes `tests/ui-e31-rail-find.spec.js`, `tests/ui-e32-doc-find.spec.js`, `tests/ui-e45-switches.spec.js`, `tests/ui-e30-colours.spec.js`, `tests/ui-e42-kept-risk.spec.js`, `tests/core-e16-large-actions.spec.js` and `tests/int-e6-polish.spec.js` (its outline assertion becomes box-shadow).

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e53-filters-table.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error.
    - **Type filter.** Loads tickets and clicks the Phone number row.
      - Asserts `type-filter-clear` reads `Phone number ×` with `aria-pressed="true"` and `rows-all` is unpressed.
      - Asserts `filter-changed` and `column-filter` share one line (tops within 2 px) and `view-filters` stays right-aligned.
      - Asserts 8 rows show.
      - Asserts every PHONE value's computed `box-shadow` contains `2px` and its `outline-style` is `none`.
      - Presses `rows-all` and asserts 24 rows and no selection.
    - **Scroll cue.** Loads customers, presses `show-all-columns`, and asserts `more-columns` shows a number equal to the columns not fully in view. Scrolls the grid to the end and asserts `more-columns` is hidden.
    - **Legend.** Asserts `color-legend` contains an element with class `out` and no `data-testid`.
    - **Dark.** Repeats the filter checks in dark.

  **Done Criteria:**
  - [ ] One filter state in the row switch
  - [ ] Highlight confined to its value
  - [ ] Sideways-scroll cue and column count
  - [ ] Legend shows real samples
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** The switch always says what the table is showing, the highlight marks only what was asked for, and hidden columns are obvious.
  - **How we'll check:** run `npx playwright test tests/ui-e53-filters-table.spec.js`, expect exit code 0. The test selects a type, checks the switch state, highlight style and clearing, and the scroll cue and legend.
  - **If this fails, the user sees:** "All rows" lit up while only 8 rows show.

- [ ] `UI-E54` | HIGH | Room to work: shared gutters, a full-width workspace, left-aligned screens, toasts at the bottom right that are easy to read, and a footer that sits at the bottom (branch: `phase/ui-e54`)

  > Test: Open the customer list at 1920 wide and confirm the table uses the width with no empty side margins, and that Put values back and About start at the same left edge as the logo.

  **Entry Criteria:**
  `UI-E53` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Width and responsive layout, states, for desktop.
  - **Gutters and widths.**
    - `--gutter` is 16, 24, 32 or 48 px by breakpoint, used by the header, footer and every screen.
    - Screens with a max width are left-aligned at `--gutter`.
    - The workspace has no max width below 2400 px.
    - The rail is `clamp(300px, 20vw, 380px)` from 1180 px.
    - The desktop file switcher is at most `clamp(200px, 28vw, 420px)` and truncates with `title`. Copy and Download stay right-aligned.
  - **Toasts.** From 760 px they sit at the bottom right. Their Undo has at least 4.5:1 contrast in both themes. The Downloaded toast is skipped when the Saved panel opens.
  - **Footer and headings.** The footer sits at the bottom of short pages, and headings use `text-wrap: balance`.
  - **Earlier specs.** Every earlier spec that asserts the old widths, centring or toast position and text is updated. This includes `tests/ui-e5-export.spec.js` (toast at x = 16 and the Downloaded toast), `tests/ui-e19-layout.spec.js`, `tests/ui-e34-leftovers.spec.js`, `tests/ui-e33-reading.spec.js` and `tests/ui-e27-phone.spec.js`. The page never scrolls sideways.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e54-room.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in fresh browser contexts, waits for `window.__pii.ready`, and fails on any console error.
    - **1920.** Loads customers and asserts the grid's visible width is at least 1300 px and the content's left edge is at most 48 px from the viewport edge.
    - **Shared left edge.** At 1440 and 1920, for `#/`, `#/files`, `#/restore` and `#/about`, takes the smallest left of visible elements inside the active `#screen-*` that aren't visually hidden, and asserts it equals `#app-name`'s left within 1 px.
    - **Long names.** At 1440 loads a file with a 90-character name and asserts `download-clean` stays on the first row of `action-bar`, right-aligned.
    - **Toast.** Triggers a toast with Undo in light and dark. Asserts the Undo contrast ratio is at least 4.5, and at 1440 the toast's right edge is within 32 px of the viewport's right edge.
    - **Saved panel.** Downloads a file and asserts no `Downloaded` toast while the Saved panel is shown.
    - **Footer.** On `#/` at 1920x1080, asserts the footer's bottom is within 1 px of the viewport bottom.

  **Done Criteria:**
  - [ ] One gutter system; workspace uses the width; screens share a left edge
  - [ ] Long file names never push Download down
  - [ ] Toasts readable and out of the way
  - [ ] Footer at the bottom
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Big screens show more of the data, every screen lines up with the logo, and messages are easy to read without covering the list.
  - **How we'll check:** run `npx playwright test tests/ui-e54-room.spec.js`, expect exit code 0. The test measures widths and left edges, long names, toast contrast and position, and the footer.
  - **If this fails, the user sees:** Empty margins beside a squeezed table.

- [ ] `UI-E55` | HIGH | Phones and finishing touches: a wrapping action bar, a readable file switcher, a menu and Saved panel that fit, stacked dialog buttons, unclipped focus rings, and even spacing (branch: `phase/ui-e55`)

  > Test: Open the email sample on a 390-wide phone and confirm the file name is readable, the plus button doesn't cover it, and nothing scrolls sideways.

  **Entry Criteria:**
  `UI-E54` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, Width and responsive layout, states, for phones, focus and spacing.
  - **Phones (below 760 px).**
    - `action-bar` wraps, with the view switch on its own row.
    - `file-switcher` is at least 120 px wide, truncates its name and meta with `title`, and doesn't overlap `add-file`.
    - `file-menu` stays inside the viewport.
    - The Saved panel truncates long names, and `done-back` reads `Back to file`.
    - `kept-confirm` items stack name over values, and its buttons are full width.
  - **Focus and spacing.**
    - A focused `seg` option shows its ring inside the switch: `outline-offset + outline-width ≤ 0`, or an inset box-shadow. Other controls keep the 2 px `--tok` outline at a 2 px offset.
    - There is 16 px between `action-bar` and `done-panel`, and 6 px above field hints.
  - **Earlier specs.** Every earlier spec that asserts the old `done-back` text or phone layout is updated (including `tests/ui-e27-phone.spec.js` and `tests/ui-e24-saved.spec.js`).

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e55-phone-finish.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in fresh browser contexts, waits for `window.__pii.ready`, and fails on any console error.
    - **Phone, file switcher.** At 390x844, for customers, the email sample and the chats sample: asserts `file-switcher` is at least 120 px wide, doesn't intersect `add-file`, and has a `title` with the full name. Asserts the page's `scrollWidth` is 390. Opens `file-menu` and asserts it lies inside the viewport.
    - **Phone, long name.** Loads a file with a 90-character name and downloads it. Asserts no sideways scroll and `done-back` reads `Back to file`.
    - **Phone, confirm dialog.** Opens `kept-confirm` with a kept type and asserts its three buttons are each the dialog's content width.
    - **Focus.** At 1440 tabs to `rows-all` and asserts its focus ring is drawn inside the `seg`.
    - **Spacing.** Asserts `done-panel` starts 16 px (±1) below `action-bar`.

  **Done Criteria:**
  - [ ] Phone action bar, file switcher, menu and Saved panel fixed
  - [ ] Dialog buttons stack on phones
  - [ ] Focus rings and spacing fixed
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** On a phone the file name is always readable and nothing scrolls sideways; on any screen, keyboard focus is clearly visible.
  - **How we'll check:** run `npx playwright test tests/ui-e55-phone-finish.spec.js`, expect exit code 0. The test checks the phone layout for three file types and a long name, the dialog buttons, focus rings and spacing.
  - **If this fails, the user sees:** An empty file switcher on a phone.

- [ ] `UI-E56` | MEDIUM | About and safety rebuilt: promise cards with the proof first, what each choice does, grouped findings, what stays on this computer, security details folded away, and a help link from the choices (branch: `phase/ui-e56`)

  > Test: Open About and safety and confirm the first thing is three cards with the Try to send a test request button inside the first, followed by a table of what each choice does.

  **Entry Criteria:**
  `UI-E55` complete

  **Exit Criteria:**
  As the PRD section Ship Round 8, About and safety, and Small copy fixes, state.
  - **Page order and contents.** `#/about` has the PRD's order and contents:
    - the `not-checked` callout uses `notices.notChecked` and `notices.noFindingsWarning`;
    - `work` holds `notices.notice.paragraphs[1]` and `work-checklist`;
    - the listed ids are kept, and `choices`, `storage` and `about-toc` are added;
    - promise-card titles are h3;
    - What it finds examples follow the PRD's rule.
  - **Layout.** Body text is 16 px, the text column at most 68ch, and from 1180 px `about-toc` is sticky. The grid starts at `--gutter`.
  - **Help link.** `treatment-panel` gains `treatment-help` "Which should I use?", which opens `#/about` at `choices`.
  - **Copy fixes.** The Home demo heading reads `What the AI sees`, and Settings' Team rules section shows the PRD's sentence.
  - **Earlier specs.** Every earlier spec that asserts the old About structure or text is updated, keeping each fact it checks (storage keys, CSP text, versions, the privacy test, notice texts). `tests/ui-e8-about.spec.js` checks paragraph `[1]` only in `work`. This includes `tests/ui-e8-about.spec.js`, `tests/ui-e27-phone.spec.js`, `tests/core-e15-language.spec.js`, `tests/rules-2026-12-2.spec.js`, `tests/infra-e1-shell.spec.js`, `tests/ui-e17-start.spec.js` and `tests/ui-e36-home.spec.js`.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e56-about.spec.js`:
    - **Setup.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z#/about` in a fresh browser context at 1440x900, waits for `window.__pii.ready`, and fails on any console error except Chromium's Content Security Policy refusal after `privacy-test` is pressed.
    - **Top of page.** Asserts the H1 `About and safety`, three `promise-card`s above every H2, and `privacy-test` inside the first card (id `privacy`). Presses it and asserts the result pill says it was blocked.
    - **Tables.** Asserts the `choices` table's four rows and their cells as in the PRD, the two What it finds tables match the rail groups, and the never-stored line comes first in `storage`.
    - **Notices and security.** Asserts `not-checked` ends with `notices.noFindingsWarning` from `fixtures/rules-v1.json`, and the CSP text is inside a closed `<details>`.
    - **Text column.** Asserts the main text column is at most 68 × the width of `0` in the body font, and `about-toc` is sticky.
    - **Help link.** Loads tickets, opens Email address, presses `treatment-help`, and asserts `#/about` with `choices` in view.
    - **Phone.** At 390x844 asserts no sideways scroll and the cards stack.
    - **Copy fixes.** Asserts the Home demo heading `What the AI sees` and the Team rules sentence in Settings.

  **Done Criteria:**
  - [ ] Proof and promises first
  - [ ] Choices table explains Placeholder, Mask, Remove and Keep, linked from the rail
  - [ ] Findings grouped, storage stated plainly, security details folded
  - [ ] Readable column with a table of contents
  - [ ] Home and Settings copy fixed
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** A cautious reader sees the proof and the promises first, and learns in one table what each choice does.
  - **How we'll check:** run `npx playwright test tests/ui-e56-about.spec.js`, expect exit code 0. The test checks the page order, the proof, the tables, the notices, the folded details, the column width, the help link and the phone layout.
  - **If this fails, the user sees:** A long wall of text with the proof at the bottom.

- [ ] `UI-E57` | HIGH | Truncation sweep: no cut-off label on any screen, width or theme, with the fixes it finds (branch: `phase/ui-e57`)

  > Test: Run the truncation sweep and confirm no label is cut off on Home, the workspace, Put values back, the Saved panel, About or any dialog, at five widths in both themes.

  **Entry Criteria:**
  `UI-E56` complete

  **Exit Criteria:**
  - **The sweep.** It covers:
    - every sample, in light and dark, at 390, 1024, 1280, 1440 and 1920;
    - Home and the workspace (Cleaned, Original, a selected type, a kept type, Column settings);
    - Put values back, with and without a key, and the Saved panel;
    - About;
    - the dialogs: `settings-dialog`, `columns-sheet`, `kept-confirm`, `key-dialog`, the key-unlock panel and `term-dialog`.
  - **No truncation.** No visible element with text has `text-overflow: ellipsis` truncating its text. The only exceptions are `#file-switcher-name`, `#file-switcher-meta`, `#restore-source-select` and `#key-file-name`, each with its full text in `title`.
  - **No sideways scroll.** The page never scrolls sideways.
  - **Fixes.** Every truncation the sweep finds is fixed in this phase.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/ui-e57-truncation.spec.js`: Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z` in fresh browser contexts and fails on any console error.
    - Has one `test()` per sample and theme, so no test exceeds the configured timeout.
    - Each test walks the states in the Exit Criteria at the five widths. For every visible element with text and computed `text-overflow: ellipsis`, it asserts `scrollWidth <= clientWidth`, unless the element is one of the four exceptions and its `title` equals its full text.
    - Each test asserts the page's `scrollWidth` equals the viewport width.

  **Done Criteria:**
  - [ ] Sweep covers every screen, dialog, width and theme
  - [ ] No truncated label outside the four exceptions
  - [ ] No sideways scroll anywhere
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** No label anywhere in the tool is cut off.
  - **How we'll check:** run `npx playwright test tests/ui-e57-truncation.spec.js`, expect exit code 0. The test walks every screen and dialog at five widths in both themes and measures each label.
  - **If this fails, the user sees:** A label cut off on the first screen they open.

- [ ] `INT-E8` | CRITICAL | Ready to share: a tidy repository, a README that matches the tool, fresh screenshots, and the release file (branch: `phase/int-e8`)

  > Test: Run the ship check and confirm the repository root holds only the expected files, the README's labels and paths match the build, and release/simple-pii.html is built with its checksum.

  **Entry Criteria:**
  `UI-E57` complete

  **Exit Criteria:**
  - **Repository.**
    - `design/ref/` moves to `docs/design-reference/` and `audits/` to `docs/audits/`.
    - `design/fonts/` (a copy of `src/fonts/`) and `.env.example` are removed.
    - Specs that read those paths are updated: `tests/int-e5-round.spec.js`, `tests/ui-e15-tokens.spec.js` (which checks `src/fonts/` instead) and `tests/int-e7-ship.spec.js` (which checks `docs/audits`).
    - `package.json` gains `"description": "Make a file safe to give to AI: find and swap personal details in your browser, then put the real values back."` and `"license": "MIT"`, and keeps `"private": true`.
    - The top level of tracked and untracked-but-not-ignored files is exactly: `.gitignore`, `LICENSE`, `README.md`, `docs/`, `fixtures/`, `package-lock.json`, `package.json`, `playwright.config.js`, `prd.md`, `roadmap.md`, `scripts/`, `src/`, `tests/` and `verification.md`.
  - **README.** `README.md` is the owner's text and is not reworded.
  - **Screenshots.** `npm run screenshots` regenerates the three README screenshots from this build, and the PNGs are committed.
  - **Final build.** `npm run release` writes the release file and checksum. The page makes no request other than the document and logs no console error.

  `npx playwright test` passes in full.

  **TDD Requirements:**
  - `tests/int-e8-ship.spec.js`:
    - **Repository.** Lists files with `git ls-files --cached --others --exclude-standard` through `child_process.execSync`, keeps those that exist on disk, and asserts the exact top level above. Asserts no `design/` or `audits/` path or `.env.example` remains, and the `package.json` fields.
    - **README.** Asserts `README.md` and `dist/index.html` each contain:
      - Copy text
      - Download cleaned file
      - Put values back
      - Column settings
      - About and safety
      - Try to send a test request
      - Remember my settings
      - Team rules
      - Export team rules
      - People and contact details
      - Numbers and secrets
    - **Paths.** Asserts these paths exist: `docs/screenshots/workspace.png`, `docs/screenshots/put-values-back.png`, `docs/audits`, `prd.md`, `roadmap.md`, `LICENSE`, `src/fonts/OFL.txt`, `scripts/build.mjs`, `src/engine`, `src/ui` and `fixtures`.
    - **Scripts.** Asserts `package.json` has the `start`, `test`, `release` and `screenshots` scripts.
    - **Release.** Runs `npm run release` and asserts the checksum file matches the release file.
    - **Network.** Opens `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z`, loads each sample, records every request and console message, and fails on any request other than the page or any console error.

  **Done Criteria:**
  - [ ] Repository top level tidy, design and audit material under docs
  - [ ] package.json described and licensed
  - [ ] README labels and paths match the build
  - [ ] Screenshots regenerated and committed
  - [ ] Release file and checksum built, zero network requests
  - [ ] All tests in TDD Requirements pass
  - [ ] Reviewer agent has approved the phase output

  **Behavioral Verification:**
  - **User-observable:** Someone opening the repository sees a clean project and a README that matches what they'll use.
  - **How we'll check:** run `npx playwright test tests/int-e8-ship.spec.js`, expect exit code 0. The test checks the files, package fields, README labels and paths, the release checksum and network requests.
  - **If this fails, the user sees:** A repository with leftover folders, or a README that describes a button that isn't there.
