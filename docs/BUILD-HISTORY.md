# How Simple PII was built

Simple PII is one offline web page. It finds personal details in a file, swaps them for placeholders so the file is safe to give to AI, and puts the real values back afterward.

I wrote none of its code. I designed the product, built the system that wrote it, and ran the reviews between rounds. That system is [Lullabeast](https://github.com/bigbraingoldfish/lullabeast), my open-source pipeline of AI agents. For every phase a planner agent writes the plan, an executor writes the code and its tests, and a reviewer checks the work. A phase merges only when its tests pass and the reviewer approves it.

| At a glance | |
|---|---|
| What shipped | One HTML file, built from about 16,600 lines of source and checked by 432 automated tests |
| Time | 10 days (9–19 Dec 2026), 37 hrs of active build time |
| Model cost | $12.98, billed by OpenRouter across about 13,000 model calls |
| Models | DeepSeek V4.1 Flash 1017 (Flash 1017) and DeepSeek V4.1 Flash 1214 (Flash 1214) |
| Phases | 83, each merged only after its tests passed and a reviewer approved it |
| First try | 57 of 83 (69%) |
| Escalations | 1 of 83 (1%) |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/cost-by-stage-dark.svg">
  <img alt="Bar chart of model cost by stage. Working as intended: Build $1.01, Fix $1.72. Making it release-ready: Redesign $5.66, Polish $2.70, Ship $1.89." src="images/cost-by-stage-light.svg" width="880">
</picture>

Getting it working as intended took the initial build and the fix rounds: $2.73. The remaining $10.25 (79%) went into making it release-ready. Each round was scoped from an audit or review of the build before it.

## The five stages

**Build: 9–10 Dec** · *18 phases, 3.8 hrs, $1.01, Flash 1017*\
I first planned Simple PII as a desktop app, then reworked the spec into a single offline page the pipeline could build and test end to end. From that spec, Lullabeast built the whole working tool: the detection engine, placeholders, review screens, export, and encrypted keys for putting values back.

**Fix: 10 Dec** · *Rounds 1–2: 14 phases, 5.5 hrs, $1.72, Flash 1017*\
A UI audit and a code review found where the first build fell short of the core design. Lullabeast fixed it: a clearer flow with feedback while it works, faster large files, exact restores, and correct handling of JSON field names and of placeholders already in the input.

**Redesign: 17 Dec** · *Round 3: 18 phases, 10.1 hrs active + 7.4 hrs escalation hold (17.6 hrs total), $5.66, Flash 1214*\
Three audits, from a first-time user, an expert checking accessibility, and everyday workflows, showed the tool worked but wasn't easy enough for the people it was for. I redesigned the interface around their findings, and Lullabeast built the new design: a new restore engine, start screen, workspace, findings rail, decision cards, Saved panel and phone layout. This was the hardest round: 12 of its 18 phases needed more than one attempt, and one hit its retry limit and escalated, which pauses the pipeline for an operator instead of spending on attempts that aren't working.

**Polish: 17–18 Dec** · *Rounds 4–7: 20 phases, 10.3 hrs, $2.70, Flash 1214*\
Using the redesign turned up what stood between it and release: a home screen and clear navigation, settings in one place, one meaning per colour, clicking a type to find it in the data, readable tables, no words broken mid-line, and a check before a download includes real values you chose to keep. This stage also added the licence, the release file and the screenshots.

**Ship: 19 Dec** · *Round 8: 13 phases, 7.1 hrs, $1.89, Flash 1214*\
Three usability reviews, from an operations user, an analyst and a layout pass, drove the last round. It added clear choices with live previews, a warning when masking would make different values look the same, a confirmation before any unchecked column is downloaded, putting values back across several files, a full-width layout, a rebuilt About page and a tidy repository.

## Every build

| Build | Dates | Phases | First try | Active time | Tokens | Cost | Model |
|---|---|--:|--:|--:|--:|--:|---|
| Initial build | 9–10 Dec | 18 | 13 | 3.8 hrs | 102 M | $1.01 | Flash 1017 |
| Round 1 | 10 Dec | 8 | 6 | 3.0 hrs | 67 M | $1.16 | Flash 1017 |
| Round 2 | 10 Dec | 6 | 6 | 2.5 hrs | 54 M | $0.56 | Flash 1017 |
| Round 3 | 17 Dec | 18 | 6 | 10.1 hrs (+7.4 hold) | 326 M | $5.66 | Flash 1214 |
| Round 4 | 17–18 Dec | 10 | 8 | 4.7 hrs | 130 M | $1.35 | Flash 1214 |
| Round 5 | 18 Dec | 3 | 2 | 1.8 hrs | 25 M | $0.29 | Flash 1214 |
| Round 6 | 18 Dec | 4 | 3 | 2.3 hrs | 69 M | $0.78 | Flash 1214 |
| Round 7 | 18 Dec | 3 | 3 | 1.5 hrs | 27 M | $0.28 | Flash 1214 |
| Round 8 | 19 Dec | 13 | 10 | 7.1 hrs | 162 M | $1.89 | Flash 1214 |
| **Total** | **9–19 Dec** | **83** | **57 (69%)** | **36.9 hrs (+7.4 hold)** | **963 M** | **$12.98** | |

## Where the baseline can improve

Simple PII is the first project Lullabeast has taken from initial concept through polish to an open-source release, so these numbers are the baseline the next one is measured against.

- **Re-examine the spec before building.** The redesign took 44% of the spend, and it came from audits run after the first build. That matches what our analysis of other Lullabeast projects has found: the biggest opportunity is reviewing the spec before building begins.
- **Test leaner context, carefully.** 94% of tokens were cache reads, agents re-reading project context at each step. That's typical for coding agents, which [commonly run above 90%](https://galileo.ai/blog/the-2026-caching-playbook-for-agents-bigger-prompts-smaller-bills). Surgical cuts are worth testing, but it's not yet known how trimming or compacting context affects output quality, so any cut has to be measured against quality, not just tokens.
- **Smaller UI phases.** Retries clustered in the redesign, where 12 of 18 phases needed another attempt, matching the UI struggles seen in early Lullabeast testing. Outside it, 51 of 65 phases passed first time.

## About the numbers

- **Source.** Costs are what OpenRouter billed for each model call, captured by Lullabeast as the pipeline ran, alongside each phase's tokens and timing. 527 early calls in Round 1 missed capture and are counted at DeepSeek's list price ($0.81).
- **Not counted.** My own time isn't counted, and neither is the work done outside the pipeline: the specs (`prd.md`, `roadmap.md`, `verification.md`), designs (`docs/design-reference/`), audits and reviews (`docs/audits/`), detection rules (`fixtures/`), the README and this page, which I wrote with Claude. All application code and tests came from the pipeline.
