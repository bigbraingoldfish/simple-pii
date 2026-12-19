# How Simple PII was built

Simple PII is one offline web page. It finds personal details in a file, swaps them for placeholders so the file is safe to give to AI, and puts the real values back afterward.

I wrote none of its code. I designed the product, built the system that wrote it, and ran the reviews between rounds. That system is [Lullabeast](https://github.com/bigbraingoldfish/lullabeast), my open-source pipeline of AI agents. For every phase a planner agent writes the plan, an executor writes the code and its tests, and a reviewer checks the work. A phase merges only when its tests pass and the reviewer approves it. All three agents ran on DeepSeek V4.1 Flash, a low-cost model. V4.1 Flash has had three releases, each a separate fine-tune of the same base model, and this build used two of them: 1017 and 1214.

| At a glance | |
|---|---|
| What shipped | One HTML file, built from about 16,600 lines of source and checked by 432 automated tests |
| Time | 10 days, 9 to 19 December 2026, with 37 hours of active build time |
| Model cost | $12.98 as billed by OpenRouter, across about 13,000 model calls |
| Phases | 83, each merged only after its tests passed and a reviewer approved it |
| First try | 57 of 83 phases passed on the first attempt |
| Escalations | 1 of 83 phases. It waited 7.4 hours overnight for an operator, then passed after one reset |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/cost-by-stage-dark.svg">
  <img alt="Bar chart of model cost by stage: Build $1.01, Fix $1.72, Redesign $5.66, Polish $2.70, Ship $1.89." src="images/cost-by-stage-light.svg" width="800">
</picture>

The first working version took one build and $1.01. The other $11.97, 92% of the total, went into making it good. Every round after the first started from an audit, a review, or from using the last build.

## The five stages

### Build: 9 to 10 December

*18 phases, 3.8 hours, $1.01*

I first planned Simple PII as a desktop app, then reworked the spec into a single offline page the pipeline could build and test end to end. From that spec, Lullabeast built the whole working tool: the detection engine, placeholders, review screens, export, and encrypted keys for putting values back.

### Fix: 10 December

*Rounds 1 and 2: 14 phases, 5.5 hours, $1.72*

An independent UI audit and a code review of the first build found rough edges. Lullabeast fixed them: a clearer flow with feedback while it works, faster large files, exact restores, and correct handling of JSON field names and of placeholders already in the input.

### Redesign: 17 December

*Round 3: 18 phases, 10.1 hours active plus 7.4 hours on hold, $5.66*

Three more audits, from a first-time user, an expert checking accessibility, and everyday workflows, showed that the tool worked but wasn't easy enough for the people it was for. I redesigned the interface around their findings, and Lullabeast rebuilt most of it: a new restore engine, start screen, workspace, findings rail, decision cards, Saved panel and phone layout. This was the hardest round. 12 of its 18 phases needed more than one attempt, and one, the Saved panel, used up its retries and escalated overnight. It waited 7.4 hours for an operator, and one reset command got it through. It was also the first round on the 1214 release; the builds before it used 1017.

### Polish: 17 to 18 December

*Rounds 4 to 7: 20 phases, 10.3 hours, $2.70*

Using the redesign turned up the small things that make a tool feel finished: a home screen and clear navigation, settings in one place, one meaning per colour, clicking a type to find it in the data, readable tables, no words broken mid-line, and a check before a download includes real values you chose to keep. This stage also added the licence, the release file and the screenshots.

### Ship: 19 December

*Round 8: 13 phases, 7.1 hours, $1.89*

Three usability reviews, from an operations user, an analyst and a layout pass, drove the last round. It added clear choices with live previews, a warning when masking would make different values look the same, a confirmation before any unchecked column is downloaded, putting values back across several files, a full-width layout, a rebuilt About page and a tidy repository.

## Every build

| Build | Dates | Phases | First try | Active time | Tokens | Cost |
|---|---|--:|--:|--:|--:|--:|
| Initial build | 9–10 Dec | 18 | 13 | 3.8 h | 102 M | $1.01 |
| Round 1 | 10 Dec | 8 | 6 | 3.0 h | 67 M | $1.16 |
| Round 2 | 10 Dec | 6 | 6 | 2.5 h | 54 M | $0.56 |
| Round 3 | 17 Dec | 18 | 6 | 10.1 h, plus 7.4 h on hold | 326 M | $5.66 |
| Round 4 | 17–18 Dec | 10 | 8 | 4.7 h | 130 M | $1.35 |
| Round 5 | 18 Dec | 3 | 2 | 1.8 h | 25 M | $0.29 |
| Round 6 | 18 Dec | 4 | 3 | 2.3 h | 69 M | $0.78 |
| Round 7 | 18 Dec | 3 | 3 | 1.5 h | 27 M | $0.28 |
| Round 8 | 19 Dec | 13 | 10 | 7.1 h | 162 M | $1.89 |
| **Total** | **9–19 Dec** | **83** | **57** | **36.9 h, plus 7.4 h on hold** | **963 M** | **$12.98** |

## Where the baseline can improve

Simple PII is the first project Lullabeast has taken from initial concept through polish to an open-source release, so these numbers are the baseline the next one is measured against.

- **Catch design problems before building.** The redesign took 44% of the spend, and it came from audits run after the first build. Auditing the design while it's still a spec is the next thing to try.
- **Send less context.** 903 million of the 963 million tokens (94%) were cache reads: agents re-reading the same project context at each step. Caching kept the bill at $12.98, and trimming what each agent reads would cut it further.
- **Don't let escalations wait.** The one escalation sat for 7.4 hours, a sixth of all pipeline time, and a single reset was all it needed. Trying that reset automatically before calling for a person would have saved most of a night.
- **Smaller UI phases.** Retries clustered in the redesign, where 12 of 18 phases needed another attempt. Outside it, 51 of 65 phases passed first time.

## About the numbers

- **Source.** The numbers come from Lullabeast's own records for this project: metrics for each phase, and the amount OpenRouter billed for each model call. 527 calls in Round 1 have no billed amount on record, so they're counted at DeepSeek's list price, $0.81 in all.
- **Time.** Each build ran its phases back to back, from the start of its first phase to the end of its last. Active time leaves out the 7.4 hours the escalated phase spent waiting for an operator. The pipeline sat idle between builds, including 11 to 16 December.
- **Not counted.** My own time isn't counted, and neither is the work done outside the pipeline: the specs (`prd.md`, `roadmap.md`, `verification.md`), designs (`docs/design-reference/`), audits and reviews (`docs/audits/`), detection rules (`fixtures/`), the README and this page, which I wrote with Claude. All application code and tests came from the pipeline.
