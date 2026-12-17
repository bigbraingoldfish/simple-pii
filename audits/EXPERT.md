# Simple PII: expert UI audit

Screens: `shots/<state>-<width>-<theme>.png`. Data: `probe.py`, `kb.json`, `contrast.json`.

## Verdict

Not shippable as a polished portfolio piece yet. The engine, safety model and Cleaned view prove the concept, but the page around them is still a prototype. At 1440×900 the data sits 454px below the fold. Uncertain items can't be judged without context. 22 controls are unstyled native widgets. At phone width the header breaks the page. The fixes are layout, one button system, focus and copy, not engine work. There are 2 blockers and 9 highs.

Nielsen heuristics, by finding: visibility of status (IA-6, A-1), match with the real world (C-5, R-2), user control (IA-4, C-2), consistency (VS-1, VS-2, C-4), error prevention (IA-3, C-1), recognition (IA-2, IA-3), efficiency (IA-1, A-2), minimalist design (IA-5, C-6), error recovery (C-3), help (IA-4).

## Information architecture

| ID | Sev | Evidence | Outcome |
|---|---|---|---|
| IA-1 | blocker | Panels auto-open at ≥1400px (`review.js:731`), so wider screens show less data. At 1440 the table starts at 1354px (tickets), 1201 (customers), 1024 (chats), and the primary button at y=1310. At 1280 the table starts at 303px. `03-review-tickets-1440-light-full.png` | Data and the primary action are above the fold at every width ≥1024. The type summary is compact. |
| IA-2 | high | The table is 1783–2008px wide in a 1084px box, and Description (where pending items are) starts off-screen. It also scrolls internally (`styles.css:690`): two scrollbars, pager hidden. `03-review-tickets-1280-light.png` | Pending rows can be found from the table. Free-text columns get width. One vertical scroll. |
| IA-3 | high | Check these shows the value only ("Dallas"), with no surrounding text (`check.js:198`). Text files give "Characters 123–145" as the location (`check.js:105`). The drawer is modal. `07-check-1440-light.png` | Each item shows its surrounding words with the value marked, plus a location a person understands. |
| IA-4 | high | The tour leaves the findings panel open (`tour.js:67`). At 1280 the table drops from 303px to 947px, and focus ends on body. Step 3 targets the 20px stepper badge (`tour.js:20`), and its card covers the button it describes. `15-tour-3-1280-light.png` | The tour leaves the layout as it found it and points at the control it names. |
| IA-5 | medium | Export shows per-type counts three times (`export.js:212-255,391-434`). Columns appear as raw codes, e.g. "NAME (placeholder)". The step's wrapper is dropped (`clean.js:381`), so its spacing rules never apply. `09-export-ready-1440-light-full.png` | One summary and one table, with readable labels and the intended spacing. |
| IA-6 | medium | On Restore, the optional key card comes before the paste box, and its primary-styled button gives the screen two primaries (`restore.js:100,217-229`). Choosing a key file gives no feedback. `10-restore-empty-1280-light-full.png` | Paste → restore → copy is the only primary path. The key is secondary and confirms the chosen file. |
| IA-7 | medium | The first visit shows an empty 260px sidebar that duplicates Choose a file. On Review, "Your files" (22px) is the largest text. At 1024 the stacked bars push the data to 401px. `02-add-1440-light.png` | The sidebar appears only with two or more files. Heading sizes follow importance. |

## Visual system

| ID | Sev | Evidence | Outcome |
|---|---|---|---|
| VS-1 | high | 22 controls render in native 13.33px Arial because there is no base control style. They include Choose a file (94×21, the main call to action), Paste text, Original/Cleaned, the pager and selects. In dark they show as grey slabs. `02-add-1280-dark.png` | One button component (primary, secondary, quiet) and one control height everywhere. |
| VS-2 | high | `.button-primary` has no padding, height or font (`styles.css:1350`). As a result the drawer's "Download cleaned file" is a 20px unpadded bar, and "Open restore key" is squashed against its label. `07-check-done-1440-light.png` | Primary buttons look the same everywhere. |
| VS-3 | medium | The findings grid wraps labels to three lines. The item total takes up a whole cell. Password, CVV and PIN get one-option selects. `03-review-tickets-1440-light.png` | One-line rows. Locked types show a static label. |
| VS-4 | medium | The gear fills solid and reads as a blob. The dark-theme sun is a 9px dot (`main.js:81-91`). `17-icons-zoom-dark.png` | A recognisable gear and sun at 20px. |
| VS-5 | medium | Control heights vary from 19 to 37px across 8 sizes, with 12 font sizes and padding set per ID. The `.app-name` rule never matches (`styles.css:60`). The dark backdrop barely dims the page. `09b-key-dialog-1280-dark.png` | Shared size tokens. Modals stand out in dark. |

## Accessibility

| ID | Sev | Evidence | Outcome |
|---|---|---|---|
| A-1 | high | Focus falls to body after a keyboard sample load, "Next: Export" and the tour. The term dialog focuses the select, not the text field, and never returns focus (`terms.js:201`). Tab leaves the term dialog, paste dialog and popover, though the popover is marked `aria-modal` (`popover.js:98`). `kb.json` | Focus lands predictably on every step change and dialog open/close. Modals trap Tab. |
| A-2 | high | All 119 highlights are tab stops (`review.js:561`). "Next: Export" is Tab 22. `kb.json` | The table is one Tab stop with arrow keys inside. |
| A-3 | medium | WCAG 1.4.11: field borders are 1.37:1 in light and 1.35:1 in dark, and they are the only edge of the text inputs. The pending "?" is 4.08:1 at 10px. All text token pairs pass AA (lowest 4.67). `contrast.json` | Boundaries reach 3:1. The marker reaches 4.5:1 and is larger. |
| A-4 | medium | Targets under 24px (2.5.8): the checkbox (13×13), the delimiter select (19px tall), Original/Cleaned (19px, 4px apart), Skip to table and the pager. `03-review-tickets-1280-light.png` | Every target that isn't inline text is ≥24px (aim for 32). |
| A-5 | medium | Review's main area has no visible heading, and the nav is unlabelled. The grid is named "Table of rows". The delimiter select has no visible label. The step button's accessible name is "2 Review1". The dropzone nests a button. `03-review-tickets-1280-light.png` | Names and headings describe the task. One control per action. |

## Responsive

| ID | Sev | Evidence | Outcome |
|---|---|---|---|
| R-1 | blocker | At 390px the fixed 56px header doesn't wrap (`styles.css:49`). The nav breaks onto three lines, the badge clips into a circle, and Settings and the theme toggle go off-screen. Every route scrolls 138px sideways. `03-review-tickets-390-light.png` | The header collapses. Nothing scrolls sideways from 320 to 430px. |
| R-2 | low | JSON Lines shows as raw minified JSON, and tags split from their values at line wraps. `06-review-chats-1024-light.png` | Records are readable, and each tag stays with its value. |

## Copy

| ID | Sev | Evidence | Outcome |
|---|---|---|---|
| C-1 | high | "Always removed" appears beside types that are masked, e.g. a card becomes `**** 1111` (`review.js:223`). `03-review-tickets-1440-light.png` | The lock label states the real rule. |
| C-2 | high | The trust strip says settings are remembered "only if you turn that on" (`add.js:155`). Remembering is actually on by default (`store.js:109`), and the off setting isn't saved. `12-settings-1280-light.png` | The default and the copy agree, and the choice persists. |
| C-3 | medium | The counts disagree. Export shows "Decide on 1 item first", "2 items still need your decision" and "116 of 119". The drawer says "All decided" above two open items (`check.js:296`). `09-export-blocked-1280-light.png` | Required and optional are separate words, with the same numbers everywhere. |
| C-4 | medium | One decision has several labels. Check these: "Remove it / Not a card - keep". Popover: "Not a real card or bank number", even for passwords and SSNs (`popover.js:156`). The hint says "a change it". The tour says only card and bank details block export. `07-check-1440-light.png` | One label set for each type group. |
| C-5 | medium | Jargon: Placeholder, Mask, Treatment, Auto, Scan text, an unlabelled "Comma", UTF-8, Report (.json/.md), "fails the card checksum". `03-review-tickets-1440-light-full.png` | Plain labels with examples. Technical detail goes behind a disclosure. |
| C-6 | medium | Repetition: the not-checked list appears 3 times and the legal notice 4 times. "Nothing leaves this tab" appears 4 times on the first screen. The theme label ("Dark theme") could mean the state or the action. `09-export-blocked-1280-light.png` | Say each thing once, where it matters, and link to it elsewhere. |

## Keep

- The side-by-side and Cleaned views (`05-review-email-split-1280-light.png`), the clearest proof of the product.
- The text tags inside highlights, so color is never the only signal.
- The token palette: every text pair passes AA in both themes, and the focus ring is ≥6:1.
- The export gate with its reason, Undo toasts, "Found 0 times" term counts, and errors that name a next step.
- The Check these keyboard model (arrows, a/n, focus moves on).
- No animation, no network, and concrete security facts on About.
