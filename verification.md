# Verification

## Project type
web-app

## Entry point
- Command: `npm start`
- Ready signal: HTTP 200 from http://localhost:4111/

## Prerequisites

### Tools
- Node.js 22 — builds the page with esbuild and runs the local server and the Playwright test runner — needed by all
- Chromium — headless browser for the page checks, installed by @playwright/test 1.56.1 — needed by INFRA-E1, UI-E1, UI-E2, UI-E3, UI-E4, UI-E5, UI-E6, AUTH-E1, UI-E7, UI-E8, INT-E1, INT-E2

### Environment
- PORT (config) — port for the local server, defaults to 4111 — used by all

## Public surface
1. Open Simple PII as one self-contained page that works offline and cannot connect to the internet
2. Acknowledge a first-visit notice about checking with legal or security before using it at work
3. Add a CSV, TSV, JSON, JSON Lines, or text file, paste text, or open one of four samples, and get a plain-language message for files it cannot read
4. See every finding highlighted with its type, the rule that found it, and its confidence, in a table or document view
5. Choose how each type is changed (placeholder, mask, remove, or keep), set how each column is handled, and compare the original with the cleaned view
6. Decide on uncertain findings in Check these with the mouse or keyboard; uncertain card and bank details must be decided before export
7. Add custom terms that must always be hidden, including from a text selection
8. Download the cleaned file, copy the cleaned text, and download a JSON or Markdown report with no personal values
9. Put original values back in place of placeholders in pasted text or a cleaned file, in the same tab or later with an encrypted restore key
10. Keep treatment and column choices on this computer and share a team rules file
11. Read what the tool checks and does not, what to send a legal or security team, and confirm the page cannot connect to the internet
12. Check files up to 25 MB with a progress bar and a cancel button
13. Drive everything through `window.__pii` for testing

## Verification stack
- Acceptance tool: playwright
- Notes: The reviewer starts the app with `npm start` (which rebuilds `dist/index.html`) and drives `http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z`, waiting for `window.__pii.ready`; test mode hides the first-visit notice and tour and fixes the report time. Engine checks import `src/engine/*.js` in Node and compare results with `fixtures/reference-values.json`, which application code must never import; the shipped `fixtures/` folder must not change. Browser checks use fresh contexts, `data-testid` selectors, and Playwright's download events, and fail on any console error except Chromium's Content Security Policy refusal messages in the two checks that provoke them on purpose (INFRA-E1 and UI-E8).
