# Simple PII: first-time user audit

Chromium, 1440x900 and 1280x720, light and dark. Screenshots are in `shots/`, data in `data/`: a synthetic 6-row ticket CSV with a notes column, a pasted email, and the built-in samples.

## Verdict

Dana would use the cleaning half again. Her CSV became paste-ready text in 6 clicks, locally, and the output was good: every email, phone, SSN and card number was caught, plus both addresses and 15 names. Only "lives at 744", "Visa ending 4242" and a gate code got through. She trusts it less than the output deserves. The screen contradicts itself, it says her English file "may not be in English", and her cleaned notes are hard to read before export. The restore half is where she gets hurt. Nothing tells her she needs a key before closing the tab, and yesterday's AI reply pasted against today's file fills in the wrong customers' names without any warning.

## Journey

1. `01_land_1280_light`: a legal modal. "PII? Legal team?" She clicks *I understand* unread. **Annoying.**
2. `02_home_1440_light`: no headline saying what it does, and grey native buttons look unfinished. She finds *Choose a file*. **Annoying.**
3. `13_day1_light_a_review_top`: the highlighted names reassure her. Then "may not be in English" appears on English data: "wrong file?" **Annoying.**
4. `13_day1_light_b_table_original`: the notes column, the one she worries about, is off the right edge. **Painful.**
5. `13_day1_light_c_table_cleaned`: on *Cleaned*, the notes are cut off with "…". She finds that clicking a cell expands it only by accident (`05_click_notes_cell`). **Painful.**
6. `03_after_upload_full`: "Card number · Mask · Always removed": which one? "Scanned as text / Auto / IBAN" is noise to her. **Annoying.**
7. `13_day1_light_d_export`: Copy works and a toast confirms it. There's no preview. "Save restore key…" sits between "Report (.json)" buttons, so she skips it. **Painful.**
8. `09_restored`: in the same tab, Restore → paste → *Put the originals back* brings the names back, highlighted green. Works.
9. `20_mangled_restore`: ChatGPT wrote `[Name_1]` and `NAME_3`. Both stay unchanged while the page says "Restored 2 placeholders." **Painful.**
10. `14_day2_key_chosen`: the next day it shows "This tab: 0 placeholders". Without the key she's stuck. With it, 8 actions works, but nothing confirms the key file was picked. **Blocker** if she skipped the key.
11. `15_wrong_day_restore`: yesterday's `[NAME_3] (3 late deliveries)` became "Quinn Pretend", a different customer, with no warning. **Blocker.**
12. `14_day2_land`: on return there's no modal and her choices are remembered. Cleaning takes 4 clicks. Good.
13. Raj, `10_settings`: *Export rules* is greyed out until he changes something, and *Include custom terms* is off by default. His teammate sees only "1 treatment, 0 columns, 1 term" (`17_mate_rules_loaded`). **Painful.**

## Top 8 problems

1. **Wrong-batch restore.** *Outcome:* a pasted reply is checked against the file or key it came from, and Dana is stopped if they don't match.
2. **The restore key is easy to miss.** *Outcome:* before she copies, she's told: "To get names back after closing this tab, save a key now." Saving takes one step, and the file is named after her data and the date.
3. **She can't read the cleaned result before export.** *Outcome:* Review opens on *Cleaned* with long text shown in full, and Export previews exactly what will be copied.
4. **One person gets several placeholders.** "Bobbi Placeholder" is `[NAME_3]`, "Bobbi" is `[NAME_4]`, and "Carl Placeholder" becomes `[NAME_5] [NAME_6]`. *Outcome:* each person gets one placeholder, so the AI can tell who's who.
5. **Restore silently skips reformatted placeholders.** *Outcome:* `[Name_1]`, `NAME_3` and `[NAME 5]` are restored or flagged. Export offers a line to paste into ChatGPT: "keep [NAME_1]-style tags exactly."
6. **The screen contradicts itself.** "All decided. Your file is ready" sits against "2 items still need your decision" and "Must decide 0" (`18_dark_after_decide`, `18_dark_export`). *Outcome:* one consistent status, no language warning on English data, one plain treatment per type, and the home page's "if you turn that on" matching the default, which today is already on.
7. **Jargon and an unfinished look.** *Outcome:* a headline ("Remove customer details before pasting into AI"), styled buttons, no stray "Skip to table", column modes under "Advanced", no near-empty file sidebar, and a sun icon in dark mode that isn't a dot.
8. **Team setup is awkward for Raj.** *Outcome:* he can export the current settings any time, with terms included and a name ("Ops team rules, Dec 2026"). Teammates see the rules in plain words when they load them.

## Keep

1. The offline badge and real in-tab processing.
2. Highlights labelled by type and the Original / Cleaned / Side-by-side toggle. The email view (`11_email_review`) is the clearest screen.
3. The *Check these* panel: plain reasons, two clear buttons, and the "Decide on 1 item first" gate (`18_dark_check_these`).
4. Placeholders that stay the same for exact repeats: one phone in two columns and two formats is `[PHONE_1]`. Also the green restore highlights and "Not found: [NAME_99]".
5. *Add a term* showing "Found 2 times in this file", choices remembered for day 2, and *Copy cleaned text* with its toast and a `-clean.csv` filename.

Dark mode was consistent apart from the toggle icon.

## Click and scroll count, today (1280x720)

- Clean the CSV to paste-ready text: **6 clicks** (I understand, Choose a file, pick the file, Cleaned, Next: Export, Copy) and **2 scrolls**. Add 1 click per note expanded and 1 horizontal scroll to see notes in Original.
- Restore key: 1 scroll, 2 clicks, and the passphrase typed twice.
- Same-tab restore: 3 clicks, a paste and 1 scroll.
- End to end: **about 11 clicks and 4 scrolls**. The next day: 4 clicks to clean and 8 actions to restore.

*Test note:* the tool ignores 555-01xx numbers in free text (a fictional range), so `04_*` and `05_*` show one left in the notes. With realistic fake numbers, every phone number was caught.
