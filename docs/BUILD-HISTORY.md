# How Simple PII was built

The application code and its tests were planned, written and reviewed by [Lullabeast](https://github.com/bigbraingoldfish/lullabeast), an open-source multi-agent pipeline. Each phase has a planner, an executor and a reviewer, all running DeepSeek V4.1 Flash. A phase only merges when its written tests pass and the reviewer approves it.

The tool was built once, then improved in eight more rounds. Each round started from something found by using or reviewing the previous build.

| | |
|---|---|
| Phases | 83, in 9 builds |
| Passed on the first try | 57 of 83 |
| Escalations | 1, which recovered on its own |
| Pipeline time | 44 hours, across 9 to 19 December 2026 |
| Tokens | 963 million: 53 million input, 6.5 million output, 903 million read from cache |
| Cost | **$12.98** |

## Each build

| Build | Date | What started it | What it built | Phases | First try | Time | Tokens | Cost |
|---|---|---|---|---|---|---|---|---|
| Initial build | 9–10 Dec | The spec. A first draft as a desktop app was reworked into one offline page the pipeline could build and test end to end. | Detection engine, placeholders, the review screens, export, encrypted restore keys, About | 18 | 13 | 3.8 h | 102 M | $1.01 |
| Round 1 | 10 Dec | An independent UI audit | Clearer flow, feedback while working, large files | 8 | 6 | 3.0 h | 67 M | $1.16 |
| Round 2 | 10 Dec | An independent code review | Faster large files, placeholders already in the input, JSON field names, exact restore | 6 | 6 | 2.5 h | 54 M | $0.56 |
| Round 3 | 17 Dec | Three audits (first-time user, expert and accessibility, workflows) and a new design | The redesign: new restore engine, start screen, workspace, rail, decisions, Saved panel, phone layout | 18 | 6 | 17.6 h | 326 M | $5.66 |
| Round 4 | 17–18 Dec | Using the redesign | Home and Your files, settings, one meaning per colour, find a type in the data, readable tables | 10 | 8 | 4.7 h | 130 M | $1.35 |
| Round 5 | 18 Dec | A check of Round 4 | Wordmark, one-line rows, fills instead of underlines, no mid-word breaks | 3 | 2 | 1.8 h | 25 M | $0.29 |
| Round 6 | 18 Dec | Using Put values back, and getting ready to publish | Key picker in place, restore status, kept values flagged, licence, release file, screenshots | 4 | 3 | 2.3 h | 69 M | $0.78 |
| Round 7 | 18 Dec | Using Round 6 | Confirm before sending real values, one place for what needs a look, matching switches | 3 | 3 | 1.5 h | 27 M | $0.28 |
| Round 8 | 19 Dec | Three usability reviews (operations user, analyst, layout) | Clear choices with previews and merge warnings, nothing sent unconfirmed, restore across files, full-width layout, About rebuilt, tidy repository | 13 | 10 | 7.1 h | 162 M | $1.89 |

Round 3 was the hardest. Its 18 phases replaced most of the interface, 12 of them needed more than one attempt, and one escalated before recovering. It also ran on a newer DeepSeek release: the first three builds used V4.1 Flash 1017, and everything from Round 3 on used 1214.

## About the numbers

- **Source.** The numbers come from Lullabeast's own records for this project: per-phase metrics and the cost OpenRouter billed for each model call.
- **Cost.** Cost is what OpenRouter billed. The one exception is 527 calls in Round 1 whose billed amount wasn't recorded. Those are counted at DeepSeek's list price, which adds up to $0.81.
- **Time.** Time runs from the start of each build's first phase to the end of its last.
- **What isn't counted.** The figures cover the build pipeline only. Each round's spec (`prd.md`, `roadmap.md`, `verification.md`), the audits and reviews (`docs/audits/`), the detection rules and name list (`fixtures/`) and the README were written outside the pipeline by the owner with Claude. Their cost isn't included.
