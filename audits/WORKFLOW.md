# Simple PII: workflow audit

Build 1.0.0, rules 2026.12.2, Chromium, 1280x800 unless noted, synthetic data. Clicks are counted from landing, excluding typing. Scroll is the px to the primary action. Scripts are in `scripts/`, data in `data/`, screenshots in `shots/`.

## Workflows

| # | Workflow | Works? | Clicks | Scroll px | Issues |
|---|---|---|---|---|---|
| 1a | Tickets sample → download | Yes. File = Cleaned view (24/24 rows, 0 diffs) = `__pii.output()` | 6 first visit (notice, sample, skip tour, Decide, Remove it, Download); 4 returning | 0; 139 after tour; **446 at 1440x900** | F-11, F-12 |
| 1b | Customers sample | Yes, matches | 3 | 0; 293 at 1440 | F-11 |
| 1c | Email sample | Yes, matches | 3 | 0 | none |
| 1d | Chats sample | Yes, matches | 3 | 0; 116 at 1440 | F-12 |
| 2 | Own CSV with free text, TSV, JSONL, paste | Yes, matches | 3 (paste 4) | 0 | F-15 |
| 2b | Own JSON | Download ≠ Cleaned view | 3 | 0 | F-07 |
| 3 | Several files: switch, remove, undo | Yes. Placeholders are shared; the last file loaded is active; export is per file | +2 per file | 0 | F-02, F-06, F-15 |
| 4 | Treatments, column modes, terms, Mark as personal, Check these, keys | Yes, with defects | 1 per change | 0 | F-01, F-05, F-14 |
| 5 | Copy, .json/.md reports, restore key | Yes. Copy = output; reports have no values | 1 each | 0 | F-08, F-13 |
| 6a | Restore in the same tab | Yes | 3 | 0 | F-02 |
| 6b | Restore with key, fresh context | Yes | 7 | 0 | F-04, F-13 |
| 6c | Restore a cleaned file | Yes with a key (75 restored, masks stay) | 1 | 193 | F-09 |
| 7 | Settings: remember, rules export/import, clear, reload, leave warning | Yes, and the leave warning fires | 2–4 | 0 | F-10 |
| 8 | 6.2 MB CSV (25,927 rows) | Scan: progress 0.1 s, first % 0.6 s, done 5.3 s; click 85 ms; Cancel 0.06 s | 1 | 0 | **F-03**, F-06, F-16 |
| 9 | Empty, whitespace, header-only, PNG-as-.csv, bad JSON, unclosed quote, 35.5 MB | Yes, correct messages in ≤0.4 s | 1 | 0 | none |

## Findings

**F-01 (high): Check these can ship a card number.**
- Steps: tickets sample → Check these → ↓ to "Dallas" → `n`.
- Result: focus jumps to the required card `4111 1111 1111 1112`. A second `n` keeps the card, and it is exported in clear.
- Evidence: `ui/check.js:152` stores an index, which `:426-429` then looks up as a `data-id`; `shots/w4-09-focus-jumped-to-card.png`.
- Fix outcome: after a decision, focus goes to the next item.

**F-02 (high): Restore count is wrong after removing a file.**
- Steps: clean the customers sample → remove the file → Restore `[NAME_1]`.
- Result: "This tab: 100 placeholders" beside "Restored 0 … Not found". (EC-25).
- Evidence: the map is built from current datasets (`ui/store.js:184`), but the count and gate use `session.byToken` (`ui/restore.js:376,233`); `shots/w6-03-after-file-removed.png`.
- Fix outcome: removed files still restore, and the count equals what can be restored.

**F-03 (high): large-file edits freeze the page.**
- Result on the 6 MB file, with no progress and no Cancel: "Only rows with changes" 20.3 s, column mode 19.2 s, add term 16.0 s, each Check decision 5.1 s (6,458 pending), "Not sensitive anywhere" 2.9 s.
- Evidence: synchronous rescan at `ui/store.js:289`; O(rows×detections) at `ui/review.js:582` and `:510`.
- Fix outcome: each action responds within 1 s or shows progress with Cancel.

**F-04 (high): an unlocked key silently overrides the tab.**
- Steps: load the tickets sample (tab `[NAME_1]` = Maria Gonzalez) → unlock the customers key → restore `[NAME_1]`.
- Result: "Jane", with no warning.
- Evidence: the key is auto-selected at `ui/restore.js:265`; `shots/w6-07-key-vs-tab-collision.png`.
- Fix outcome: the source never switches silently, and tokens that conflict between tab and key are flagged.

**F-05 (medium): Undo reverts the wrong change.**
- Steps: Requester → Skip, then Status → Name.
- Result: the toast still offers "Requester will be left as is. Undo", which reverts Requester.
- Evidence: `ui/review.js:281`; `shots/w4-11-stale-undo-toast.png`.
- Fix outcome: Undo always targets the latest change.

**F-06 (medium): files are dropped silently.**
- Steps: choose orders.csv, empty.csv and events.jsonl together.
- Result: two files load; empty.csv is never mentioned. A file added mid-scan is ignored too.
- Evidence: `ui/clean.js:516-518`.
- Fix outcome: every refused or skipped file is named, with its reason.

**F-07 (medium): JSON preview ≠ download.**
- Result: in `people.json`, the email used as a key (`jo.smith@example.com`) is not highlighted and is unchanged in the Cleaned view, but it is `[EMAIL_3]` in the file. A `é` escape shows raw in the view but decoded in the file.
- Evidence: `ui/doc.js:90` skips key detections.
- Fix outcome: the view equals the download, and every change can be reviewed.

**F-08 (medium): masked values are restorable.**
- Result: the customers cleaned file has 75 placeholders, but the tab and key hold 100. Restoring `[DOB_1] [POSTCODE_1]` returns `1985-03-12 60611`, values that were masked. (G4).
- Evidence: `engine/treat.js:94` and `ui/store.js:184` ignore treatment.
- Fix outcome: only placeholders present in an output are mapped, counted or saved in keys.

**F-09 (medium): file restore runs with no source.**
- Result: in a fresh tab it downloads an unchanged `*-restored.csv`, says "Restored 0", and lists 75 "Not found" tokens under the paste box.
- Evidence: `ui/restore.js:334`; `shots/w6-04-fresh-file-restore-no-source.png`.
- Fix outcome: the action is gated, and its messages stay in its own card.

**F-10 (medium): "Remember my choices" does not stay off.**
- Result: after a reload it is back on, and later choices are saved. "Clear saved data" also turns it off for the current tab only.
- Evidence: `ui/store.js:109,483`.
- Fix outcome: the setting persists.

**F-11 (medium): primary button below the fold.**
- Result: panels default open at ≥1400 px, so at 1440x900 "Decide…/Next: Export" is 446 px down. After the tour it is 139 px down at 1280.
- Evidence: `ui/review.js:731`; `shots/w1-tickets-review-1440x900.png`.
- Fix outcome: no scrolling at 900, 1280 or 1440 px.

**F-12 (low): contradictory status.**
- Result: the Check panel says "All decided. Your file is ready." while Export says "2 items still need your decision". "Always removed" appears next to Mask.
- Evidence: `ui/check.js:261`, `ui/export.js:49`, `ui/review.js:228`.
- Fix outcome: one consistent status.

**F-13 (low): missing feedback.**
- Result: the Check-panel download shows no confirmation (`ui/check.js:236`). The key file name is not shown before Unlock. Enter does not save a key. Every key is named `simple-pii-restore-key.json`.
- Fix outcome: every action confirms itself, and keys can be told apart.

**F-14 (low): clamped text cannot be selected.**
- Result: table cells clamp to 2 lines. A double-click past the clamp selected a word in the next row.
- Evidence: `shots/w4-03-mark-selection.png`.
- Fix outcome: the full cell text can be revealed and selected.

**F-15 (low): multi-file housekeeping.**
- Result: the paste dialog keeps old text and the default name, so you get duplicate "pasted-text.txt" files (`ui/add.js:276`). Undoing a non-active removal switches the active file (`ui/clean.js:242`).
- Fix outcome: names are unique, and Undo restores the earlier view.

**F-16 (low): scan blocks the page.**
- Result: the 6 MB scan has one 1.1 s long task, and each Review refresh costs about 0.75 s (`ui/review.js:510`).
- Fix outcome: no task over 200 ms.
