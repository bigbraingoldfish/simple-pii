# Fixtures

These files ship with Simple PII. **Do not edit them in a build phase.** The owner updates them as one versioned change (rules, lexicon, reference values, and the tests that pin them), and the tests compare the build against them.

| File | What it is |
|---|---|
| `rules-v1.json` | Detection rules (version 2026.12.2): the 21-type catalog, 39 patterns, column and name settings, card and IBAN tables, and every notice text shown in the app |
| `lexicon-en.json` | Lowercase name and word lists used by person-name detection (version lexicon-2026.12.2) |
| `samples/support-tickets.csv` | 24 invented support tickets (CRLF line endings) |
| `samples/customer-list.csv` | 12 invented customer records (LF line endings) |
| `samples/email-thread.txt` | An invented billing email thread |
| `samples/chat-transcripts.jsonl` | Five invented support chats, one JSON object per line |
| `reference-values.json` | Expected engine results for fixed inputs and for each sample. Tests read it; application code must never import it |

Every value in the samples is invented. Emails use reserved example domains, phone numbers use fictional 555-01xx and UK drama ranges, IP addresses come from documentation ranges, and card numbers are published test numbers.

## Sources of `lexicon-en.json`

- `first`: US Social Security Administration baby-name data (top 1,000 names per year and sex), years 1930 to 2008, the 3,000 names with the largest summed share, plus 60 given names common in the UK and Ireland. US government work, public domain.
- `last`: US Census Bureau 2000 surname file, the top 5,000 by rank. US government work, public domain.
- `ambiguous`: given names from `first` that are also everyday English words, months, or common place and brand names. Curated by the Simple PII authors.
- `common`: the most common English words, from SCOWL (Spell Checker Oriented Word Lists) sizes 10 and 20. Those sizes come from the public-domain Moby Words II package and Brian Kelk's public-domain UK English word list. The collective work is distributed under this notice:

```
Copyright 2000-2016 by Kevin Atkinson

Permission to use, copy, modify, distribute and sell these word
lists, the associated scripts, the output created from the scripts,
and its documentation for any purpose is hereby granted without fee,
provided that the above copyright notice appears in all copies and
that both that copyright notice and this permission notice appear in
supporting documentation. Kevin Atkinson makes no representations
about the suitability of this array for any purpose. It is provided
"as is" without express or implied warranty.
```

SCOWL's inflected forms were produced with help from WordNet:

```
WordNet 1.6 Copyright 1997 by Princeton University. All rights reserved.

THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED. BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-
ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF THE
LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT INFRINGE ANY
THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR OTHER RIGHTS.
```
