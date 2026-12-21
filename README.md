# Simple PII

**Make a file safe to give to AI.** Simple PII finds names, emails, phone numbers, card numbers and other personal details in a file and swaps them for placeholders like `[NAME_1]`, right in your browser. You give the AI the cleaned copy, then paste its answer back in and the real values return.

It is one HTML file. There's nothing to install, no account, and it cannot connect to the internet.

![Simple PII showing a support-ticket file with names and emails swapped for placeholders](docs/screenshots/workspace.png)

## Use it

**Try it now** at [bigbraingoldfish.github.io/simple-pii](https://bigbraingoldfish.github.io/simple-pii/). It's the same page as the download, and nothing you open in it leaves your browser.

To use it offline:

1. Download `simple-pii.html` from the latest release.
2. Double-click it. It opens in your browser (Chrome, Edge, Firefox or Safari) and works offline.
3. Drop in a file, or try one of the four samples.

That's all. No command line, no admin rights, and no browser extension, so it works on locked-down work laptops too.

## How it works

1. **Clean.** Drop in a CSV, TSV, JSON, JSON Lines or text file (up to 25 MB). Every personal detail it finds is already handled with a safe default. Anything it isn't sure about is shown in yellow for you to decide.
2. **Give it to the AI.** Press **Copy text** to paste the cleaned version into your AI tool, or **Download cleaned file** to upload it. The same value gets the same placeholder everywhere in the file, so the AI can still follow who is who.
3. **Put values back.** Paste the AI's answer into **Put values back** and each `[NAME_1]` turns back into the real name, in the same tab. To do this later or on another day, save an encrypted **restore key** after you download.

| Colour | Meaning |
|---|---|
| Blue | Simple PII changed this |
| Yellow | Needs a look from you |
| Red dotted underline | Kept as written. It goes to the AI as it is |

![Put values back, with the AI's answer on the left and the real values filled in on the right](docs/screenshots/put-values-back.png)

## Choosing what happens to each detail

Click a type in the list on the left to see what its first value would become under each choice:

| Choice | The AI sees | Can the AI tell people apart? | Can you put it back? | Use it when |
|---|---|---|---|---|
| Placeholder | `[EMAIL_1]` | Yes | Yes | the AI needs to count, compare or join (the default) |
| Mask | `m***@example.com` | Not reliably | No | it should read naturally and who is who doesn't matter |
| Remove | `[EMAIL REMOVED]` | No | No | the value is never needed |
| Keep | the real value | Yes | Not needed | it isn't personal in this file |

Masking can make different people look the same. When it does, Simple PII says how many merged. Card, bank, password, Social Security and National Insurance numbers never get placeholders: they're masked to the last 4 digits or removed.

Placeholders match across every file you clean in the same tab, so the AI can join a customer list with support tickets. Files cleaned in another tab or on another day get different numbers, so clean files you want to join together.

Any personal detail you keep as written, and any column you choose not to check, is listed for you to confirm every time you copy or download. In **Column settings** you can also leave a CSV or TSV column out of the download completely.

## What it finds

- **People and contact details:** names, email addresses, phone numbers, street addresses, ZIP and postcodes, dates of birth, IP addresses, personal web links, customer and account IDs, and any word you add yourself. These get placeholders, except ZIP and postcodes and dates of birth, which are masked by default.
- **Numbers and secrets:** card numbers, card security codes and expiry dates, gift card numbers, PINs, IBANs, bank account, routing and sort code numbers, US Social Security and UK National Insurance numbers, and passwords or secret keys. These are masked (`**** 1111`) or removed, never swapped for placeholders.

**What it doesn't check:** other national ID numbers (passports, driver's licences), health information, biometric data, anything inside images, PDFs or spreadsheet files (save them as CSV first), names and addresses in languages other than English, and details that identify someone only in combination, such as a job title, employer and city together. Finding nothing doesn't prove there's nothing sensitive. Always look before you share.

## Privacy and security

- **Nothing leaves the tab.** The page's Content Security Policy blocks every connection (`connect-src 'none'`, `default-src 'none'`). To check it yourself, open **About and safety** and press **Try to send a test request**: the browser refuses it. Or open your browser's Network tab and reload the page: only the page itself loads.
- **Your data is never stored.** Files, findings and the list of swaps live only in the open tab and are gone when you close it. The page saves only three settings on this computer: the theme, that you've read the first-visit notice, and, unless you turn off "Remember my settings", how each type and column is handled.
- **The restore key is encrypted** with AES-256-GCM, using a key derived from your passphrase with PBKDF2-SHA-256 (600,000 rounds). The passphrase must be at least 12 characters and is never saved. If you forget it, the key can't be opened.
- **Know what's sensitive:**
  - **Cleaned file:** safe to share, apart from anything marked kept as written.
  - **Restore key:** holds the real values. Store it as carefully as the original file.
  - **Restored text:** contains the real data again. Text you copy stays on your clipboard until you copy something else.
- **No dependencies at runtime.** The page is plain JavaScript with fonts and samples built in. You can read every line of it.

## Before you use it at work

Simple PII lowers risk, but it can't promise to find everything. Check with your company's privacy, legal or security team before you share company or customer data with any AI tool, even after cleaning it. Simple PII is not legal advice.

To share how your team treats each type (for example, always remove dates of birth), use **Settings → Team rules → Export team rules** and send the file to your colleagues.

## Check your download

Each release lists the SHA-256 of `simple-pii.html`. Compare it with yours:

```
Windows:  Get-FileHash simple-pii.html
macOS:    shasum -a 256 simple-pii.html
Linux:    sha256sum simple-pii.html
```

## For developers

```
npm install
npm start            # builds dist/index.html and serves it at http://localhost:4111/
npm test             # the Playwright suite
npm run release      # release/simple-pii.html and release/SHA256SUMS.txt
npm run screenshots  # regenerates docs/screenshots/
```

The source is in `src/`: `engine/` finds and treats details, `ui/` draws the page. `scripts/build.mjs` inlines everything into one file and pins the page's script by hash in its Content Security Policy. Detection rules, the name list and the samples live in `fixtures/`.

## How it was built

Simple PII was built phase by phase by [Lullabeast](https://github.com/bigbraingoldfish/lullabeast), an open-source multi-agent pipeline that plans, builds and reviews each phase against written tests, running on DeepSeek V4.1 Flash. It took 83 phases over one initial build and eight improvement rounds: 37 hours of active build time, 963 million tokens (94% read from cache) and $12.98 in model costs. [docs/BUILD-HISTORY.md](docs/BUILD-HISTORY.md) shows what started each round, what it built and what it cost. The spec, roadmap and reviews are in this repository (`prd.md`, `roadmap.md`, `docs/audits/`).

## License

MIT, see `LICENSE`. The IBM Plex fonts are under the SIL Open Font License (`src/fonts/OFL.txt`).
