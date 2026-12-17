# Simple PII

Simple PII is one self-contained offline HTML page that finds and replaces personal information in CSV, TSV, JSON, JSON Lines, and text files. It runs entirely in the browser tab and uploads nothing: there is no server code that receives data, no account, and no storage of your files.

## Run

```
npm install
npm start
```

`npm start` builds `dist/index.html` and serves it at http://localhost:4111/.

The built `dist/index.html` can also be opened directly from disk (`file://`): all JavaScript, CSS, rules, the name lexicon, and the samples are inlined, and the page makes no network requests.

## Clean a file

1. Open http://localhost:4111/ and drop in a file, paste text, or choose one of the four samples.
2. Review the findings; choose how each type is changed.
3. The bar above your data says whether anything needs a decision. If it does, press **Go to it** to open **Check these** and decide the uncertain findings.
4. Press **Download cleaned file** in the bar to save the cleaned file. The Saved panel that follows also offers **Copy text**, JSON and Markdown report downloads, and **Save a restore key**.

## Before you use it at work

### Before you start

Simple PII helps you find and replace personal information before you share data with an AI tool. It lowers risk, but it cannot promise to find everything. Always check the result before you share it.

Using it for work? Check with your company’s legal, privacy, or information security team before you share company or customer data with any AI tool, even after cleaning it. They can confirm that this tool, the way you use it, and the AI tool you plan to use meet your company’s policies and any contracts or laws that apply.

Simple PII is not legal advice and does not replace your company’s approval process.

You will see this notice on your first visit and in every report. When it appears, choose "I understand" to continue.

## What it does not check

Simple PII lowers risk; it cannot promise to find everything. Finding nothing does not prove that nothing sensitive is there. It does not check:

- Passport, driver’s license, and national ID numbers (other than US Social Security and UK National Insurance numbers)
- Health and medical information
- Biometric data
- Anything inside images, scanned documents, PDFs, or spreadsheet files (save spreadsheets as CSV first)
- Names and addresses written in languages other than English
- Names written in lowercase or all capitals in free text, and uncommon names that appear without a greeting, title, or signature
- Web links that point to a person without a profile path or the person’s name in the link, and email addresses disguised in other ways than “name at example dot com”
- Details that identify someone only in combination, such as a job title, employer, and city together

## Confirm it stays offline

Open the **About & safety** page (`#/about`), find the **Check it yourself** section, and press **Try to send a test request**: the page deliberately tries a request that its Content Security Policy (`connect-src 'none'`) refuses, and the browser reports the block. You can also open your browser developer tools, switch to the Network tab, and reload the page: only the document itself is requested. Nothing is uploaded because the browser refuses every other connection.

## Run the tests

```
npm test
npx playwright test tests/int-e2-e2e.spec.js
npx playwright test tests/int-e3-round.spec.js
```

The suite uses `@playwright/test` and expects the Chromium build it installs. Tests run against the local server started by `npm start`.

Do not edit anything under `fixtures/` in a build phase — it ships with the project, and the owner updates it as one versioned change (rules 2026.12.2).
