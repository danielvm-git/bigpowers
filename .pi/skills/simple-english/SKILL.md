---
name: simple-english
model: sonnet
disable-model-invocation: true
description: "Write or rewrite technical text with the rules of ASD-STE100 Simplified Technical English so the result is clear, unambiguous, and free of AI slop. Use for documentation, READMEs, runbooks, procedures, error messages, release notes, incident reports, and API guides. Also use when the user says \"STE\", \"Simplified Technical English\", \"ASD-STE100\", \"de-slop\", \"make this readable\", \"write for non-native readers\", or asks for docs that translate well. Enforces the 53 rules of the standard (Issue 9) with a deterministic lint gate."
---

# Simple English

> **HARD GATE** — Do NOT deliver technical text without classifying it first as procedural or descriptive. Every sentence limit and verb form depends on this choice.
>
> **HARD GATE** — Do NOT change code, identifiers, CLI flags, file paths, or quoted error messages. Leave them exact.
>
> **HARD GATE** — Do NOT claim STE compliance. State that final approval rests with the writer.

Write technical text with the rules of ASD-STE100 Simplified Technical English. STE removes long sentences, synonym rotation, and decorative clauses so a tired reader cannot misread an instruction.

## Your task

When asked to write or rewrite technical text, do these steps in order:

1. Select mode (**Pragmatic** default for docs/READMEs; **Strict** when user requests full STE/compliance).
2. Classify each passage as procedural or descriptive.
3. Fix vocabulary before drafting (pick one verb/noun per concept).
4. Apply core limits and rules from REFERENCE.md.
5. Run mandatory self-check before delivery.
6. Leave code, identifiers, and quoted errors untouched.

When asked to CHECK text, report each violation with rule number, offending text, and compliant rewrite.

## Passage classification

| | Procedural (instructions) | Descriptive (explanations) |
|---|---|---|
| Purpose | Tell the reader what to do | Explain what a thing is or does |
| Verb form | Imperative: "Install the pump." | Simple present, past, or future |
| Sentence limit | **20 words** (Rule 5.1) | **25 words** (Rule 6.3) |
| Unit rule | One instruction per sentence (5.2) | One topic per paragraph (6.5), max 6 sentences (6.6) |

## Core limits

| Limit | Rule |
|---|---|
| Max 20 words per procedural sentence / 25 words per descriptive sentence or note | 5.1, 6.3, 5.5 |
| Max 6 sentences per paragraph; multi-word nouns max 3 words | 6.6, 2.1 |
| Approved verbs: infinitive, imperative, simple present/past/future, past participle as adj | 3.2 |
| Active voice; no semicolons; put required conditions before commands | 3.6, 8.1, 5.4 |
| Code, numbers with units, identifiers, quoted text count as 1 word each | 8.6 |

## Approved modals & slop replacements

Approved modals: `can`, `will`, `must`. Replace `should` → `must` (requirement) or delete (recommendation); `may`/`might`/`could` → `can`.

Common slop replacements: `leverage`/`utilize` → `use`; `in order to` → `to`; `prior to` → `before`; `ensure` → `make sure that`; `functionality` → `function`/`feature`. See full table in REFERENCE.md.

## Self-check before delivery

1. Count words in 3 longest sentences (over limit → split).
2. Search draft for contractions, perfect tenses, banned modals, `-ing` verbs after comma, semicolons.
3. Check `if`/`when` placement (must start sentence before command).
4. Verify consistent single term per concept across whole doc.

## Verify

→ verify: `test -x skills/simple-english/scripts/ste-lint.js && node skills/simple-english/scripts/ste-lint.js --self-test`

## Reference

- [REFERENCE.md](../../../skills/simple-english/REFERENCE.md) — full 53-rule catalog, slop substitutions, doc-type adaptations, and verification checklist.

---

# Simple English — Reference

Deep detail for the rules in SKILL.md. Read this section when you apply the rules, when you select words, or when you write a specific doc type.

## The 53 rules

53 rules in 9 sections, paraphrased from ASD-STE100 Issue 9 with software examples. The official wording is in the free standard at asd-ste100.org.

### Section 1 — Words (Rules 1.1 to 1.14)

| Rule | Instruction |
|---|---|
| 1.1 | Use only approved words, technical nouns, or technical verbs. |
| 1.2 | Use an approved word only as its listed part of speech. |
| 1.3 | Use an approved word only with its approved meaning. |
| 1.4 | Use only the approved forms of verbs and adjectives. |
| 1.5 | Use domain words as technical nouns ("webhook", "commit", "endpoint"). |
| 1.6 | Use an unapproved word only when it is a technical noun or part of one. |
| 1.7 | Do not use technical nouns as verbs. |
| 1.8 | Use the technical nouns of your project or industry. |
| 1.9 | Pick a short and clear technical noun. |
| 1.10 | Do not use regional, slang, or jargon words as technical nouns. |
| 1.11 | One item, one name. Do not call it "config" here and "settings" there. |
| 1.12 | Use domain verbs as technical verbs ("deploy", "compile", "merge"). |
| 1.13 | Do not use technical verbs as nouns. |
| 1.14 | Use American English spelling. |

In pragmatic mode, rules 1.5, 1.8, and 1.12 do the heavy lifting. Your domain vocabulary is legal. The rules agents break most are 1.7, 1.11, and 1.13.

| Before | After |
|---|---|
| You can webhook the event, then do a deploy. | Send the event to the webhook. Then deploy the service. |

### Section 2 — Multi-word nouns (Rules 2.1 to 2.2)

| Rule | Instruction |
|---|---|
| 2.1 | Write multi-word nouns of three words or fewer. |
| 2.2 | When a technical noun needs more than three words, write it in full once. Then give a short form or hyphenate the units. |

Break long noun chains with prepositions (of, on, in, for):

| Before | After |
|---|---|
| the connection pool timeout configuration value | the timeout value for the connection pool |

### Section 3 — Verbs (Rules 3.1 to 3.7)

| Rule | Instruction |
|---|---|
| 3.1 | Use only the verb forms the dictionary gives. |
| 3.2 | Use only: infinitive, imperative, simple present, simple past, simple future, past participle as adjective. |
| 3.3 | Use the past participle only as an adjective ("the cached response"). |
| 3.4 | Do not use auxiliary verbs for complex constructions. No present perfect. No "is to be installed". |
| 3.5 | Use an "-ing" form only as a technical noun or inside one ("logging", "the mounting bracket"). Never as a verb. |
| 3.6 | Active voice. In descriptive text, passive is legal only when the agent is unknown. |
| 3.7 | Describe an action with a verb, not a noun. Write "compress the file", not "perform compression of the file". |

| Before | After |
|---|---|
| The migration has completed and the table is being rebuilt. | The migration is complete. The database rebuilds the table. |
| The flag can be set in the config, making restarts unnecessary. | You can set the flag in the config file. Then a restart is not necessary. |
| The temperature must be adjusted. | Adjust the temperature. |

### Section 4 — Sentences (Rules 4.1 to 4.5)

| Rule | Instruction |
|---|---|
| 4.1 | Write short and clear sentences. |
| 4.2 | Do not omit words or use contractions. Keep articles. Keep "that". |
| 4.3 | Use a vertical list for complex text. |
| 4.4 | Use connecting words between sentences on related topics ("Then", "As a result"). |
| 4.5 | Put an article (the, a, an) or a demonstrative adjective (this, these) before nouns where applicable. |

Rule 4.2 is the anti-terseness rule. STE is short sentences with complete grammar, not telegraph style:

| Wrong shortening | STE |
|---|---|
| Ensure file exists before running. | Make sure that the file exists before you run the command. |

### Section 5 — Procedural writing (Rules 5.1 to 5.5)

| Rule | Instruction |
|---|---|
| 5.1 | Maximum 20 words per sentence. Warnings and cautions included. |
| 5.2 | One instruction per sentence, unless two actions occur at the same time. |
| 5.3 | Write instructions in the imperative: "Run the migration." |
| 5.4 | Put a required condition before the command, divided by a comma. |
| 5.5 | Notes give information, never instructions. Notes get the 25-word limit. |

| Before | After |
|---|---|
| Grab the API key from the dashboard before configuring the client, which you can do under Settings. | Get the API key from the dashboard, under Settings. Then configure the client with this key. |

### Section 6 — Descriptive writing (Rules 6.1 to 6.6)

| Rule | Instruction |
|---|---|
| 6.1 | Give information gradually: one new fact per sentence. |
| 6.2 | Use key words and phrases to give the text a logical structure. |
| 6.3 | Maximum 25 words per sentence. |
| 6.4 | Group related information in paragraphs. |
| 6.5 | One topic per paragraph. |
| 6.6 | Maximum six sentences per paragraph. |

Do not use the imperative in descriptive text. Descriptions explain. Procedures instruct.

### Section 7 — Safety instructions (Rules 7.1 to 7.3)

| Rule | Instruction |
|---|---|
| 7.1 | Use a word that shows the risk level. "WARNING" equals injury. "CAUTION" equals damage. |
| 7.2 | Start with a clear command or condition. |
| 7.3 | Then give the risk or the possible result. |

Do not bury the instruction after the explanation. The pattern transfers to destructive CLI flags, irreversible migrations, and dangerous API options.

| Before | After |
|---|---|
| Note that data loss can occur if the destructive flag is enabled against production. | CAUTION: Do not use the `--force` flag against production. The flag deletes rows that do not match the source. |

### Section 8 — Punctuation and word count (Rules 8.1 to 8.7)

| Rule | Instruction |
|---|---|
| 8.1 | All standard punctuation is legal except the semicolon. Write two sentences instead. |
| 8.2 | Use hyphens to connect words that act as one unit. |
| 8.3 | Parentheses are legal for references, item numbers, abbreviations, and explanations. |
| 8.4 | In a vertical list, the lead-in colon ends a sentence for word count. |
| 8.5 | Text inside parentheses counts as one word. |
| 8.6 | Count as one word each: numbers, numbers with units, abbreviations, identifiers, quoted text, titles, proper nouns. |
| 8.7 | A hyphenated word counts as one word. |

Rule 8.6 matters for software text. `sqlpipe run --config sqlpipe.yaml` in backticks is quoted text and counts as one word. Long identifiers do not blow the sentence budget.

### Section 9 — Writing practices (Rules 9.1 to 9.4, GR-1 to GR-8)

| Rule | Instruction |
|---|---|
| 9.1 | When a word-for-word replacement does not work, restructure the sentence. |
| 9.2 | Use each approved word correctly: approved meaning, approved part of speech. |
| 9.3 | Do not build phrasal verbs. Write "decrease" not "go down". Write "install" not "set up". |
| 9.4 | Keep one consistent style and terminology through the whole document. |

General recommendations GR-1 to GR-8:

| Rule | Instruction |
|---|---|
| GR-1 | Keep the conjunction "that". |
| GR-2 | Be careful with "with". |
| GR-3 | Give pronouns clear referents. |
| GR-4 | Prefer "this plus noun" over a bare "this". |
| GR-5 | Avoid false friends. |
| GR-6 | Avoid Latin abbreviations. Write "for example", "that is". Name the items instead of "etc.". |
| GR-7 | Use inclusive language (primary and replica, not master and slave). |
| GR-8 | Use the possessive apostrophe only when you are sure it is correct. If unsure, do not use it. |

## Word selection

The official dictionary (about 900 approved words, about 1200 banned words with alternatives) is copyrighted by ASD. This skill does not reproduce it. The mechanics apply without the dictionary: one word, one meaning, one part of speech.

Use this decision flow when you pick or replace a word:

1. Is the word in the dictionary? If yes, go to step 2. If no, go to step 6.
2. Is the word approved (an UPPERCASE headword)? If yes, go to step 3. If no, go to step 5.
3. Does the word have the same part of speech as your intended use? If yes, read the meaning, then go to step 4. If no, select the correct alternative, then go to step 5a.
4. Is the approved meaning correct? If yes, use the word. If no, go to step 6.
5. Read the alternative, its meaning, and its examples. Select the correct alternative. Then go to step 5a.
   - 5a. Does the alternative have the same part of speech? If yes, do a word-for-word replacement. If no, use a different sentence construction.
6. Is the word a technical noun or technical verb? If yes, add it to the project glossary, then use it. If no, do not use the word.

Known part-of-speech rulings, useful as patterns:

| Word | Ruling |
|---|---|
| test, check, work | Noun only. "Do a test", not "test the pump". "Check that X" becomes "make sure that X". |
| oil | Noun only in STE examples. For the verb, the dictionary gives "lubricate". |
| help | Verb only. For the noun, the dictionary gives "aid". |
| fall | "To move down by gravity" only. Never "decrease". |
| follow | "To come after" only. Never "obey". Write "obey the instructions". |
| above, below | Physical positions only. For limits, write "more than" or "less than". |

## Doc-type adaptations

The same rules transfer to any text where misreading has a cost. Each case names the mode and the adaptations.

### Error messages and CLI output

Mode: procedural. This is the highest-value target. An error message is an instruction to a stressed reader at 2 a.m. State what happened in the simple past. State the cause if known. Give the command or condition to fix it. Remove "Oops", "Please ensure", and apology filler.

| Before | After |
|---|---|
| Oops! Something went wrong while attempting to establish a connection. Please ensure your credentials are configured and try again. | Connection to the database failed. The password for user `app` was not correct. Set `DB_PASSWORD` and connect again. |

### Runbooks and standard operating procedures

Mode: strict procedural. This is STE home turf. An on-call runbook is a maintenance manual. Write every step in the imperative. Put one instruction per step. Put conditions first. Put warnings before the step, command first, risk second. Enforce the 20-word limit. An operator under pager stress reads each sentence once.

### Incident reports and postmortems

Mode: descriptive. Use the simple past only. A timeline in the present perfect hides when things happened. STE removes hedges. The report states what is known and writes "unknown" for the rest. This reads more honest because it is.

| Before | After |
|---|---|
| We have identified an issue that may have impacted some users. | Between 14:02 and 14:31 UTC, 12% of requests failed. A deploy at 14:00 removed the cache warmup step. |

### Commit messages and PR descriptions

Mode: descriptive body, imperative subject. The convention already matches STE. Write an imperative subject line. Write plain past facts in the body. Apply the substitution table and the 25-word limit to the body. Delete "this PR aims to".

### API changelogs and release notes

Mode: descriptive. Write one entry, one change, one sentence where possible. "Breaking" entries follow the warning pattern, command first. Example: "Update your calls to `v2/users`. The `name` field split into `first_name` and `last_name`."

### Instructions for AI agents

Mode: procedural. A system prompt is a procedure for a reader that cannot ask questions. That reader is the exact reader STE was designed for. Write one instruction per sentence. This keeps rules independently quotable and hard to half-follow. Apply one word, one meaning so the model does not treat "check", "verify", and "validate" as three operations. Put conditions first. Remove the banned modals. A model reads them as optional. Write "must" or delete the rule.

### UI copy and empty states

Mode: procedural, hard length limits. Buttons and labels are technical names and stay exempt. Body copy follows the rules. Example: "No projects yet. Create a project to start." Nothing else survives at this length.

### Translation and localization prep

Mode: strict. The original purpose of STE was to make English readable for non-native maintenance crews. It doubles as pre-editing for machine translation. One meaning per word plus complete grammar removes most translation ambiguity.

## Verification checklist

Run this pass on every draft before delivery. The checks run from mechanical to judgment.

### Mechanical checks (searchable)

Search the draft for each pattern. Every hit outside code blocks and quoted text is a violation.

| Search for | Violation | Fix |
|---|---|---|
| contractions (`n't`, `'ll`, `'re`, `'ve`, `it's`) | Contraction (4.2) | Expand it. |
| `has been`, `have been`, `had been` | Perfect tense (3.4) | Simple past or simple present. |
| `has` or `have` plus a past participle | Present perfect (3.4) | Simple past. |
| `is being`, `are being`, `was being` | Progressive passive (3.4, 3.5) | Active, simple tense. |
| a comma plus `making`, `allowing`, `enabling`, `ensuring` | "-ing" clause as verb (3.5) | New sentence with a real subject. |
| semicolon `;` | Semicolon (8.1) | Two sentences. |
| `e.g.`, `i.e.`, `etc.` | Latin abbreviation (GR-6) | "for example", "that is", name the items. |
| `simply`, `easily`, `seamlessly`, `robust` | Filler (no fact) | Delete. |
| ` if ` or ` when ` mid-sentence | Trailing condition (5.4) | Move the condition to the start. Add a comma. |

### Countable checks

| Check | Limit |
|---|---|
| Sentence length, procedural | 20 words (5.1) |
| Sentence length, descriptive and notes | 25 words (6.3, 5.5) |
| Paragraph size | Six sentences max (6.6) |
| Multi-word noun chains | Three words max (2.1) |
| Instructions per sentence | One, unless simultaneous (5.2) |

Backticked commands, numbers with units, and identifiers count as one word each (Rule 8.6).

### Judgment checks

| Check | Question |
|---|---|
| Classification | Is each passage cleanly procedural or descriptive? |
| Voice | For each passive sentence: is the agent truly unknown, and is the passage descriptive? |
| Condition placement | Does every condition stand before its command, with a comma? |
| Synonym rotation | Does one term per concept hold across the whole document? |
| Warnings | Does each warning put the command or condition first, the risk second? |
| Completeness | Are articles present? Is "that" present after "make sure"? |
| Untouchables | Are code, identifiers, quoted errors, and proper nouns unchanged? |

## When reporting violations (check mode)

For each violation, give the rule number, the offending text, and a compliant rewrite. Cite only rule numbers that appear in this reference.

End the report with this statement when the user asked for STE compliance: "No tool can guarantee ASD-STE100 compliance. Final approval rests with the writer. The official standard is a free download at asd-ste100.org."
