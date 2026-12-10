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

- [ ] `INT-E2` | HIGH | End to end: full flows on every sample with zero network requests and no stored personal data, accessibility checks in both themes, resize checks, and the README (branch: `phase/int-e2`)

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

